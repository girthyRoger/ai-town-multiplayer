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
function statusOf(p) {
  if (p.status === 'free') return 'free';
  const w = p.withName ? ` ${p.withName}` : '';
  return { invited: `invited by${w}`, walkingOver: `walking over to${w}`, participating: `talking with${w}` }[p.status] || p.status;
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
function convoLine(v) {
  const c = v.conversation;
  if (!c) return 'Not in a conversation.';
  const w = c.with.name;
  if (c.status === 'invited') return c.createdByMe ? `You invited ${w}; waiting for their answer.` : `${w} invited you to talk (accept / reject).`;
  if (c.status === 'walkingOver') return `Walking over to ${w} to talk.`;
  return `Talking with ${w}.${c.typingName && c.typingName !== v.me.name ? ` (${c.typingName} is typing…)` : ''}`;
}
function hint(v) {
  if (!v.me.inWorld) return 'Next: town join';
  const c = v.conversation;
  if (c?.status === 'invited' && !c.createdByMe) return 'Next: town accept | town reject';
  if (c?.status === 'participating') return 'Next: town say "<message>" | town leave | town wait';
  if (c) return 'Next: town wait | town leave';
  return 'Next: town invite <name in view> | town move to <name in view> | town move <x> <y> | town wait';
}
const oneLineStatus = (v) => !v.me.inWorld ? 'You are not in the world.'
  : `You are at ${xy(v.me.position)}${v.me.moving ? ` walking to ${xy(v.me.destination)}` : ''}. ${convoLine(v)}`;
const msgLine = (m) => `${m.authorName}: "${m.text}"`;

// ---------- cursor / event diff ----------
// The cursor is the last state reported to the agent (by `wait` or `look`).
function snapshot(v) {
  const c = v.conversation;
  return {
    inWorld: v.me.inWorld, myPlayerId: v.me.playerId ?? null,
    position: rnd(v.me.position) ?? null, moving: !!v.me.moving, destination: rnd(v.me.destination) ?? null,
    conversationId: c?.id ?? null, withName: c?.with.name ?? null, createdByMe: c?.createdByMe ?? null,
    myStatus: c?.status ?? null, otherStatus: c?.otherStatus ?? null,
    lastMessageTime: c ? Math.max(0, ...c.messages.map((m) => m.time)) : 0,
    lastConversationId: v.lastConversation?.id ?? null,
    inView: v.me.inWorld ? sighted(v) : {}, gone: {},
  };
}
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
  if (!cur) cur = { ...now, conversationId: null, myStatus: null, otherStatus: null, lastMessageTime: 0 };
  const ev = [];
  const add = (kind, text) => ev.push({ kind, text });
  const me = v.me.playerId ?? cur.myPlayerId;
  const c = v.conversation;
  const sf = state.flags || {};

  if (cur.inWorld && !now.inWorld) {
    if (!sf.quit) add('removed', 'You are no longer in the world (removed for inactivity?). Run: town join');
  } else if (!cur.inWorld && now.inWorld) add('joined', `You are in the world at ${xy(now.position)}.`);

  // conversation ended (or replaced)
  if (cur.conversationId && cur.conversationId !== now.conversationId) {
    let msgs = [];
    try { msgs = await call('query', 'conversationMessages', { conversationId: cur.conversationId }); } catch {}
    for (const m of msgs || []) if (m.time > cur.lastMessageTime && m.author !== me) add('endmsg', msgLine(m));
    const w = cur.withName;
    if (sf.leftConversation === cur.conversationId) { /* we ended it ourselves */ }
    else if (cur.myStatus === 'invited' || cur.otherStatus === 'invited')
      add('ended', cur.createdByMe ? `${w} declined / the invite ended.` : `The invite from ${w} ended (withdrawn or expired).`);
    else add('ended', `The conversation with ${w} ended.`);
    now.reportedEnded = cur.conversationId;
  } else now.reportedEnded = cur.reportedEnded ?? null;

  // a whole conversation began and ended between two checks: only lastConversation shows it
  const lc = v.lastConversation;
  if (lc && lc.id !== cur.lastConversationId && lc.id !== cur.conversationId && lc.id !== cur.reportedEnded && lc.id !== now.conversationId) {
    let msgs = [];
    try { msgs = await call('query', 'conversationMessages', { conversationId: lc.id }); } catch {}
    for (const m of msgs || []) if (m.author !== me) add('endmsg', msgLine(m));
    if (sf.leftConversation !== lc.id)
      add('ended', lc.numMessages ? `The conversation with ${lc.withName} ended.` : `Your invite/conversation with ${lc.withName} ended before it started (declined?).`);
  }

  if (c) {
    const same = cur.conversationId === c.id;
    const w = c.with.name;
    if (!same) {
      if (c.status === 'invited' && !c.createdByMe) add('invite', `${w} invited you to talk. (accept / reject)`);
      else if (c.status === 'walkingOver' && c.createdByMe) add('accepted', `${w} accepted your invite; walking to each other.`);
    } else if (cur.myStatus === 'invited' && c.status === 'walkingOver' && c.createdByMe) {
      add('accepted', `${w} accepted your invite; walking to each other.`);
    }
    if (c.status === 'participating' && (!same || cur.myStatus !== 'participating'))
      add('talking', `You are now talking with ${w}. ` + (c.createdByMe ? 'You speak first.' : 'Wait for them or say something.'));
    const since = same ? cur.lastMessageTime : 0;
    for (const m of c.messages) if (m.time > since && m.author !== me) add('msg', msgLine(m));
  }

  // movement (ignored while a conversation is involved: the server walks us)
  const posChanged = cur.position && now.position && !samePos(cur.position, now.position);
  if (now.inWorld && !now.moving && (cur.moving || posChanged) && !c && !cur.conversationId) {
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
  if (f.leftConversation && next.conversationId !== f.leftConversation) delete f.leftConversation;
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
  if (ok) state.cursor = { ...snapshot(view), conversationId: null, myStatus: null, otherStatus: null, lastMessageTime: 0 };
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
    lines.push(convoLine(v));
    const c = v.conversation;
    if (c?.messages.length) {
      const sameConvo = state.cursor?.conversationId === c.id;
      const unseen = c.messages.filter((m) => !sameConvo || m.time > state.cursor.lastMessageTime).length;
      const show = c.messages.slice(-Math.min(30, Math.max(6, unseen)));
      if (show.length < c.messages.length) lines.push(`  (${c.messages.length - show.length} earlier messages)`);
      lines.push(...show.map((m) => '  ' + msgLine(m)));
    } else if (!c && v.lastConversation) {
      lines.push(`Last conversation: with ${v.lastConversation.withName}, ${v.lastConversation.numMessages} messages.`);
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
  if (v.conversation?.status === 'participating') fail(`You can't move while talking with ${v.conversation.with.name}. Run: town leave`);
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
  if (v.conversation) fail(`You are already in a conversation with ${v.conversation.with.name}. Run: town leave first.`);
  const name = pos.join(' ').trim();
  if (!name) fail('Usage: town invite <name>  (a player you can see)');
  const p = await mutate('invite', { name });
  const { view, ok } = await confirm((w) => !!w.conversation);
  if (!ok) fail(`Invite to ${p.name} did not take effect (they may have just become busy).`);
  printJSONorText({ ok, look: view }, `Invited ${p.name}. ${convoLine(view)}\nNext: town wait (for their answer)`);
}

async function cmdAccept() {
  const v = await look();
  const c = v.conversation;
  if (!c || c.status !== 'invited' || c.createdByMe) fail('You have no pending invite to accept.');
  await mutate('accept');
  const { view, ok } = await confirm((w) => !w.conversation || w.conversation.status !== 'invited');
  if (!ok) fail('Accept was sent but has not taken effect yet. Run: town wait');
  if (!view.conversation) fail(`The invite from ${c.with.name} is gone (it ended before you accepted).`);
  printJSONorText({ ok, look: view }, `Accepted ${c.with.name}'s invite. ${convoLine(view)}\nNext: town wait`);
}

async function cmdReject() {
  const v = await look();
  const c = v.conversation;
  if (!c || c.status !== 'invited' || c.createdByMe) fail('You have no pending invite to reject.');
  await mutate('reject');
  setFlag('leftConversation', c.id);
  const { view, ok } = await confirm((w) => w.conversation?.id !== c.id);
  printJSONorText({ ok, look: view }, ok ? `Declined ${c.with.name}'s invite.\n${hint(view)}` : 'Reject was sent but the invite is still showing. Run: town look');
}

async function cmdSay() {
  const text = pos.join(' ').trim();
  if (!text) fail('Usage: town say <text>');
  const v = await look();
  const c = v.conversation;
  if (!c) fail('You are not in a conversation. Invite someone first: town invite <name>');
  if (c.status !== 'participating') fail(`You can't speak yet: ${convoLine(v)} Run: town wait`);
  const before = Math.max(0, ...c.messages.map((m) => m.time));
  await mutate('say', { text });
  const mine = (w) => w.conversation?.messages.find((m) => m.author === v.me.playerId && m.time > before && m.text === text);
  const { view, ok } = await confirm((w) => !!mine(w) || w.conversation?.id !== c.id);
  if (!ok) fail('Message was sent but has not appeared yet. Run: town look');
  if (!mine(view)) fail(`Your message may not have been delivered: the conversation with ${c.with.name} ended.`);
  printJSONorText({ ok, look: view }, `You said to ${c.with.name}: "${text}"\nNext: town wait (for their reply)`);
}

async function cmdLeave() {
  const v = await look();
  const c = v.conversation;
  if (!c) fail('You are not in a conversation.');
  await mutate('leaveConversation');
  setFlag('leftConversation', c.id);
  const { view, ok } = await confirm((w) => w.conversation?.id !== c.id);
  printJSONorText({ ok, look: view }, ok ? `You left the conversation with ${c.with.name}.\n${hint(view)}` : 'Leave was sent but the conversation is still showing. Run: town look');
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
         town accept | town reject  answer an invite
         town say <text...>         speak (only once you are talking)
         town leave                 end the conversation
Wait:    town wait [--timeout 60]   block until something happens to you (max 110s), print it;
                                    also when someone comes into view while you are not in a conversation
Exit:   town quit                  leave the world

Play loop: town look → act (invite / move / say / accept) → town wait → react → town wait …
Always use "town wait" to find out what happened; do not poll "town look".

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
  accept: cmdAccept, reject: cmdReject, say: cmdSay, leave: cmdLeave, quit: cmdQuit,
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
