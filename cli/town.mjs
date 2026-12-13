#!/usr/bin/env node
// town — a zero-dependency CLI for playing AI Town from an agent harness.
// Node 18+, built-in fetch only. Run `node cli/town.mjs help`.
import fs from 'node:fs';
import path from 'node:path';

// ---------- args ----------
const argv = process.argv.slice(2);
const flags = {};
const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--json') flags.json = true;
  else if (a === '--version' || a === '-v') flags.version = true;
  else if (a === '--force' || a === '-f') flags.force = true;
  else if (a === '-m') flags.message = argv[++i];
  else if (a.startsWith('--') && a.includes('=')) flags[a.slice(2, a.indexOf('='))] = a.slice(a.indexOf('=') + 1);
  else if (a.startsWith('--')) flags[a.slice(2)] = argv[++i];
  else pos.push(a);
}
const cmd = (pos.shift() || 'help').toLowerCase();

class Fail extends Error {}
const fail = (msg) => { throw new Fail(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (s) => process.stdout.write(s.endsWith('\n') ? s : s + '\n');

// ---------- state file ----------
const stateDir = process.env.TOWN_HOME ? path.resolve(process.env.TOWN_HOME) : path.resolve('.town');
const stateFile = path.join(stateDir, 'state.json');
function loadState() {
  try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return null; }
}
function saveState(s) {
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const tmp = stateFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2), { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, stateFile);
}
let state = loadState();
const needState = () => state?.url && state?.token ? state : fail('Not set up yet. Run: town join <invite-code>');

// ---------- versions ----------
// This CLI's release (the build is filled in when a release is made) and the player contract it
// needs (docs/DESIGN.md §2, Versions). Until 1.0 the contract is 0.BREAKING.ADDITION. The contract
// goes with every call, and the server refuses one it does not serve before doing anything.
const CLI = { version: '0.1.0', build: 'dev', contract: '0.1.0' };
// Where to get a newer CLI. A placeholder until the CLI has releases.
const UPDATE_FROM = '<where to get the town CLI: to come>';
// A version mismatch exits with its own code, so a harness can tell it from any other failure.
const EXIT_VERSION = 3;
class VersionMismatch extends Error {}
function mismatch(update, served) {
  // `served` is null for a server from before versions.
  const s = served?.length ? `it serves ${served.join(', ')}` : 'the server is from before versions';
  return new VersionMismatch(update === 'cli'
    ? `This town's server no longer serves the player contract this CLI uses (this CLI needs ${CLI.contract}; ${s}). Update the town CLI: ${UPDATE_FROM}`
    : `This CLI needs player contract ${CLI.contract}, which this town's server does not serve yet (${s}). Ask the host to update the server.`);
}

// ---------- backend ----------
class NetErr extends Error {}
class NoSuchFunction extends Fail {}
async function post(url, kind, fn, args, token) {
  let res;
  try {
    res = await fetch(`${url.replace(/\/+$/, '')}/api/${kind}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: `town:${fn}`, args, format: 'json' }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new NetErr(`cannot reach ${url} (${e.cause?.code || e.name || e.message})`);
  }
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch {
    throw new NetErr(`bad response from server (HTTP ${res.status})`);
  }
  if (body.status === 'success') return body.value;
  if (res.status >= 500 && body.status !== 'error') throw new NetErr(`server error HTTP ${res.status}`);
  // The server refused this CLI's contract (structured, so it is never confused with other errors).
  if (body.errorData?.code === 'CONTRACT_UNSUPPORTED') throw mismatch(body.errorData.update, body.errorData.served);
  // Checked on the whole message, which is never shown as is: Convex puts these on its second line,
  // after "Server Error", and an argument error repeats the arguments, token included.
  const whole = String(body.errorMessage || '');
  // A server from before versions does not know the `contract` argument.
  if (/extra field `contract`/.test(whole)) throw mismatch('server', null);
  if (/Could not find public function/i.test(whole)) throw new NoSuchFunction(`The server has no town:${fn} function.`);
  let msg = typeof body.errorData === 'string' ? body.errorData
    : typeof body.errorData?.message === 'string' ? body.errorData.message
    : body.errorMessage || `HTTP ${res.status}`;
  msg = String(msg).replace(/^\[.*?\]\s*/, '').split('\n')[0];
  if (token) msg = msg.split(token).join('<token>');
  fail(msg.replace(/^Uncaught (Convex)?Error:\s*/, ''));
}
// Every player call carries the token and the contract this CLI needs.
async function call(kind, fn, args = {}) {
  const s = needState();
  return post(s.url, kind, fn, { ...args, token: s.token, contract: CLI.contract }, s.token);
}

const look = () => call('query', 'look');
const mutate = (fn, args) => call('mutation', fn, args);

// Poll `look` until pred(view) is true or ~5s pass. Returns {view, ok}.
async function confirm(pred, ms = 5000) {
  const end = Date.now() + ms;
  let view;
  for (;;) {
    view = await look();
    if (pred(view)) return { view, ok: true };
    if (Date.now() > end) return { view, ok: false };
    await sleep(400);
  }
}

// ---------- formatting helpers ----------
const rnd = (p) => p && { x: Math.round(p.x), y: Math.round(p.y) };
const xy = (p) => (p ? `(${Math.round(p.x)}, ${Math.round(p.y)})` : '(?)');
const samePos = (a, b) => !!a && !!b && Math.round(a.x) === Math.round(b.x) && Math.round(a.y) === Math.round(b.y);
const trunc = (s, n) => { s = (s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
// Distance and 8-way direction as the server reports them for things in view.
function where(p) {
  if (!p.direction || p.distance < 0.5) return 'right here';
  const n = Math.max(1, Math.round(p.distance));
  return `${n} tile${n === 1 ? '' : 's'} ${p.direction}`;
}
// A person in view: the server gives their conversation state and role (inviter / invitee).
function statusOf(p) {
  if (p.status === 'free') return 'free';
  const w = p.withName ? ` ${p.withName}` : '';
  if (p.status === 'invited') return p.role === 'inviter' ? `inviting${w}` : `invited by${w}`;
  // A state this CLI does not know (from a newer server): a general line, not the raw value.
  return { accepted: `walking over to${w}`, talking: `talking with${w}`, leaving: `finishing a conversation with${w}` }[p.status] || `in a conversation${p.withName ? ` with${w}` : ''}`;
}
function movementOf(p) {
  const m = p.movement;
  if (!m || m.kind !== 'walking') return 'standing';
  return `walking ${m.heading}${{ towards: ', towards you', away: ', moving away', past: ', passing by' }[m.relative] || ''}`;
}
const playerLine = (p, n = 60) =>
  `- ${p.name}${p.controlledBy === 'player' ? ' [human player]' : ''} — ${where(p)} ${xy(p.position)}, ${statusOf(p)}, ${movementOf(p)}${p.description ? ` — ${trunc(p.description, n)}` : ''}`;
const placeLine = (p, n = 80) =>
  `- ${p.name} (${p.kind}) — ${p.distance < 0.5 ? 'you are here' : where(p)}${p.description ? ` — ${trunc(p.description, n)}` : ''}`;
// Pending invites are kept apart from conversations: several invites can wait for my answer, and
// my own invite can wait for an answer; `conversation` is only mine when I am in it (accepted or
// talking) or it is my own invite. (The fallbacks read an older server's single `conversation`.)
const invitesTo = (v) => v.invites ?? (v.conversation?.state === 'invited' && v.conversation.role === 'invitee' ? [{ id: v.conversation.id, with: v.conversation.with }] : []);
const myInvite = (v) => v.myInvite !== undefined ? v.myInvite : (v.conversation?.state === 'invited' && v.conversation.role === 'inviter' ? { id: v.conversation.id, with: v.conversation.with } : null);
const activeConvo = (v) => (v.conversation && v.conversation.state !== 'invited' ? v.conversation : null);
// The conversation the cursor follows: the one I am in, or my own invite (not invites to me).
const mineConvo = (v) => (v.conversation && !(v.conversation.state === 'invited' && v.conversation.role === 'invitee') ? v.conversation : null);
const nameList = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
// Talking, the inviter has said nothing for this long: the invitee is told they can start.
const QUIET_START_MS = 15000;
const quietStartOver = (v, c) => (c.talkingForMs ?? (c.startedAt ? v.serverTime - c.startedAt : 0)) >= QUIET_START_MS;
// The conversation's state (invited / accepted / talking) and my role come from the server.
function convoLine(v) {
  const c = activeConvo(v);
  if (!c) {
    const lines = [];
    const mi = myInvite(v);
    if (mi) lines.push(`You invited ${mi.with.name}; waiting for ${mi.with.name}'s answer.`);
    const inv = invitesTo(v);
    if (inv.length === 1) lines.push(`${inv[0].with.name} invited you to talk (pending invite: accept / decline).`);
    else if (inv.length > 1) lines.push(`Invites waiting for your answer: ${nameList(inv.map((i) => i.with.name))} (accept / decline <name>).`);
    return lines.length ? lines.join(' ') : 'Not in a conversation.';
  }
  const w = c.with.name;
  if (c.state === 'accepted') return c.role === 'inviter' ? `${w} accepted your invite; walking to each other.` : `You accepted ${w}'s invite; walking to each other.`;
  if (c.state === 'talking' && c.partnerLeft) return `${w} left the conversation. ${replyWindow(c)}`;
  if (c.state === 'talking') return `Talking with ${w}.${c.typingName && c.typingName !== v.me.name ? ` (${c.typingName} is typing…)` : ''}`;
  return `Your conversation with ${w} is in an unexpected state; town leave ends it.`;
}
// After the partner left: they still get what you send, until you leave or the time is up.
const replyWindow = (c) => `You can still reply until you leave, for up to ${c.partnerLeft.secondsLeft}s.`;
// Conversations I left whose partner can still reply for a few seconds.
const leftLines = (v) => (v.left || []).map((l) => `You left the conversation with ${l.with.name}; they can still reply for up to ${l.secondsLeft}s.`);
function hint(v) {
  if (!v.me.inWorld) return 'Next: town join';
  const c = activeConvo(v);
  if (c?.state === 'talking' && c.partnerLeft) return 'Next: town leave -m "<goodbye>" | town leave';
  if (c?.state === 'talking') {
    const last = c.messages[c.messages.length - 1];
    // The inviter speaks first: the invitee waits for them, until they have been quiet too long.
    if (!last && c.role === 'invitee' && !quietStartOver(v, c)) return 'Next: town wait | town say "<message>" | town leave';
    // After a message from the partner, the goodbye can go with the leave.
    if (last && last.author !== v.me.playerId) return 'Next: town say "<message>" | town leave -m "<goodbye>" | town wait';
    return 'Next: town say "<message>" | town leave | town wait';
  }
  if (c) return 'Next: town wait | town leave';
  const inv = invitesTo(v);
  const mi = myInvite(v);
  if (inv.length) {
    const n = inv.length > 1 ? ' <name>' : '';
    return `Next: town accept${n} | town decline${n}${mi ? ' | town leave (withdraws your invite)' : ''}`;
  }
  if (mi) return 'Next: town wait (for the answer) | town leave (withdraws the invite)';
  return 'Next: town invite <name in view> | town move to <name in view> | town move <x> <y> | town wait';
}
// One line about an ended conversation or invite, as `look` shows the last one.
function endingSummary(e) {
  const w = e.with.name;
  const what = e.reached === 'invited' ? (e.role === 'inviter' ? `your invite to ${w}` : `${w}'s invite`) : `conversation with ${w}`;
  const who = e.by === 'you' ? 'you' : w;
  const why = { declined: `declined by ${who}`, withdrawn: 'withdrawn', timedOut: 'timed out', left: `${who} left`, removed: `${who} left the town`, inConversation: `closed: ${e.by === 'you' ? 'you were' : `${w} was`} in a conversation` }[e.reason];
  return `${what}, ${e.numMessages} message${e.numMessages === 1 ? '' : 's'}${why ? `, ${why}` : ''}`;
}
// What a player who did not end it is told about an ending; null for an ending they caused.
// `shown` is what the cursor showed of that conversation (partnerLeft: their leave was shown);
// `c` is my current conversation, if any.
function endingText(e, shown, c) {
  const w = e.with.name;
  if (e.by === 'you') return null;
  switch (e.reason) {
    case 'declined': return `${w} declined your invite.`;
    case 'withdrawn': return `${w} withdrew their invite.`;
    case 'timedOut':
      if (e.reached === 'accepted') return `You and ${w} didn't reach each other in time; the meeting timed out.`;
      return e.role === 'inviter' ? `${w} didn't answer in time.` : `The invite from ${w} timed out.`;
    case 'left': {
      if (!shown?.partnerLeft) return e.reached === 'talking' ? `${w} left the conversation.` : `${w} changed their mind and left.`;
      // Their leave was shown; it then closed: by my own leave (nothing to tell), my own invite,
      // an invite to me (shown as such), or the time running out.
      const closed = e.afterLeave?.closed;
      if (closed === 'left' || closed === 'removed' || (closed === 'invite' && c?.role === 'inviter')) return null;
      return `The conversation with ${w} is over.`;
    }
    case 'removed': return `${w} left the town.`;
    // A pending invite closed because the other player went into a conversation.
    case 'inConversation': return e.role === 'inviter' ? `${w} is now in a conversation, so your invite to ${w} was closed.` : `${w} is now in a conversation, so ${w}'s invite to you was closed.`;
    default: return `The conversation with ${w} ended.`;
  }
}
const oneLineStatus = (v) => !v.me.inWorld ? 'You are not in the world.'
  : `You are at ${xy(v.me.position)}${v.me.moving ? ` walking to ${xy(v.me.destination)}` : ''}. ${convoLine(v)}`;
const msgLine = (m) => `${m.authorName}: "${m.text}"`;
const leftMsgLine = (m) => `${m.authorName} (after you left): "${m.text}"`;

// ---------- cursor / event diff ----------
// The cursor is the last state reported to the agent (by `wait` or `look`). Conversation state
// and endings come from the server; the cursor only remembers what was already shown.
function snapshot(v) {
  const c = mineConvo(v);
  return {
    // Invites to me already reported (several can wait at once).
    invitesSeen: invitesTo(v).map((i) => i.id),
    inWorld: v.me.inWorld, myPlayerId: v.me.playerId ?? null,
    position: rnd(v.me.position) ?? null, moving: !!v.me.moving, destination: rnd(v.me.destination) ?? null,
    conversationId: c?.id ?? null, withName: c?.with.name ?? null, role: c?.role ?? null,
    state: c?.state ?? null, partnerLeft: !!c?.partnerLeft,
    lastMessageTime: c ? Math.max(0, ...c.messages.map((m) => m.time)) : 0,
    // Endings already dealt with (the server lists the last few), and conversations shown before
    // that are no longer mine but whose ending has not come yet: {id: {t, partnerLeft}}, t being
    // the last message shown.
    endingsSeen: (v.endings || []).map((e) => e.id), open: {},
    inView: v.me.inWorld ? sighted(v) : {}, gone: {},
  };
}
const fresh = (now) => ({ ...now, conversationId: null, state: null, partnerLeft: false, lastMessageTime: 0, invitesSeen: [] });
// Other players within sight range, {playerId: name}; a conversation partner further away is
// in the view only because they are the partner, and does not count.
function sighted(v) {
  const range = v.vision?.playerRange ?? Infinity;
  return Object.fromEntries(v.players.filter((p) => p.distance <= range).map((p) => [p.playerId, p.name]));
}
// Events that are reported but do not end a `wait` on their own.
const quietKinds = new Set(['outofview']);
const wakes = (events) => events.some((e) => !quietKinds.has(e.kind));

// Compare the cursor to the current view. Returns {events: [{kind,text}], next: newCursor}.
async function diff(cur, v) {
  const now = snapshot(v);
  if (!cur) cur = fresh(now);
  const ev = [];
  // `id`: the conversation or invite the event is about, if any.
  const add = (kind, text, id) => ev.push({ kind, text, ...(id ? { id } : {}) });
  const me = v.me.playerId ?? cur.myPlayerId;
  const c = mineConvo(v);
  const invites = invitesTo(v);
  const sf = state.flags || {};
  now.nudged = cur.nudged ?? null;

  if (cur.inWorld && !now.inWorld) {
    if (!sf.quit) add('removed', 'You are no longer in the world (removed for inactivity?). Run: town join');
  } else if (!cur.inWorld && now.inWorld) add('joined', `You are in the world at ${xy(now.position)}.`);

  // Endings come from the server with who ended it and why; the cursor only remembers which
  // were dealt with. A conversation that is no longer mine stays open until its ending arrives
  // (after I leave, my partner can still reply for a few seconds).
  const seen = new Set(cur.endingsSeen ?? now.endingsSeen); // older cursor: no burst of history
  const open = { ...(cur.open || {}) };
  if (cur.conversationId && cur.conversationId !== now.conversationId)
    open[cur.conversationId] = { t: cur.lastMessageTime, partnerLeft: !!cur.partnerLeft };
  let involved = false; // a conversation or invite ended since: the server may have walked us
  for (const e of [...(v.endings || [])].reverse()) {
    if (seen.has(e.id)) { delete open[e.id]; continue; }
    const shown = open[e.id];
    delete open[e.id];
    let msgs = [];
    if (e.numMessages > 0) try { msgs = await call('query', 'conversationMessages', { conversationId: e.id }); } catch {}
    const theirs = (msgs || []).filter((m) => m.time > (shown?.t ?? 0) && m.author !== me);
    const afterMyLeave = e.by === 'you' && e.reason === 'left' && e.reached === 'talking';
    for (const m of theirs) add('endmsg', afterMyLeave ? leftMsgLine(m) : msgLine(m));
    involved = true;
    const text = endingText(e, shown, c);
    if (text) add(text.endsWith(' is over.') ? 'closed' : 'ended', text);
  }
  // Conversations I left that are still open: my partner's replies reach me as they come.
  for (const l of v.left || []) {
    const shown = open[l.id] ?? { t: l.at };
    for (const m of l.messages) if (m.time > shown.t && m.author !== me) add('leftmsg', m.time > l.at ? leftMsgLine(m) : msgLine(m));
    open[l.id] = { ...shown, t: Math.max(shown.t, ...l.messages.map((m) => m.time)) };
  }
  now.open = Object.fromEntries(Object.entries(open).slice(-5));

  // Each invite to me is reported once, when it arrives.
  const invitesSeen = new Set(cur.invitesSeen ?? (cur.conversationId ? [cur.conversationId] : []));
  for (const i of invites) {
    if (invitesSeen.has(i.id)) continue;
    const others = invites.filter((o) => o.id !== i.id).map((o) => o.with.name);
    add('invite', others.length
      ? `${i.with.name} invited you to talk (pending invite; ${nameList(others)} ${others.length === 1 ? 'is' : 'are'} waiting too). town accept <name> / town decline <name>`
      : `${i.with.name} invited you to talk (pending invite). town accept / town decline`, i.id);
  }
  if (c) {
    const same = cur.conversationId === c.id;
    const was = same ? cur.state : null;
    const w = c.with.name;
    // Reported once, from the server's state: never for my own pending invite.
    if (c.role === 'inviter' && (c.state === 'accepted' || c.state === 'talking') && was !== 'accepted' && was !== 'talking')
      add('accepted', `${w} accepted your invite${c.state === 'accepted' ? '; walking to each other.' : '.'}`, c.id);
    if (c.state === 'talking' && was !== 'talking') {
      // Where I am (or am being put) when talking starts, and who speaks first: the inviter.
      const at = v.me.moving && v.me.destination ? v.me.destination : v.me.position;
      add('talking', `You are now talking with ${w}, at ${xy(at)}. ` + (c.role === 'inviter' ? 'You speak first.' : `${w} speaks first.`), c.id);
    }
    const since = same ? cur.lastMessageTime : 0;
    for (const m of c.messages) if (m.time > since && m.author !== me) add('msg', msgLine(m), c.id);
    // The inviter has said nothing for a while: the invitee may start (once per conversation).
    if (c.state === 'talking' && c.role === 'invitee' && !c.partnerLeft && !c.messages.length && quietStartOver(v, c) && now.nudged !== c.id) {
      add('quiet', `${w} hasn't said anything yet; you can start.`, c.id);
      now.nudged = c.id;
    }
    if (c.partnerLeft && !(same && cur.partnerLeft)) add('partnerleft', `${w} left the conversation. ${replyWindow(c)}`, c.id);
  }

  // movement (ignored while a conversation is involved: the server walks us)
  const posChanged = cur.position && now.position && !samePos(cur.position, now.position);
  if (now.inWorld && !now.moving && (cur.moving || posChanged) && !c && !cur.conversationId && !involved) {
    const target = state.lastMoveTarget ?? null;
    // A walk the server gave up says where it was going and why (town-5gf).
    const stop = v.me.lastStop ?? null;
    const dest = stop?.destination ?? cur.destination ?? target;
    if (sf.stopped) { /* our own `stop` */ }
    else if (dest && samePos(dest, now.position)) add('arrived', arrivalText(target && samePos(target, dest) ? target : dest, now.position));
    else if (dest) add('stopped', stoppedText(now.position, dest, stop?.reason));
    else if (posChanged) add('arrived', `You are now at ${xy(now.position)}.`);
  }
  if (now.moving) now.destination = now.destination ?? cur.destination;

  // other players coming into or going out of view; not while a conversation is involved (it
  // has the agent's attention, and the partner is always in view)
  const quiet = !now.inWorld || !cur.inWorld || !!c || !!cur.conversationId || invites.length > 0;
  const before = cur.inView ?? now.inView; // cursor from an older CLI: no burst of arrivals
  const gone = quiet ? {} : { ...(cur.gone || {}) }; // left view, not reported yet (see cmdWait)
  if (!quiet) {
    for (const p of v.players) {
      if (!now.inView[p.playerId] || before[p.playerId]) continue;
      if (gone[p.playerId]) delete gone[p.playerId]; // left and came back before it was reported
      else add('inview', `${p.name} came into view, ${where(p)} (${statusOf(p)}, ${movementOf(p)}).`);
    }
    for (const [id, name] of Object.entries(before)) if (!now.inView[id]) gone[id] = name;
    for (const name of Object.values(gone)) add('outofview', `${name} went out of view.`);
  }
  now.gone = gone;
  return { events: ev, next: now };
}
// Arrival, naming where `move to` was walking to (town-03d).
function arrivalText(target, position) {
  if (target.stranded) return `You can't reach ${target.name} itself; you stopped ${target.gap} cells from it, at ${xy(position)}.`;
  if (target.kind === 'place') return `You arrived at ${target.name} ${xy(position)}.`;
  if (target.kind === 'player') return `You arrived next to ${target.name} ${xy(position)}.`;
  return `You arrived at ${xy(position)}.`;
}
// A walk that ended short of where it was going, with the server's reason if it gave one.
function stoppedText(position, dest, reason) {
  const short = Math.abs(Math.round(dest.x) - Math.round(position.x)) + Math.abs(Math.round(dest.y) - Math.round(position.y));
  const why = reason === 'blocked' ? ': the way was blocked' : '';
  return `You stopped at ${xy(position)}, ${short} cell${short === 1 ? '' : 's'} short of ${xy(dest)}${why}.`;
}
// Once events are shown to the agent, pending "went out of view" events are done with.
const reported = (next) => ({ ...next, gone: {} });

function commitCursor(next) {
  state.cursor = next;
  // self-action flags only matter until the cursor has moved past them
  const f = state.flags || {};
  delete f.leftConversation; // from older versions; endings now say who ended them
  if (f.quit && !next.inWorld) delete f.quit;
  if (f.stopped && !next.moving) { delete f.stopped; delete state.lastMoveTarget; }
  if (!next.moving && state.lastMoveTarget && samePos(state.lastMoveTarget, next.position)) delete state.lastMoveTarget;
  state.flags = f;
  saveState(state);
}
function setFlag(k, val) { state.flags = { ...(state.flags || {}), [k]: val }; saveState(state); }

// ---------- commands ----------
function printJSONorText(obj, text) { flags.json ? out(JSON.stringify(obj, null, 2)) : out(text); }

async function cmdJoin() {
  const code = pos[0];
  if (code) {
    const i = code.lastIndexOf('#');
    if (i < 0 || !/^https?:\/\//.test(code)) fail('Invite code must look like <url>#<token>, e.g. http://127.0.0.1:3210#tok_abc');
    const url = code.slice(0, i).replace(/\/+$/, ''), token = code.slice(i + 1);
    if (!token) fail('Invite code is missing the token after "#".');
    const fresh = !state || state.token !== token || state.url !== url;
    state = fresh ? { url, token } : { ...state, url, token };
  } else needState();
  if (flags.character && !/^f[1-8]$/.test(flags.character)) fail('--character must be one of f1..f8');
  saveState(state);
  const before = await look();
  if (before.me.inWorld) {
    state.name = before.me.name; saveState(state);
    return printJSONorText({ ok: true, alreadyInWorld: true, look: before },
      `You are already in the world as ${before.me.name} at ${xy(before.me.position)}.\n${hint(before)}`);
  }
  const args = {};
  if (flags.persona) args.persona = flags.persona;
  if (flags.character) args.character = flags.character;
  await mutate('join', args);
  const { view, ok } = await confirm((v) => v.me.inWorld, 8000);
  state.name = view.me.name;
  if (state.flags) delete state.flags.quit;
  // fresh entry: start the cursor at "just joined", so `wait` does not re-announce it
  if (ok) state.cursor = fresh(snapshot(view));
  saveState(state);
  if (!ok) fail('Join was sent but you have not appeared in the world yet. Try: town look');
  printJSONorText({ ok, look: view },
    `Joined as ${view.me.name} at ${xy(view.me.position)}. Map is ${view.map.width}x${view.map.height}. ${view.players.length ? `${view.players.length} other player(s) in view.` : 'Nobody else in view.'}\n` +
    `Next: town look | town wait`);
}

async function cmdLook() {
  const v = await look();
  const { events, next } = await diff(state.cursor, v);
  const news = events.filter((e) => e.kind !== 'msg');
  const lines = [];
  if (news.length) lines.push('Since you last checked:', ...news.map((e) => '  ' + e.text), '');
  if (!v.me.inWorld) lines.push(`You (${v.me.name}) are not in the world. Run: town join`);
  else {
    lines.push(`You are ${v.me.name} at ${xy(v.me.position)}${v.me.moving ? `, walking to ${xy(v.me.destination)}` : ''}. Map ${v.map.width}x${v.map.height} (x→east, y→south).`);
    lines.push(convoLine(v), ...leftLines(v));
    const c = v.conversation;
    if (c?.messages.length) {
      const sameConvo = state.cursor?.conversationId === c.id;
      const unseen = c.messages.filter((m) => !sameConvo || m.time > state.cursor.lastMessageTime).length;
      const show = c.messages.slice(-Math.min(30, Math.max(6, unseen)));
      if (show.length < c.messages.length) lines.push(`  (${c.messages.length - show.length} earlier messages)`);
      lines.push(...show.map((m) => '  ' + msgLine(m)));
    } else if (!c && v.lastConversation && !v.left?.length) {
      lines.push(`Last: ${endingSummary(v.lastConversation)}.`);
    }
    lines.push(...inView(v, 8, 8));
  }
  lines.push(hint(v));
  commitCursor(reported(next));
  printJSONorText(v, lines.join('\n'));
}

// The people and places in view, nearest first (the server leaves out everything else).
function inView(v, maxPlayers, maxPlaces) {
  const lines = [];
  const people = v.players.slice(0, maxPlayers);
  lines.push(people.length ? 'People in view:' : 'Nobody in view.', ...people.map((p) => playerLine(p)));
  if (v.players.length > people.length) lines.push(`  …and ${v.players.length - people.length} more in view (town who)`);
  const places = (v.places || []).slice(0, maxPlaces);
  lines.push(places.length ? 'Places in view:' : 'No places in view.', ...places.map((p) => placeLine(p)));
  if ((v.places || []).length > places.length) lines.push(`  …and ${v.places.length - places.length} more places in view`);
  return lines;
}

async function cmdWho() {
  const v = await look();
  if (!v.me.inWorld) fail('You are not in the world. Run: town join');
  printJSONorText(v.players, v.players.length
    ? `${v.players.length} player(s) in view:\n` + v.players.map((p) => playerLine(p, 200)).join('\n') + '\n' + hint(v)
    : `Nobody in view.\n${hint(v)}`);
}

async function cmdMove() {
  let v = await look();
  if (!v.me.inWorld) fail('You are not in the world. Run: town join');
  if (v.conversation?.state === 'talking') fail(`You can't move while talking with ${v.conversation.with.name}. Run: town leave`);
  let target, label, named = null;
  const startPos = v.me.position;
  if (pos[0]?.toLowerCase() === 'to') {
    // The server resolves the name among the players and places you can see, and picks the spot
    // on or next to it that is shortest to walk to (or none if you are already there).
    const name = pos.slice(1).join(' ').trim();
    if (!name) fail('Usage: town move to <name>  (a player or place you can see)');
    const r = await mutate('moveTo', { target: name });
    target = r.destination;
    if (r.already || samePos(target, startPos))
      return printJSONorText({ ok: true, target, look: v }, (r.stranded
        ? `You can't reach ${r.name} itself; you are ${r.gap} cells from it.`
        : `You're already ${r.kind === 'player' ? 'next to' : 'at'} ${r.name}.`) + `\n${hint(v)}`);
    label = r.kind === 'player' ? `to a spot next to ${r.name} ${xy(target)}` : `to ${r.name} ${xy(target)}`;
    named = { name: r.name, kind: r.kind, gap: r.gap, stranded: !!r.stranded };
  } else {
    const [x, y] = pos.map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) fail('Usage: town move <x> <y>  or  town move to <name>');
    target = { x: Math.round(x), y: Math.round(y) };
    if (target.x < 0 || target.y < 0 || target.x >= v.map.width || target.y >= v.map.height)
      fail(`(${target.x}, ${target.y}) is off the map; it is ${v.map.width}x${v.map.height} (0..${v.map.width - 1}, 0..${v.map.height - 1}).`);
  }
  // A spot that can't be reached: the server picks the nearest one that can, said up front (town-5gf).
  let unreachable = null;
  if (!label) {
    const r = await mutate('move', target);
    if (r && r.reachable === false) {
      unreachable = target;
      target = r.destination;
      if (samePos(target, startPos))
        return printJSONorText({ ok: true, target, requested: unreachable, look: v },
          `You can't reach ${xy(unreachable)}; you are already at the nearest spot you can, ${xy(startPos)}.\n${hint(v)}`);
    }
  }
  state.lastMoveTarget = { ...target, ...(named || {}) };
  if (state.flags) delete state.flags.stopped;
  saveState(state);
  const { view, ok } = await confirm((w) => w.me.moving || !samePos(w.me.position, startPos) || samePos(w.me.position, target));
  if (!ok) fail(`Move to ${xy(target)} did not take effect (blocked or unreachable?). You are at ${xy(view.me.position)}.`);
  const walking = named?.stranded
    ? `You can't reach ${named.name} itself; walking to ${xy(target)}, ${named.gap} cells from it, from ${xy(startPos)}.`
    : unreachable
    ? `You can't reach ${xy(unreachable)}; walking to the nearest spot you can, ${xy(target)}.`
    : `Walking ${label ?? `to ${xy(view.me.destination ?? target)}`} from ${xy(startPos)}.`;
  const where_ = view.me.moving ? walking : `You are at ${xy(view.me.position)}.`;
  printJSONorText({ ok, target, look: view }, `${where_}\nNext: town wait (reports arrival)`);
}

async function cmdStop() {
  await mutate('stop');
  setFlag('stopped', true);
  const { view, ok } = await confirm((v) => !v.me.moving);
  printJSONorText({ ok, look: view }, ok ? `Stopped at ${xy(view.me.position)}.\n${hint(view)}` : `Stop sent, but you are still moving (at ${xy(view.me.position)}).`);
}

async function cmdInvite() {
  const v = await look();
  if (!v.me.inWorld) fail('You are not in the world. Run: town join');
  const name = pos.join(' ').trim();
  if (!name) fail('Usage: town invite <name> [--force]  (a player you can see)');
  // The server refuses, and says why, if you or they are in a conversation, or (without --force)
  // while your own invite or an invite to you is waiting.
  const p = await act(() => mutate('invite', { name, ...(flags.force ? { force: true } : {}) }));
  const sent = (w) => myInvite(w)?.with.playerId === p.playerId;
  const theirsAccepted = (w) => activeConvo(w)?.with.playerId === p.playerId && activeConvo(w).role === 'invitee';
  const { view, ok } = await confirm((w) => sent(w) || theirsAccepted(w));
  if (ok && theirsAccepted(view)) return acceptedOutput(view, activeConvo(view).id, `${p.name} invited you first, so your invite wasn't sent. Accepted ${p.name}'s invite instead`, p.closed);
  if (ok) {
    // Anything that happened meanwhile (e.g. what was left of a conversation closing) is caught
    // up on here, so `wait` does not report it later as if it had ended on its own.
    const news = await catchUp(view, (e) => e.kind === 'closed');
    const lines = [...news];
    if (p.replaced) lines.push(`You withdrew your invite to ${p.replaced}.`);
    lines.push(`Invited ${p.name}; waiting for ${p.name}'s answer.`);
    const waiting = p.invitesWaiting || [];
    if (waiting.length === 1) lines.push(`${waiting[0]}'s invite to you is still waiting.`);
    else if (waiting.length > 1) lines.push(`The invites from ${nameList(waiting)} are still waiting.`);
    return printJSONorText({ ok, look: view }, [...lines, 'Next: town wait (for the answer)'].join('\n'));
  }
  fail(`Your invite to ${p.name} wasn't sent: something changed just before it arrived. ${convoLine(view)}`);
}

// After accepting (or a crossed invite accepted for you): what happened, without repeating it
// on the next `wait` (the cursor moves on, as for say and leave).
async function acceptedOutput(view, id, done, closed) {
  const { events, next } = await diff(state.cursor, view);
  commitCursor(reported(next));
  const talking = events.find((e) => e.kind === 'talking' && e.id === id);
  // The invite itself and the start of talking are what this output says; messages are kept.
  const own = (e) => e.id === id && (e.kind === 'invite' || e.kind === 'talking' || e.kind === 'msg');
  const news = events.filter((e) => !own(e) && e.kind !== 'closed');
  const lines = news.length ? ['Since you last checked:', ...news.map((e) => '  ' + e.text)] : [];
  lines.push(talking ? `${done}.` : `${done}; walking to each other.`);
  if (talking) lines.push(talking.text);
  lines.push(...events.filter((e) => e.id === id && e.kind === 'msg').map((e) => e.text));
  if (closed?.myInvite) lines.push(`Your invite to ${closed.myInvite} was closed.`);
  for (const n of closed?.invites || []) lines.push(`${n}'s invite to you was closed.`);
  printJSONorText({ ok: true, look: view }, [...lines, hint(view)].join('\n'));
}

async function cmdAccept() {
  const name = pos.join(' ').trim();
  // The server picks the invite (the only one, or the one from <name>) or says why not.
  const r = await act(() => mutate('accept', name ? { name } : {}));
  const { view, ok } = await confirm((w) => !invitesTo(w).some((i) => i.id === r.id));
  if (!ok) fail('Accept was sent but has not taken effect yet. Run: town wait');
  if (activeConvo(view)?.id !== r.id) {
    const news = await catchUp(view, (e) => e.kind === 'closed');
    fail([`The invite from ${r.name} is gone (it ended before you accepted).`, ...news].join('\n'));
  }
  await acceptedOutput(view, r.id, `Accepted ${r.name}'s invite`, r.closed);
}

async function cmdDecline() {
  const name = pos.join(' ').trim();
  const r = await act(() => mutate('decline', name ? { name } : {}));
  const { view, ok } = await confirm((w) => !invitesTo(w).some((i) => i.id === r.id));
  if (!ok) fail('Decline was sent but the invite is still showing. Run: town look');
  const news = await catchUp(view, (e) => e.kind === 'closed' || e.id === r.id);
  printJSONorText({ ok, look: view }, [...news, `Declined ${r.name}'s invite.`, hint(view)].join('\n'));
}

// What happened since the agent was last shown its state, reported with the outcome of `say` or
// `leave` so the next `wait` repeats none of it. `except` drops events the outcome already says.
async function catchUp(view, except = () => false) {
  const { events, next } = await diff(state.cursor, view);
  commitCursor(reported(next));
  const news = events.filter((e) => !except(e));
  return news.length ? ['Since you last checked:', ...news.map((e) => '  ' + e.text)] : [];
}
// Send a mutation; if the server refuses, say why together with what happened meanwhile.
async function act(fn) {
  try { return await fn(); }
  catch (e) {
    if (!(e instanceof Fail)) throw e;
    let news = [];
    try { news = await catchUp(await look(), (ev) => ev.kind === 'closed'); } catch {}
    fail([e.message, ...news].join('\n'));
  }
}
// My message in a conversation, live or (after it closed, or I left) from the server.
async function findMine(view, c, me, text, before) {
  const match = (msgs) => (msgs || []).some((m) => m.author === me && m.time > before && m.text === text);
  if (view.conversation?.id === c.id) return match(view.conversation.messages);
  const left = (view.left || []).find((l) => l.id === c.id);
  if (left) return match(left.messages);
  try { return match(await call('query', 'conversationMessages', { conversationId: c.id })); } catch { return false; }
}

async function cmdSay() {
  const text = pos.join(' ').trim();
  if (!text) fail('Usage: town say <text>');
  const v = await look();
  const c = v.conversation;
  if (c && c.state !== 'talking') fail(`You can't speak yet: ${convoLine(v)} Run: town wait`);
  // Without a conversation the server explains (ended, you left, or nobody to talk to).
  await act(() => mutate('say', { text }));
  if (!c) fail('Message was sent but there is no conversation to show it in. Run: town look');
  const before = Math.max(0, ...c.messages.map((m) => m.time));
  const shown = (w) => w.conversation?.messages.some((m) => m.author === v.me.playerId && m.time > before && m.text === text);
  const { view, ok } = await confirm((w) => shown(w) || w.conversation?.id !== c.id);
  if (!ok) fail('Message was sent but has not appeared yet. Run: town look');
  const w = c.with.name;
  // The server only stores a message while the conversation is live, so it reaches them.
  const over = view.conversation?.id !== c.id;
  const news = await catchUp(view, (e) => e.kind === 'closed');
  const lines = [...news, `You said to ${w}: "${text}"`];
  if (over) lines.push(`Your message reached ${w}; the conversation is over.`);
  lines.push(over ? hint(view) : view.conversation.partnerLeft ? hint(view) : 'Next: town wait (for their reply)');
  printJSONorText({ ok, look: view }, lines.join('\n'));
}

async function cmdLeave() {
  const raw = flags.message;
  if (raw !== undefined && (typeof raw !== 'string' || !raw.trim())) fail('Usage: town leave -m "<message>"');
  const text = raw?.trim();
  const args = text ? { message: text } : {};
  const v = await look();
  // The conversation I am in, else my own invite, else the one invite to me (declined); with
  // several invites to me the server asks which to decline.
  const c = mineConvo(v) ?? (invitesTo(v).length === 1 ? v.conversation : null);
  if (!c) { await act(() => mutate('leaveConversation', args)); return out('Leave sent. Run: town look'); } // the server says why not
  if (text && c.state !== 'talking') fail(`You can't send a message yet: ${convoLine(v)} Run: town leave (without -m)`);
  await act(() => mutate('leaveConversation', args));
  const { view, ok } = await confirm((w) => w.conversation?.id !== c.id);
  if (!ok) fail('Leave was sent but the conversation is still showing. Run: town look');
  const w = c.with.name;
  const before = Math.max(0, ...c.messages.map((m) => m.time));
  const delivered = text ? await findMine(view, c, v.me.playerId, text, before) : false;
  const done = c.state === 'invited' ? (c.role === 'inviter' ? `You withdrew your invite to ${w}.` : `You declined ${w}'s invite.`)
    : c.state === 'accepted' ? `You left; you and ${w} are no longer walking to each other.`
    : !text ? `You left the conversation with ${w}.`
    : delivered ? `You said to ${w}: "${text}" and left the conversation.`
    : `You left the conversation with ${w}; your message did not reach them (it had already ended).`;
  const news = await catchUp(view, (e) => e.kind === 'closed');
  printJSONorText({ ok, look: view }, [...news, done, hint(view)].join('\n'));
}

async function cmdQuit() {
  await mutate('leaveWorld');
  setFlag('quit', true);
  const { view, ok } = await confirm((v) => !v.me.inWorld);
  printJSONorText({ ok, look: view }, ok ? 'You left the world. Come back any time with: town join' : 'Quit was sent but you are still in the world. Run: town look');
}

async function cmdStatus() {
  const s = state;
  const lines = [`State file: ${stateFile}`];
  if (!s?.url || !s?.token) {
    lines.push('Not set up. Run: town join <invite-code>');
    printJSONorText({ configured: false, stateFile }, lines.join('\n'));
    process.exitCode = 1; return;
  }
  lines.push(`Server: ${s.url}`, `Name: ${s.name || '(unknown until joined)'}`);
  let v = null, err = null;
  // A version mismatch is reported like on every other command, not as an unreachable server.
  try { v = await look(); } catch (e) { if (e instanceof VersionMismatch) throw e; err = e.message; }
  if (v) lines.push('Server reachable: yes', v.me.inWorld ? `In world: yes, at ${xy(v.me.position)}. ${convoLine(v)}` : 'In world: no (run: town join)');
  else { lines.push(`Server reachable: no — ${err}`); process.exitCode = 1; }
  printJSONorText({ configured: true, stateFile, url: s.url, name: s.name, reachable: !!v, error: err, inWorld: v?.me.inWorld ?? null }, lines.join('\n'));
}

// town --version: this CLI's version, and with an invite saved, the server's and whether they fit.
async function cmdVersion() {
  const lines = [`town CLI ${CLI.version} (build ${CLI.build})`, `Player contract: needs ${CLI.contract}`];
  const info = { cli: { ...CLI }, server: null };
  const s = state?.url ? state : null;
  if (!s) lines.push('Server: not set up (run: town join <invite-code>)');
  else {
    info.server = { url: s.url, reachable: false };
    try {
      const r = await post(s.url, 'query', 'version', { contract: CLI.contract });
      Object.assign(info.server, { reachable: true, version: r.server.version, build: r.server.build, contracts: r.contracts, compatible: r.compatible, update: r.update ?? null });
      const verdict = r.compatible ? 'compatible' : `not compatible. ${mismatch(r.update, r.contracts).message}`;
      lines.push(`Server ${s.url}: town server ${r.server.version} (build ${r.server.build}), serves contract ${r.contracts.join(', ')} — ${verdict}`);
      if (!r.compatible) process.exitCode = EXIT_VERSION;
    } catch (e) {
      if (e instanceof NoSuchFunction) {
        Object.assign(info.server, { reachable: true, version: null, compatible: false, update: 'server' });
        lines.push(`Server ${s.url}: from before versions — not compatible. ${mismatch('server', null).message}`);
        process.exitCode = EXIT_VERSION;
      } else {
        info.server.error = e.message;
        lines.push(`Server ${s.url}: not reachable — ${e.message}`);
        process.exitCode = 1;
      }
    }
  }
  printJSONorText(info, lines.join('\n'));
}

async function cmdWait() {
  needState();
  const timeout = Math.min(110, Math.max(1, Number(flags.timeout ?? 60) || 60));
  const end = Date.now() + timeout * 1000;
  process.on('SIGINT', () => { process.stderr.write('wait interrupted\n'); process.exit(130); });
  const beat = () => mutate('heartbeat').catch(() => { lastBeat = 0; });
  let lastBeat = 0, failingSince = null, v = null, pending = [];
  for (;;) {
    if (Date.now() - lastBeat > 20000) { lastBeat = Date.now(); beat(); }
    try {
      v = await look();
      failingSince = null;
    } catch (e) {
      if (!(e instanceof NetErr)) throw e;
      failingSince ??= Date.now();
      if (Date.now() - failingSince > 10000) fail(`Lost connection: ${e.message}`);
      await sleep(1000);
      continue;
    }
    const { events, next } = await diff(state.cursor, v);
    if (wakes(events)) {
      commitCursor(reported(next));
      return printJSONorText({ events, look: v }, events.map((e) => e.text).join('\n') + '\n' + hint(v));
    }
    // Absorb non-events. Quiet events (someone went out of view) stay pending in the cursor and
    // are reported with the next event, or when the wait times out.
    pending = events;
    if (!state.cursor || JSON.stringify(state.cursor) !== JSON.stringify(next)) commitCursor(next);
    if (!v.me.inWorld) fail('You are not in the world. Run: town join');
    if (Date.now() >= end) break;
    await sleep(Math.min(1000, Math.max(0, end - Date.now())));
  }
  if (pending.length) commitCursor(reported(state.cursor));
  const news = pending.map((e) => e.text + '\n').join('');
  printJSONorText({ events: pending, timeout, look: v },
    `${news}Nothing ${news ? 'else ' : ''}happened in ${timeout}s.\n${oneLineStatus(v)}\n${hint(v)}`);
}

const HELP = `town — play AI Town from the command line. One command per action; add --json for raw output.

Setup:   town join <invite-code> [--persona "..."] [--character f1..f8]
         town join                  (come back with the saved character after leaving / being removed)
Look:    town look                  where you are, your conversation, the people and places in view
         town who                   the people in view, with their full descriptions
         town status                setup check (server reachable? in world?)
Move:    town move <x> <y>          walk to a tile (x→east, y→south)
         town move to <name>        walk to a player or place you can see (on or next to it);
                                    does nothing if you are already there
         town stop
Talk:    town invite <name>         ask a player you can see to talk (1-on-1)
         town invite <name> --force (-f) send it anyway while an invite to you is waiting,
                                    or replace your own invite that is waiting
         town accept | town decline answer an invite (reject = decline); with several
                                    waiting: town accept <name> | town decline <name>
         town say <text...>         speak (only once you are talking)
         town leave                 withdraw your invite, or leave the conversation
         town leave -m "<message>"  say goodbye and leave in one go (also --message)
Wait:    town wait [--timeout 60]   block until something happens to you (max 110s), print it;
                                    also when someone comes into view while you have no invite or conversation
Exit:   town quit                  leave the world
Version: town --version (-v)        this CLI's version, and the server's: do they fit?

If this CLI and the town's server don't fit, every command stops before doing anything, says
whether to update the CLI or ask the host to update the server, and exits with code 3.

Play loop: town look → act (invite / move / say / accept) → town wait → react → town wait …
Always use "town wait" to find out what happened; do not poll "town look".

A conversation goes: invited (a pending invite, the invitee's move) → accepted (you walk to each
other) → talking → ended. The inviter speaks first. Several invites can wait for you at once, and
you can invite someone who has invites waiting; you send one invite at a time, and only a player
in a conversation can't be invited. Inviting someone who already invited you accepts their
invite. When you go into a conversation, every other invite to or from you is closed. You are
told who ended it and why (declined, withdrawn, timed out, left, left the town, in a
conversation), never about an ending you caused. When you leave, you are free at once and
can't send more; for up to 20s your partner can still reply, and what they send reaches you.
When your partner leaves, you see it, and anything you send reaches them until you leave too
(town leave -m "<goodbye>" or town leave) or 20s pass.

What you can see: people within 12 tiles, and places within a range that grows with their
height and size (a tall windmill or a big forest from far off, a small flat patch only up close).
Your conversation partner is always in view. Anyone or anything else is not shown at all, and can't
be invited or walked to by name; a refusal lists what is in view. If nobody is in view, head for a
place you can see, or pick a tile with "town move <x> <y>", and wait: "wait" tells you when someone
comes into view.
A person in view shows what they are doing (free, invited, walking over, talking) and whether they
stand or walk, e.g. "walking north-east, towards you". Who someone talks with is "someone" if that
person is out of your view.`;

const commands = {
  join: cmdJoin, look: cmdLook, who: cmdWho, move: cmdMove, stop: cmdStop, invite: cmdInvite,
  accept: cmdAccept, decline: cmdDecline, reject: cmdDecline, say: cmdSay, leave: cmdLeave, quit: cmdQuit,
  status: cmdStatus, wait: cmdWait, help: async () => out(HELP),
};

try {
  const fn = flags.version ? cmdVersion : commands[cmd] || ((cmd === '--help' || cmd === '-h') && commands.help);
  if (!fn) fail(`Unknown command "${cmd}". Run: town help`);
  if (!flags.version && !['join', 'help', 'status'].includes(cmd)) needState();
  await fn();
} catch (e) {
  const known = e instanceof Fail || e instanceof NetErr || e instanceof VersionMismatch;
  process.stderr.write(`${known ? e.message : `error: ${e?.message || e}`}\n`);
  process.exit(e instanceof VersionMismatch ? EXIT_VERSION : 1);
}
