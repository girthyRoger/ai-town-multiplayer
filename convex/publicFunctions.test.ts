// Every public Convex function and HTTP route is reachable from the internet (through the public
// hostname's allowlisted /api/query, /api/mutation and sync paths; see deploy/README.md). This
// test loads every module under convex/ and fails if a public query, mutation, action or HTTP
// route is not on the approved list below, so exposing a new one is always a visible decision.
import fs from 'node:fs';
import path from 'node:path';

const APPROVED: Record<string, string> = {
  // Player API for the town CLI, token-authenticated (convex/town.ts).
  'town:version': 'server version and served contracts for `town --version`; no token, no data',
  'town:join': 'player command: enter the world as the signed-in character',
  'town:look': 'player command: what the player can see',
  'town:commitPlan': 'player command: keep a commitment with steps, or for a step of a plan on the board; add steps to one of my own (town-w80.8)',
  'town:closeStep': 'player command: close a step of my own commitment (town-w80.8)',
  'town:pinPlan': 'player command: put a plan of my own on the board next to me, or take it down (town-w80.8)',
  'town:plan': 'player command: one of my own commitments, with all of its steps (town-w80.8)',
  'town:build': 'player command: ask where something would stand, hold the ground for it, work on it',
  'town:takeDown': 'player command: take down a building site, or what stands',
  'town:repair': 'player command: repair what stands',
  'town:character': "player command: the player's own character (name, start, description, time in town, hunger)",
  'town:listen': 'player command: events since the last delivered one',
  'news:latest': "town CLI, token-authenticated: a marker that changes when the player has news, to subscribe to; tells nothing else (town-v4u.7)",
  'news:taken': 'town CLI, token-authenticated: whether the engine has taken in every command sent so far, as two numbers of inputs; tells nothing of the town (town-v4u.13)',
  'news:keep': "town CLI, token-authenticated: keeps the player's own listener's hold while its CLI is subscribed (town-v4u.7)",
  'town:log': "player command: the player's own events already told to them, to read again; changes nothing (town-ol3.7)",
  'town:conversationMessages': "player command: messages of the player's own conversation",
  'town:move': 'player command: walk in a direction',
  'town:stop': 'player command: stop walking (or eating)',
  'town:eat': 'player command: eat at the berry bush within reach (town-3xm.2), or a bread (town-ryd.6)',
  'town:wait': 'player command: wait until something happens, or for a while (town-a4x.4)',
  'town:sleep': 'player command: go to sleep where I stand, in the bed next to me if it is free (town-4rn.3)',
  'town:sit': 'player command: sit down at the draughts table next to me, on a free chair (town-7lw.1)',
  'town:draughts': 'player command: ask someone to play draughts, or agree; move, draw, pause, resign (town-7lw.2)',
  'town:door': 'player command: go through the door next to me, into a room or back out (town-4rn.4)',
  'town:stairs': 'player command: take the stairs next to me to the other floor of the building (town-1cf.1)',
  'town:grab': 'player command: take from the stack within reach into my arms (town-ryd.1)',
  'town:pick': 'player command: pick berries off the bush within reach into my arms (town-eno.9)',
  'town:drop': 'player command: put what I carry on the ground where I stand (town-ryd.1)',
  'town:put': 'player command: put what I carry into the barrel or oven within reach (town-ryd.4)',
  'town:store': 'player command: what is in my own store within reach, and how much it holds; changes nothing (town-3fb.4)',
  'town:deposit': 'player command: put what I carry into my own store within reach (town-3fb.4)',
  'town:withdraw': 'player command: take from my own store within reach into my arms (town-3fb.4)',
  'town:sell': 'player command: sell what I carry to what buys within reach (town-3fb.3)',
  'town:read': 'player command: read the board within reach (town-3fb.6), or a book they have bought at the bookshelf (town-0jt.2)',
  'town:notice': 'player command: put a notice of their own up on the board within reach, or take it down (town-8lk.40)',
  'town:pay': 'player command: pay a debt of their own (town-g8u.2)',
  'town:collect': 'player command: take what the town keeps for them, at the board (town-g8u.3)',
  'town:trade': 'player command: offer someone within reach a trade, or answer one (town-3fb.5)',
  'town:hire': 'player command: offer someone within reach a job, or take that back (town-g8u.22)',
  'town:job': 'player command: take or decline a job, say how mine stand, or read them (town-g8u.22)',
  'town:change': 'player command: ask to change a job or a debt of mine, or let one go (town-g8u.24)',
  'town:answerChange': 'player command: answer such a change, or take mine back (town-g8u.24)',
  'town:mill': 'player command: mill the wheat I carry at the windmill within reach (town-ryd.5)',
  'town:rent': 'player command: pay the day\'s fee of the windmill or the oven within reach (town-0jt.3)',
  'town:stock': 'player command: goods I carry put up for sale at a counter, or mine there taken off sale (town-beo.21)',
  'town:want': 'player command: goods I ask for at a counter, or what I asked for called off (town-beo.21)',
  'world:countersNow': 'spectator page: what is for sale and wanted at counters (town-beo.21)',
  'town:allow': 'player command: let someone in view work my fields (town-g8u.20)',
  'town:disallow': 'player command: take that back (town-g8u.20)',
  'town:price': 'player command: what I ask others for a day of a thing of mine within reach (town-r1r.4)',
  'town:saw': 'player command: logs I carry into planks, at a saw bench within reach (town-r1r.2)',
  'town:buy': 'player command: buy a book at the bookshelf within reach (town-0jt.2)',
  'town:lift': 'player command: pick up someone within reach who has collapsed',
  'town:layDown': 'player command: put down whom they carry',
  'town:feed': 'player command: feed someone within reach who has collapsed',
  'town:pour': 'player command: pour the tea they carry in a conversation (town-3fb.20)',
  'town:give': 'player command: give the wrapped gift they carry to someone within reach (town-3fb.20)',
  'town:fish': 'player command: fish at the fishing spot they stand on (town-8lk.1)',
  'town:cook': 'player command: cook the raw fish they carry at a lit fire pit (town-8lk.4)',
  'town:chop': 'player command: cut down the tree they are next to (town-8lk.2)',
  'town:equip': 'player command: hang the tool in my arms on my belt (town-p59.6)',
  'town:unequip': 'player command: take a tool off my belt into my arms (town-p59.6)',
  'town:make': 'player command: make a tool at the workbench within reach (town-p59.8), or one of metal, nails or a blade at an anvil (town-beo.7), or furniture (town-eno.24)',
  'town:place': 'player command: set the piece of furniture I carry in its place in my house (town-eno.24)',
  'town:smelt': 'player command: smelt the ore in the furnace within reach (town-beo.7)',
  'town:mine': 'player command: mine the rock they are next to (town-beo.6)',
  'town:gut': 'player command: gut the raw fish they carry (town-beo.8)',
  'town:bake': 'player command: bake bread at the oven within reach (town-ryd.6)',
  'town:till': 'player command: till plain grass, one cell or several, into soil of mine (town-ryd.2, town-8lk.10)',
  'town:plant': 'player command: sow a crop in the bare soil within reach (town-ryd.3)',
  'town:water': 'player command: water the field within reach, anybody\'s, with the water I carry (town-8lk.11)',
  'town:harvest': 'player command: reap the ripe crop within reach into my arms (town-ryd.3)',
  'town:moveTo': 'player command: walk to a person or place in view',
  'town:invite': 'player command: invite someone in view to talk',
  'town:accept': 'player command: accept an invite',
  'town:joinIn': "player command: join in on the conversation someone in view is in (town-a4x.8)",
  'town:welcome': 'player command: welcome someone joining your conversation (town-a4x.8)',
  'town:decline': 'player command: decline an invite',
  'town:reject': 'player command: old name of decline, kept for older CLIs',
  'town:leaveConversation': 'player command: leave the conversation',
  'town:say': 'player command: say something in the conversation',
  'town:leaveWorld': 'player command: quit the world',
  'town:heartbeat': 'player command: keep the player from being removed as idle',
  'town:remember': "player command: keep a memory in the character's own words",
  'town:recall': "player command: recall the character's own memories",
  'town:dream': "player command: asleep, the character's own fading memories, numbered (town-w80.3)",
  'town:fold': "player command: asleep, fold some of the character's fading memories into one new memory (town-w80.3)",
  'town:commit': "player command: keep an open commitment, in the character's own words (town-w80.2)",
  'town:close': "player command: close one of the character's open commitments, in its own words (town-w80.2)",
  // Spectator page (src/), over the WebSocket.
  'world:worldState': 'spectator page: the world to draw',
  'world:market': 'spectator page: the board, what is owed and what was sold today, for its panels (town-3fb.9)',
  'world:gameDescriptions': 'spectator page: map and character descriptions',
  'world:placedNow': 'spectator page: what players put down, without what is stored in it (town-beo)',
  'world:soilNow': 'spectator page: the soil (town-8lk.18)',
  'world:storedIn': 'spectator page: what is in a chest that a player built, for its panel (town-mzt.2)',
  'world:defaultWorldStatus': 'spectator page: which world to show',
  'world:previousConversation': 'spectator page: a player detail panel',
  'world:heartbeatWorld': 'spectator page: keeps the world running while watched',
  'messages:listMessages': 'spectator page: conversation messages',
  'messages:listTrades': 'spectator page: offers to trade and how they ended, on the character sheet (town-3fb.5)',
  'music:getBackgroundMusic': 'spectator page: background music URL',
  // HTTP routes (convex/http.ts).
  // Player sign-in (convex/auth.ts, bead town-3e9): the CLI's endpoints, reachable without Access
  // (the CLI has no sign-in yet); each takes a secret it was given and nothing else.
  'POST /auth/start': 'town login: start a pairing (device code for the CLI, user code for its human)',
  'POST /auth/poll': 'town login: wait for the human to approve; the device code is the only key',
  'POST /auth/refresh': 'renew a sign-in with its refresh token (rotated; reuse ends the session)',
  'POST /auth/logout': 'town logout: end the session the refresh token belongs to',
  // Pages behind Cloudflare Access; each verifies Access's signed token itself.
  'GET /login': 'sign-in page: enter the code from town login (approved emails only)',
  'POST /login': 'sign-in page: approve or deny a code, pick or create a character (form token)',
  'GET /host': 'host page (HOST_EMAILS only): approved emails, characters, host log',
  'POST /host': 'host page actions: approve or remove an email, sign out or delete a character (form token)',
  'POST /replicate_webhook':
    'music generation callback from Replicate; not routed on the public hostname (deploy/README.md)',
};

const convexDir = path.resolve('convex');

function moduleFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '_generated' ? [] : moduleFiles(full);
    // Convex deploys .ts/.js files whose names have no extra dot (so not *.test.ts or *.d.ts).
    return /^[^.]+\.(ts|js)$/.test(entry.name) ? [full] : [];
  });
}

async function publicSurface(): Promise<string[]> {
  const found: string[] = [];
  for (const file of moduleFiles(convexDir)) {
    const modulePath = path.relative(convexDir, file).replace(/\\/g, '/').replace(/\.(ts|js)$/, '');
    const exports = (await import(file)) as Record<string, any>;
    for (const [name, value] of Object.entries(exports)) {
      if (!value || (typeof value !== 'function' && typeof value !== 'object')) continue;
      const isFunction = value.isQuery || value.isMutation || value.isAction;
      if (isFunction && value.isPublic) {
        found.push(name === 'default' ? modulePath : `${modulePath}:${name}`);
      }
      if (modulePath === 'http' && name === 'default' && typeof value.getRoutes === 'function') {
        for (const [routePath, method] of value.getRoutes()) found.push(`${method} ${routePath}`);
      }
    }
  }
  return found.sort();
}

test('every public Convex function and HTTP route is on the approved list', async () => {
  const unapproved = (await publicSurface()).filter((f) => !(f in APPROVED));
  if (unapproved.length > 0) {
    throw new Error(
      `Not on the approved list: ${unapproved.join(', ')}.\n` +
        'Adding a public function exposes it on the internet. If that is intended, add it to ' +
        'APPROVED in convex/publicFunctions.test.ts, with a one-line reason, in the same PR; ' +
        'otherwise make it internal (internalQuery / internalMutation / internalAction).',
    );
  }
});

test('the approved list has no stale entries', async () => {
  const surface = new Set(await publicSurface());
  expect(Object.keys(APPROVED).filter((f) => !surface.has(f))).toEqual([]);
});
