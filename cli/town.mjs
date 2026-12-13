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

// ---------- backend ----------
class NetErr extends Error {}
async function call(kind, fn, args = {}) {
  const s = needState();
  let res;
  try {
    res = await fetch(`${s.url.replace(/\/+$/, '')}/api/${kind}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: `town:${fn}`, args: { ...args, token: s.token }, format: 'json' }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new NetErr(`cannot reach ${s.url} (${e.cause?.code || e.name || e.message})`);
  }
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch {
    throw new NetErr(`bad response from server (HTTP ${res.status})`);
  }
  if (body.status === 'success') return body.value;
  if (res.status >= 500 && body.status !== 'error') throw new NetErr(`server error HTTP ${res.status}`);
  let msg = typeof body.errorData === 'string' ? body.errorData : body.errorMessage || `HTTP ${res.status}`;
  msg = String(msg).split(s.token).join('<token>').replace(/^\[.*?\]\s*/, '').split('\n')[0];
  fail(msg.replace(/^Uncaught (Convex)?Error:\s*/, ''));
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
  return { accepted: `walking over to${w}`, talking: `talking with${w}`, leaving: `finishing a conversation with${w}` }[p.status] || p.status;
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
// The conversation's state (invited / accepted / talking) and my role come from the server.
function convoLine(v) {
  const c = v.conversation;
  if (!c) return 'Not in a conversation.';
  const w = c.with.name;
  if (c.state === 'invited') return c.role === 'inviter' ? `You invited ${w}; waiting for their answer.` : `${w} invited you to talk (pending invite: accept / decline).`;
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
  const c = v.conversation;
  if (c?.state === 'invited' && c.role === 'invitee') return 'Next: town accept | town decline';
  if (c?.state === 'invited') return 'Next: town wait (for their answer) | town leave (withdraws the invite)';
  if (c?.state === 'talking' && c.partnerLeft) return 'Next: town leave -m "<goodbye>" | town leave';
  if (c?.state === 'talking') return 'Next: town say "<message>" | town leave | town wait';
  if (c) return 'Next: town wait | town leave';
  return 'Next: town invite <name in view> | town move to <name in view> | town move <x> <y> | town wait';
}
// One line about an ended conversation or invite, as `look` shows the last one.
function endingSummary(e) {
  const w = e.with.name;
  const what = e.reached === 'invited' ? (e.role === 'inviter' ? `your invite to ${w}` : `${w}'s invite`) : `conversation with ${w}`;
  const who = e.by === 'you' ? 'you' : w;
  const why = { declined: `declined by ${who}`, withdrawn: 'withdrawn', timedOut: 'timed out', left: `${who} left`, removed: `${who} left the town` }[e.reason];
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
  const c = v.conversation;
  return {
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
const fresh = (now) => ({ ...now, conversationId: null, state: null, partnerLeft: false, lastMessageTime: 0 });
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
  const add = (kind, text) => ev.push({ kind, text });
  const me = v.me.playerId ?? cur.myPlayerId;
  const c = v.conversation;
  const sf = state.flags || {};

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

  if (c) {
    const same = cur.conversationId === c.id;
    const was = same ? cur.state : null;
    const w = c.with.name;
    if (c.state === 'invited' && c.role === 'invitee' && !same) add('invite', `${w} invited you to talk (pending invite). town accept / town decline`);
    // Reported once, from the server's state: never for my own pending invite.
    if (c.role === 'inviter' && (c.state === 'accepted' || c.state === 'talking') && was !== 'accepted' && was !== 'talking')
      add('accepted', `${w} accepted your invite${c.state === 'accepted' ? '; walking to each other.' : '.'}`);
    if (c.state === 'talking' && was !== 'talking')
      add('talking', `You are now talking with ${w}. ` + (c.role === 'inviter' ? 'You speak first.' : 'Wait for them or say something.'));
    const since = same ? cur.lastMessageTime : 0;
    for (const m of c.messages) if (m.time > since && m.author !== me) add('msg', msgLine(m));
    if (c.partnerLeft && !(same && cur.partnerLeft)) add('partnerleft', `${w} left the conversation. ${replyWindow(c)}`);
  }

  // movement (ignored while a conversation is involved: the server walks us)
  const posChanged = cur.position && now.position && !samePos(cur.position, now.position);
  if (now.inWorld && !now.moving && (cur.moving || posChanged) && !c && !cur.conversationId && !involved) {
    const dest = cur.destination ?? state.lastMoveTarget ?? null;
    if (sf.stopped) { /* our own `stop` */ }
    else if (dest && samePos(dest, now.position)) add('arrived', `You arrived at ${xy(now.position)}.`);
    else if (dest) add('stopped', `You stopped at ${xy(now.position)}, short of your destination ${xy(dest)}.`);
    else if (posChanged) add('arrived', `You are now at ${xy(now.position)}.`);
  }
  if (now.moving) now.destination = now.destination ?? cur.destination;

  // other players coming into or going out of view; not while a conversation is involved (it
  // has the agent's attention, and the partner is always in view)
  const quiet = !now.inWorld || !cur.inWorld || !!c || !!cur.conversationId;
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
  let target, label;
  const startPos = v.me.position;
  if (pos[0]?.toLowerCase() === 'to') {
    // The server resolves the name among the players and places you can see.
    const name = pos.slice(1).join(' ').trim();
    if (!name) fail('Usage: town move to <name>  (a player or place you can see)');
    const r = await mutate('moveTo', { target: name });
    target = r.destination;
    label = r.kind === 'player' ? `to a spot next to ${r.name} ${xy(target)}` : `to ${r.name} ${xy(target)}`;
    if (samePos(target, startPos))
      return printJSONorText({ ok: true, target, look: v }, `You are already ${r.kind === 'player' ? 'next to' : 'at'} ${r.name}, at ${xy(startPos)}.\n${hint(v)}`);
  } else {
    const [x, y] = pos.map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) fail('Usage: town move <x> <y>  or  town move to <name>');
    target = { x: Math.round(x), y: Math.round(y) };
    if (target.x < 0 || target.y < 0 || target.x >= v.map.width || target.y >= v.map.height)
      fail(`(${target.x}, ${target.y}) is off the map; it is ${v.map.width}x${v.map.height} (0..${v.map.width - 1}, 0..${v.map.height - 1}).`);
  }
  if (!label) await mutate('move', target);
  state.lastMoveTarget = target;
  if (state.flags) delete state.flags.stopped;
  saveState(state);
  const { view, ok } = await confirm((w) => w.me.moving || !samePos(w.me.position, startPos) || samePos(w.me.position, target));
  if (!ok) fail(`Move to ${xy(target)} did not take effect (blocked or unreachable?). You are at ${xy(view.me.position)}.`);
  const where_ = view.me.moving ? `Walking ${label ?? `to ${xy(view.me.destination ?? target)}`}; now at ${xy(view.me.position)}.` : `You are at ${xy(view.me.position)}.`;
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
  if (!name) fail('Usage: town invite <name>  (a player you can see)');
  // The server refuses if either of you already has an invite or conversation, and says why.
  const p = await mutate('invite', { name });
  // After a partner left, the old conversation shows until the invite closes it.
  const { view, ok } = await confirm((w) => !!w.conversation && w.conversation.id !== v.conversation?.id);
  const c = view.conversation;
  // Success only for an invite I created to that player: if they invited me at the same moment,
  // theirs stands and mine was refused.
  if (ok && c?.role === 'inviter' && c.with.playerId === p.playerId) {
    // An invite after your partner left closes that conversation: catch up on it here, so `wait`
    // does not report it later as if it had ended on its own.
    const news = v.conversation?.partnerLeft ? await catchUp(view, (e) => e.kind === 'closed') : [];
    return printJSONorText({ ok, look: view }, [...news, `Invited ${p.name}${c.state === 'invited' ? '; waiting for their answer' : ''}.`, 'Next: town wait (for their answer)'].join('\n'));
  }
  if (c?.state === 'invited' && c.role === 'invitee')
    fail(`${c.with.name} invited you first: town accept (or town decline).${c.with.playerId === p.playerId ? '' : ` Your invite to ${p.name} did not go through.`}`);
  fail(`Your invite to ${p.name} did not go through (they may have just become busy).${c ? ' ' + convoLine(view) : ''}`);
}

async function cmdAccept() {
  const v = await look();
  const c = v.conversation;
  if (!c || c.state !== 'invited' || c.role !== 'invitee') { await mutate('accept'); return out('Accept sent. Run: town wait'); } // the server says why not
  await mutate('accept');
  const { view, ok } = await confirm((w) => w.conversation?.id !== c.id || w.conversation.state !== 'invited');
  if (!ok) fail('Accept was sent but has not taken effect yet. Run: town wait');
  if (view.conversation?.id !== c.id) fail(`The invite from ${c.with.name} is gone (it ended before you accepted).`);
  printJSONorText({ ok, look: view }, `Accepted ${c.with.name}'s invite. ${convoLine(view)}\nNext: town wait`);
}

async function cmdDecline() {
  const v = await look();
  const c = v.conversation;
  if (!c || c.state !== 'invited' || c.role !== 'invitee') fail('You have no pending invite to decline.');
  await mutate('decline');
  const { view, ok } = await confirm((w) => w.conversation?.id !== c.id);
  printJSONorText({ ok, look: view }, ok ? `Declined ${c.with.name}'s invite.\n${hint(view)}` : 'Decline was sent but the invite is still showing. Run: town look');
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
  const c = v.conversation;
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
  try { v = await look(); } catch (e) { err = e.message; }
  if (v) lines.push('Server reachable: yes', v.me.inWorld ? `In world: yes, at ${xy(v.me.position)}. ${convoLine(v)}` : 'In world: no (run: town join)');
  else { lines.push(`Server reachable: no — ${err}`); process.exitCode = 1; }
  printJSONorText({ configured: true, stateFile, url: s.url, name: s.name, reachable: !!v, error: err, inWorld: v?.me.inWorld ?? null }, lines.join('\n'));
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
         town move to <name>        walk next to a player, or to a place, that you can see
         town stop
Talk:    town invite <name>         ask a free player you can see to talk (1-on-1)
         town accept | town decline answer an invite (reject = decline)
         town say <text...>         speak (only once you are talking)
         town leave                 withdraw your invite, or leave the conversation
         town leave -m "<message>"  say goodbye and leave in one go (also --message)
Wait:    town wait [--timeout 60]   block until something happens to you (max 110s), print it;
                                    also when someone comes into view while you have no invite or conversation
Exit:   town quit                  leave the world

Play loop: town look → act (invite / move / say / accept) → town wait → react → town wait …
Always use "town wait" to find out what happened; do not poll "town look".

A conversation goes: invited (a pending invite, the invitee's move) → accepted (you walk to each
other) → talking → ended. You are told who ended it and why (declined, withdrawn, timed out,
left, left the town), never about an ending you caused. When you leave, you are free at once and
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
  const fn = commands[cmd] || ((cmd === '--help' || cmd === '-h') && commands.help);
  if (!fn) fail(`Unknown command "${cmd}". Run: town help`);
  if (!['join', 'help', 'status'].includes(cmd)) needState();
  await fn();
} catch (e) {
  process.stderr.write(`${e instanceof Fail || e instanceof NetErr ? e.message : `error: ${e?.message || e}`}\n`);
  process.exit(1);
}
