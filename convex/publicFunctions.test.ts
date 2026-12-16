// Every public Convex function and HTTP route is reachable from the internet (through the public
// hostname's allowlisted /api/query, /api/mutation and sync paths; see deploy/README.md). This
// test loads every module under convex/ and fails if a public query, mutation, action or HTTP
// route is not on the approved list below, so exposing a new one is always a visible decision.
import fs from 'node:fs';
import path from 'node:path';

const APPROVED: Record<string, string> = {
  // Player API for the town CLI, token-authenticated (convex/town.ts).
  'town:version': 'server version and served contracts for `town --version`; no token, no data',
  'town:join': 'player command: enter the world with an invite token',
  'town:look': 'player command: what the player can see',
  'town:character': "player command: the player's own character (name, start, description, time in town, hunger)",
  'town:listen': 'player command: events since the last delivered one',
  'town:conversationMessages': "player command: messages of the player's own conversation",
  'town:move': 'player command: walk in a direction',
  'town:stop': 'player command: stop walking (or eating)',
  'town:eat': 'player command: eat at the berry bush within reach (town-3xm.2)',
  'town:moveTo': 'player command: walk to a person or place in view',
  'town:invite': 'player command: invite someone in view to talk',
  'town:accept': 'player command: accept an invite',
  'town:decline': 'player command: decline an invite',
  'town:reject': 'player command: old name of decline, kept for older CLIs',
  'town:leaveConversation': 'player command: leave the conversation',
  'town:say': 'player command: say something in the conversation',
  'town:leaveWorld': 'player command: quit the world',
  'town:heartbeat': 'player command: keep the player from being removed as idle',
  'town:remember': "player command: keep a memory in the character's own words",
  'town:recall': "player command: recall the character's own memories",
  // Spectator page (src/), over the WebSocket.
  'world:worldState': 'spectator page: the world to draw',
  'world:gameDescriptions': 'spectator page: map and character descriptions',
  'world:defaultWorldStatus': 'spectator page: which world to show',
  'world:previousConversation': 'spectator page: a player detail panel',
  'world:heartbeatWorld': 'spectator page: keeps the world running while watched',
  'messages:listMessages': 'spectator page: conversation messages',
  'music:getBackgroundMusic': 'spectator page: background music URL',
  // HTTP routes (convex/http.ts).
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
