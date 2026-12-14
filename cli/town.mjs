#!/usr/bin/env node
// town — a zero-dependency CLI for playing AI Town from an agent harness.
// Node 18+, built-in fetch only. Run `node cli/town.mjs help`.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// ---------- args ----------
const argv = process.argv.slice(2);
const flags = {};
const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--json') flags.json = true;
  else if (a === '--version' || a === '-v') flags.version = true;
  else if (a === '--force' || a === '-f') flags.force = true; // for listen: -f is --follow
  else if (a === '--follow') flags.follow = true;
  else if (a === '--replace') flags.replace = true;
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
const CLI = { version: '0.1.0', build: 'dev', contract: '0.1.1' };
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
// The conversation that is mine: the one I am in, or my own invite (not invites to me).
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
    if (!last && c.role === 'invitee' && !quietStartOver(v, c)) return 'Next: town listen | town say "<message>" | town leave';
    // After a message from the partner, the goodbye can go with the leave.
    if (last && last.author !== v.me.playerId) return 'Next: town say "<message>" | town leave -m "<goodbye>" | town listen';
    return 'Next: town say "<message>" | town leave | town listen';
  }
  if (c) return 'Next: town listen | town leave';
  const inv = invitesTo(v);
  const mi = myInvite(v);
  if (inv.length) {
    const n = inv.length > 1 ? ' <name>' : '';
    return `Next: town accept${n} | town decline${n}${mi ? ' | town leave (withdraws your invite)' : ''}`;
  }
  if (mi) return 'Next: town listen (for the answer) | town leave (withdraws the invite)';
  return 'Next: town invite <name in view> | town move to <name in view> | town move <x> <y> | town listen';
}
// One line about an ended conversation or invite, as `look` shows the last one.
function endingSummary(e) {
  const w = e.with.name;
  const what = e.reached === 'invited' ? (e.role === 'inviter' ? `your invite to ${w}` : `${w}'s invite`) : `conversation with ${w}`;
  const who = e.by === 'you' ? 'you' : w;
  const why = { declined: `declined by ${who}`, withdrawn: 'withdrawn', timedOut: 'timed out', left: `${who} left`, removed: `${who} left the town`, inConversation: `closed: ${e.by === 'you' ? 'you were' : `${w} was`} in a conversation` }[e.reason];
  return `${what}, ${e.numMessages} message${e.numMessages === 1 ? '' : 's'}${why ? `, ${why}` : ''}`;
}
const oneLineStatus = (v) => !v.me.inWorld ? 'You are not in the world.'
  : `You are at ${xy(v.me.position)}${v.me.moving ? ` walking to ${xy(v.me.destination)}` : ''}. ${convoLine(v)}`;
const msgLine = (m) => `${m.authorName}: "${m.text}"`;
const leftMsgLine = (m) => `${m.authorName} (after you left): "${m.text}"`;

// ---------- events (town listen) ----------
// The server records everything that happens to the player, numbered (town-s9n): invites,
// answers, talking, messages, endings with who and why, people coming into and going out of view,
// arriving or stopping short. The cursor is one number: the last event delivered, kept by the
// server (and here, in case a listener is stopped between printing an event and saying so).
// One listener per player at a time (town-c3a).
const hhmmss = (t) => new Date(t).toTimeString().slice(0, 8);
// What the player is told about an ended conversation or invite (never one they caused: the
// server leaves those out).
function endingText(e) {
  const w = e.with.name;
  switch (e.reason) {
    case 'declined': return `${w} declined your invite.`;
    case 'withdrawn': return `${w} withdrew their invite.`;
    case 'timedOut':
      if (e.reached === 'accepted') return `You and ${w} didn't reach each other in time; the meeting timed out.`;
      return e.role === 'inviter' ? `${w} didn't answer in time.` : `The invite from ${w} timed out.`;
    // After their leave was reported: what was left of it closed (time up, or an invite to you).
    case 'left':
      if (e.afterLeave) return `The conversation with ${w} is over.`;
      return e.reached === 'talking' ? `${w} left the conversation.` : `${w} changed their mind and left.`;
    case 'removed': return `${w} left the town.`;
    // A pending invite closed because one of the two went into a conversation.
    case 'inConversation': {
      const who = e.by === 'you' ? 'You are' : `${w} is`;
      return e.role === 'inviter' ? `${who} now in a conversation, so your invite to ${w} was closed.` : `${who} now in a conversation, so ${w}'s invite to you was closed.`;
    }
    default: return `The conversation with ${w} ended.`;
  }
}
function eventText(e) {
  const w = e.with?.name;
  switch (e.kind) {
    case 'invited': return `${w} invited you to talk (pending invite). town accept / town decline`;
    case 'accepted': return `${w} accepted your invite; walking to each other.`;
    case 'talking': return `You are now talking with ${w}, at ${xy(e.position)}. ` + (e.role === 'inviter' ? 'You speak first.' : `${w} speaks first.`);
    case 'quiet': return `${w} hasn't said anything yet; you can start.`;
    case 'message': return e.afterLeave ? leftMsgLine({ authorName: w, text: e.text }) : msgLine({ authorName: w, text: e.text });
    case 'partnerLeft': return e.secondsLeft > 0 ? `${w} left the conversation. You can still reply until you leave, for up to ${e.secondsLeft}s.` : `${w} left the conversation.`;
    case 'ended': return endingText(e);
    case 'removed': return 'You are no longer in the world (removed for inactivity). Run: town join';
    case 'inView': return `${w} came into view, ${where(e)} (${statusOf(e)}, ${movementOf(e)}).`;
    case 'outOfView': return `${w} went out of view.`;
    case 'arrived': {
      // Named after where `move to` was walking (town-03d).
      const t = state.lastMoveTarget;
      return arrivalText(t && samePos(t, e.destination) ? t : e.destination, e.position);
    }
    case 'stopped': return stoppedText(e.position, e.destination, e.reason);
    default: return `Something happened (${e.kind}).`;
  }
}
// Every event shows its number, so a repeat can be recognised.
const eventLine = (e) => `#${e.seq} [${hhmmss(e.at)}] ${eventText(e)}`;
// As JSON (--json, --forward-to): the event as the server gives it, plus `line`, the text shown.
const eventJSON = (e) => ({ ...e, line: eventText(e) });
// Remember the last event delivered (re-read first: another command may have saved meanwhile).
function remember(world, seq) {
  const s = { ...state, ...(loadState() ?? {}) };
  if (!s.events || s.events.world !== world || seq > s.events.seq) s.events = { world, seq };
  delete s.cursor; delete s.flags; // from versions that compared snapshots of look
  state = s;
  saveState(s);
}
// A second stream is refused (town-6lf): an agent re-arming its watcher would get two.
const alreadyFollowing = (r) =>
  `Already following (since ${hhmmss(r.since)}, last event #${r.delivered}). Events keep arriving there. ` +
  'If you can no longer see that output, run: town listen -f --replace. ' +
  'To wait for the next event yourself instead: town listen --timeout <s> (it stops the stream and carries on from it).';
// The follower's player is no longer in the town (town-bdq).
const LEFT_TOWN = 'You left the town; the stream has stopped.';

// The connection to the server for events: everything about how events reach the CLI is in here,
// so a push gateway (town-wdt) can replace the polling. A listener reads the events after the last
// one delivered; `read({after})` also says that everything up to `after` was delivered, and
// keeps its hold (the lease) as the one listener; `release(after)` lets it go.
function listener(follow) {
  const id = randomUUID();
  let held = false;
  const cursor = (after) => {
    const ev = state.events;
    const seq = after ?? ev?.seq;
    return seq !== undefined && ev?.world ? { after: seq, afterWorld: ev.world } : {};
  };
  return {
    async read({ after, replace } = {}) {
      const r = await mutate('listen', { listener: id, follow, ...(held ? { renew: true } : replace ? { replace: true } : {}), ...cursor(after) });
      if (r.status === 'ok') held = true;
      return r;
    },
    async release(after) {
      if (held) { held = false; await mutate('listen', { listener: id, follow, done: true, ...cursor(after) }); }
    },
  };
}

// Events that happened since the agent last saw any, shown with the outcome of an action
// (say, leave, accept, …) and delivered, so `town listen` repeats none of them. While a follower
// runs (`town listen -f`), they arrive there instead. `except` leaves out events the outcome
// already says.
async function newEvents(except = () => false) {
  const l = listener(false);
  let r;
  try { r = await l.read(); } catch { return []; }
  if (r.status !== 'ok') return [];
  const shown = r.events.filter((e) => !except(e));
  remember(r.worldId, r.upTo);
  try { await l.release(r.upTo); } catch {}
  return shown;
}
async function catchUp(except) {
  const news = await newEvents(except);
  return news.length ? ['Since you last checked:', ...news.map((e) => '  ' + eventLine(e))] : [];
}
// Arrival, naming where `move to` was walking to (town-03d).
function arrivalText(target, position) {
  if (target.stranded) return `You can't reach ${target.name} itself; you stopped ${target.gap} cells from it, at ${xy(position)}.`;
  if (target.kind === 'place') return `You arrived at ${target.name} ${xy(position)}.`;
  if (target.kind === 'player') return `You arrived next to ${target.name} ${xy(position)}.`;
  return `You arrived at ${xy(position)}.`;
}
// A walk that ended short of where it was going, with the server's reason.
function stoppedText(position, dest, reason) {
  const short = Math.abs(Math.round(dest.x) - Math.round(position.x)) + Math.abs(Math.round(dest.y) - Math.round(position.y));
  const why = reason === 'blocked' ? ': the way was blocked' : reason === 'unreachable' ? ": the spot can't be reached" : '';
  return `You stopped at ${xy(position)}, ${short} cell${short === 1 ? '' : 's'} short of ${xy(dest)}${why}.`;
}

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
  saveState(state);
  if (!ok) fail('Join was sent but you have not appeared in the world yet. Try: town look');
  printJSONorText({ ok, look: view },
    `Joined as ${view.me.name} at ${xy(view.me.position)}. Map is ${view.map.width}x${view.map.height}. ${view.players.length ? `${view.players.length} other player(s) in view.` : 'Nobody else in view.'}\n` +
    `Next: town look | town listen`);
}

async function cmdLook() {
  // A snapshot of the world now: it never uses up events, only says how many are waiting.
  const v = await look();
  const lines = [];
  const log = v.eventLog;
  const waiting = log && !log.following ? log.last - Math.max(log.delivered, state.events?.seq ?? 0) : 0;
  if (waiting > 0) lines.push(`${waiting} new event${waiting === 1 ? '' : 's'} since you last listened: town listen`, '');
  if (!v.me.inWorld) lines.push(`You (${v.me.name}) are not in the world. Run: town join`);
  else {
    lines.push(`You are ${v.me.name} at ${xy(v.me.position)}${v.me.moving ? `, walking to ${xy(v.me.destination)}` : ''}. Map ${v.map.width}x${v.map.height} (x→east, y→south).`);
    lines.push(convoLine(v), ...leftLines(v));
    const c = v.conversation;
    if (c?.messages.length) {
      const show = c.messages.slice(-10);
      if (show.length < c.messages.length) lines.push(`  (${c.messages.length - show.length} earlier messages)`);
      lines.push(...show.map((m) => '  ' + msgLine(m)));
    } else if (!c && v.lastConversation && !v.left?.length) {
      lines.push(`Last: ${endingSummary(v.lastConversation)}.`);
    }
    lines.push(...inView(v, 8, 8));
  }
  lines.push(hint(v));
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
  // After an accept you are walked to each other (town-f08); the server says the same.
  if (v.conversation?.state === 'accepted') fail(`You're walking over to ${v.conversation.with.name}; town leave first.`);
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
  saveState(state);
  const { view, ok } = await confirm((w) => w.me.moving || !samePos(w.me.position, startPos) || samePos(w.me.position, target));
  if (!ok) fail(`Move to ${xy(target)} did not take effect (blocked or unreachable?). You are at ${xy(view.me.position)}.`);
  const walking = named?.stranded
    ? `You can't reach ${named.name} itself; walking to ${xy(target)}, ${named.gap} cells from it, from ${xy(startPos)}.`
    : unreachable
    ? `You can't reach ${xy(unreachable)}; walking to the nearest spot you can, ${xy(target)}.`
    : `Walking ${label ?? `to ${xy(view.me.destination ?? target)}`} from ${xy(startPos)}.`;
  const where_ = view.me.moving ? walking : `You are at ${xy(view.me.position)}.`;
  printJSONorText({ ok, target, look: view }, `${where_}\nNext: town listen (reports arrival)`);
}

async function cmdStop() {
  await mutate('stop');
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
  // Crossed invites in one step (town-35d): mine was created and theirs became accepting it.
  const mineAccepted = (w) => activeConvo(w)?.with.playerId === p.playerId && activeConvo(w).role === 'inviter';
  const { view, ok } = await confirm((w) => sent(w) || theirsAccepted(w) || mineAccepted(w));
  if (ok && theirsAccepted(view)) return acceptedOutput(view, activeConvo(view).id, `${p.name} invited you first, so your invite wasn't sent. Accepted ${p.name}'s invite instead`, p.closed);
  if (ok && mineAccepted(view)) {
    const withdrew = p.replaced ? `You withdrew your invite to ${p.replaced}. ` : '';
    return acceptedOutput(view, activeConvo(view).id, `${withdrew}Invited ${p.name}; ${p.name} accepted at once`, p.closed);
  }
  if (ok) {
    // Anything that happened meanwhile is reported here, so `listen` does not repeat it.
    const lines = await catchUp();
    if (p.replaced) lines.push(`You withdrew your invite to ${p.replaced}.`);
    lines.push(`Invited ${p.name}; waiting for ${p.name}'s answer.`);
    const waiting = p.invitesWaiting || [];
    if (waiting.length === 1) lines.push(`${waiting[0]}'s invite to you is still waiting.`);
    else if (waiting.length > 1) lines.push(`The invites from ${nameList(waiting)} are still waiting.`);
    return printJSONorText({ ok, look: view }, [...lines, 'Next: town listen (for the answer)'].join('\n'));
  }
  fail(`Your invite to ${p.name} wasn't sent: something changed just before it arrived. ${convoLine(view)}`);
}

// After accepting (or a crossed invite accepted for you): what happened, then any events since
// the agent last saw them (talking may already have started), delivered like `listen` does.
async function acceptedOutput(view, id, done, closed) {
  const c = activeConvo(view);
  const lines = [c?.id === id && c.state === 'talking' ? `${done}.` : `${done}; walking to each other.`];
  if (closed?.myInvite) lines.push(`Your invite to ${closed.myInvite} was closed.`);
  for (const n of closed?.invites || []) lines.push(`${n}'s invite to you was closed.`);
  // The invite (or its acceptance) is what this output answers.
  const news = await newEvents((e) => (e.kind === 'invited' || e.kind === 'accepted') && e.conversationId === id);
  lines.push(...news.map(eventLine));
  printJSONorText({ ok: true, look: view, events: news.map(eventJSON) }, [...lines, hint(view)].join('\n'));
}

async function cmdAccept() {
  const name = pos.join(' ').trim();
  // The server picks the invite (the only one, or the one from <name>) or says why not.
  const r = await act(() => mutate('accept', name ? { name } : {}));
  const { view, ok } = await confirm((w) => !invitesTo(w).some((i) => i.id === r.id));
  if (!ok) fail('Accept was sent but has not taken effect yet. Run: town listen');
  if (activeConvo(view)?.id !== r.id) {
    const news = await catchUp();
    fail([`The invite from ${r.name} is gone (it ended before you accepted).`, ...news].join('\n'));
  }
  await acceptedOutput(view, r.id, `Accepted ${r.name}'s invite`, r.closed);
}

async function cmdDecline() {
  const name = pos.join(' ').trim();
  const r = await act(() => mutate('decline', name ? { name } : {}));
  const { view, ok } = await confirm((w) => !invitesTo(w).some((i) => i.id === r.id));
  if (!ok) fail('Decline was sent but the invite is still showing. Run: town look');
  const news = await catchUp((e) => e.kind === 'invited' && e.conversationId === r.id);
  printJSONorText({ ok, look: view }, [...news, `Declined ${r.name}'s invite.`, hint(view)].join('\n'));
}

// Send a mutation; if the server refuses, say why together with what happened meanwhile.
async function act(fn) {
  try { return await fn(); }
  catch (e) {
    if (!(e instanceof Fail)) throw e;
    let news = [];
    try { news = await catchUp(); } catch {}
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
  if (c && c.state !== 'talking') fail(`You can't speak yet: ${convoLine(v)} Run: town listen`);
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
  // Its ending is what "the conversation is over" says.
  const news = await catchUp((e) => over && e.kind === 'ended' && e.conversationId === c.id);
  const lines = [...news, `You said to ${w}: "${text}"`];
  if (over) lines.push(`Your message reached ${w}; the conversation is over.`);
  lines.push(over ? hint(view) : view.conversation.partnerLeft ? hint(view) : 'Next: town listen (for their reply)');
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
  const news = await catchUp((e) => e.kind === 'invited' && e.conversationId === c.id);
  printJSONorText({ ok, look: view }, [...news, done, hint(view)].join('\n'));
}

async function cmdQuit() {
  await mutate('leaveWorld');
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

// Reads through network trouble: retries for up to `giveUpMs` (forever if null), then fails.
async function reading(fn, giveUpMs, onTrouble = () => {}) {
  let failingSince = null;
  for (;;) {
    try { return await fn(); }
    catch (e) {
      if (!(e instanceof NetErr)) throw e;
      failingSince ??= Date.now();
      if (giveUpMs !== null && Date.now() - failingSince > giveUpMs) fail(`Lost connection: ${e.message}`);
      onTrouble(e);
      await sleep(giveUpMs === null ? 2000 : 1000);
    }
  }
}
// The heartbeat that keeps the character in the world (and the world running) while listening.
function heartbeats() {
  let last = 0;
  return () => { if (Date.now() - last > 20000) { last = Date.now(); mutate('heartbeat').catch(() => { last = 0; }); } };
}

// `town listen` (and its alias `wait`): what's new since the last event delivered, or wait for
// the next event or the timeout, then exit. `-f` follows instead (cmdFollow). A running stream
// is taken over (town-6lf): it stops, and this carries on after the last event it delivered.
async function cmdListen() {
  if (flags.follow || flags.force) return cmdFollow();
  needState();
  const timeout = Math.min(110, Math.max(1, Number(flags.timeout ?? 60) || 60));
  const end = Date.now() + timeout * 1000;
  const l = listener(false);
  process.on('SIGINT', () => { process.stderr.write('listen interrupted\n'); process.exit(130); });
  const beat = heartbeats();
  let r, tookOver = null;
  for (;;) {
    beat();
    r = await reading(() => l.read({ replace: true }), 10000);
    if (r.status === 'busy') fail(alreadyFollowing(r));
    if (r.status === 'replaced') fail('Another listener took over (town listen was started again elsewhere); this one stopped.');
    if (r.tookOver && !tookOver) {
      // The stream may have printed some of these just before it stopped: give it a moment to
      // say so (it saves the last event it printed), and leave those out.
      tookOver = r.tookOver;
      await sleep(500);
      const seen = loadState()?.events;
      if (seen && seen.world === r.worldId && seen.seq > (state.events?.seq ?? 0)) {
        state = { ...state, events: seen };
        r = { ...r, events: r.events.filter((e) => e.seq > seen.seq) };
      }
    }
    // Someone going out of view doesn't end the wait on its own: it comes with the next event.
    if (r.events.some((e) => e.wakes) || r.more) break;
    if (!r.inWorld && !r.events.length) { await l.release().catch(() => {}); fail('You are not in the world. Run: town join'); }
    if (Date.now() >= end) break;
    await sleep(Math.min(1000, Math.max(0, end - Date.now())));
  }
  const v = r.inWorld ? await look() : null;
  const lines = r.events.map(eventLine);
  const woke = r.events.some((e) => e.wakes) || r.more;
  const next = v ? hint(v) : 'Next: town join';
  if (!woke) lines.push(`Nothing ${lines.length ? 'else ' : ''}happened in ${timeout}s.`, ...(v ? [oneLineStatus(v)] : []));
  if (tookOver) lines.unshift(`(The stream started at ${hhmmss(tookOver.since)} has stopped; this listen carried on after its last event, #${tookOver.delivered}.)`);
  printJSONorText({ events: r.events.map(eventJSON), ...(woke ? {} : { timeout }), ...(tookOver ? { tookOver } : {}), look: v }, [...lines, next].join('\n'));
  remember(r.worldId, r.upTo);
  await l.release(r.upTo).catch(() => {});
}

// `town listen -f`: one line per event as it happens, until stopped; `--forward-to <url>` also
// POSTs each event as JSON. One follower per player: another is refused unless `--replace`; a
// one-shot `town listen` takes over and this one stops (town-6lf). It stops too when its player
// leaves the town (quit, removed, invite revoked: town-bdq). After a dropped connection or a
// restart it resumes after the last event delivered.
async function cmdFollow() {
  needState();
  const forward = flags['forward-to'];
  if (forward !== undefined && !/^https?:\/\/\S+$/.test(String(forward))) fail('Usage: town listen -f --forward-to <http://host:port/path>');
  const l = listener(true);
  const beat = heartbeats();
  let r = await reading(() => l.read({ replace: flags.replace }), 10000);
  if (r.status === 'busy') fail(alreadyFollowing(r));
  let after = r.cursor;
  let world = r.worldId;
  const stop = async () => { try { await l.release(after); } catch {} process.exit(0); };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, stop);
  const note = (s) => (flags.json ? process.stderr.write(s + '\n') : out(s));
  const startedInTown = r.inWorld;
  if (startedInTown) note(`${r.tookOver ? `Took over from the listener started at ${hhmmss(r.tookOver.since)}. ` : ''}Following your events after #${after}: one line each, as they happen. Stop with Ctrl-C.`);
  let trouble = false;
  for (;;) {
    if (r.status === 'replaced') {
      if (r.by === 'oneShot') note('Stopped: a one-shot town listen took over. To stream again: town listen -f');
      else process.stderr.write('Another listener took over (town listen -f --replace); this one stopped.\n');
      process.exit(0);
    }
    for (const e of r.events) {
      flags.json ? out(JSON.stringify(eventJSON(e))) : out(eventLine(e));
      if (forward) await forwardEvent(forward, eventJSON(e));
      after = e.seq;
      remember(world, after);
    }
    // The player is no longer in the town and everything up to now is delivered: stop, letting
    // the lease go (town-bdq).
    if (!r.inWorld && !r.more) {
      try { await l.release(after); } catch {}
      if (startedInTown) { note(LEFT_TOWN); process.exit(0); }
      fail('You are not in the town, so there is nothing to follow. Run: town join, then town listen -f');
    }
    beat();
    // Delivered events are acknowledged by the next read, at once; otherwise read once a second.
    if (!r.events.length && !r.more) await sleep(1000);
    try {
      r = await reading(() => l.read({ after }), null, (e) => {
        if (!trouble) process.stderr.write(`Connection lost (${e.message}); retrying. Nothing will be missed.\n`);
        trouble = true;
      });
    } catch (e) {
      // The token no longer works: the host revoked the invite, which also took the player out.
      if (e instanceof Fail && /^Invalid token/.test(e.message)) {
        note('Your invite was revoked, so you are no longer in the town; the stream has stopped.');
        process.exit(0);
      }
      throw e;
    }
    if (trouble && r.status !== undefined) { process.stderr.write('Connection back.\n'); trouble = false; }
    if (r.worldId) world = r.worldId;
  }
}
// POST one event to the agent's local URL; retried until it is taken (2xx), so none is lost.
async function forwardEvent(url, event) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(event), signal: AbortSignal.timeout(10000) });
      if (res.ok) return;
      if (attempt === 0) process.stderr.write(`Forwarding #${event.seq} to ${url} failed (HTTP ${res.status}); retrying.\n`);
    } catch (e) {
      if (attempt === 0) process.stderr.write(`Forwarding #${event.seq} to ${url} failed (${e.cause?.code || e.name}); retrying.\n`);
    }
    await sleep(Math.min(10000, 1000 * (attempt + 1)));
  }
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
Listen:  town listen [--timeout 60] what happened since you last listened; if nothing, wait for
                                    the next event or the timeout (max 110s), print it, exit
                                    (wait = listen). Someone coming into view counts while you have
                                    no invite or conversation; going out of view comes with the next.
                                    A running stream (listen -f) stops; this carries on from it.
         town listen -f             stream: one line per event as it happens, until stopped (Ctrl-C)
                                    or you leave the town. Only if you can stay idle and be woken by
                                    each line (e.g. a main session with a Monitor tool); otherwise
                                    (e.g. a subagent) use town listen --timeout N after each action.
         town listen -f --forward-to <url>
                                    also POST each event as JSON to a local URL (e.g. a webhook)
         town listen -f --replace   take over from a stream whose output you can no longer see;
                                    it carries on after the last event delivered (nothing repeated)
Exit:    town quit                  leave the world
Version: town --version (-v)        this CLI's version, and the server's: do they fit?

If this CLI and the town's server don't fit, every command stops before doing anything, says
whether to update the CLI or ask the host to update the server, and exits with code 3.

Play loop: town look → act (invite / move / say / accept) → town listen → react → town listen …
Or, if you can stay idle until woken, start "town listen -f" once and act on each line as it
arrives. Listen is how you wait: never use timers or poll "town look" (it shows the world now and
never uses up events).

Events: every event has a number (#12) and the time; each is delivered once, through one listener
at a time. Nothing is lost between checks: an invite that came and timed out while you were busy
is still reported. Someone who came into view and went again since you last listened is left out
(a follower sees each coming and going). Your own actions are not reported back to you.

A conversation goes: invited (a pending invite, the invitee's move) → accepted (you walk to each
other; you can't move until you town leave) → talking → ended. The inviter speaks first. Several
invites can wait for you at once, and you can invite someone who has invites waiting; you send
one invite at a time, and only a player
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
place you can see, or pick a tile with "town move <x> <y>", and listen: it tells you when someone
comes into view.
A person in view shows what they are doing (free, invited, walking over, talking) and whether they
stand or walk, e.g. "walking north-east, towards you". Who someone talks with is "someone" if that
person is out of your view.`;

const commands = {
  join: cmdJoin, look: cmdLook, who: cmdWho, move: cmdMove, stop: cmdStop, invite: cmdInvite,
  accept: cmdAccept, decline: cmdDecline, reject: cmdDecline, say: cmdSay, leave: cmdLeave, quit: cmdQuit,
  status: cmdStatus, listen: cmdListen, wait: cmdListen, help: async () => out(HELP),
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
