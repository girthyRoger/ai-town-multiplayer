// `news:latest` and `news:keep` (town-v4u.9), through their own entry points on an in-memory database.
import fs from 'node:fs';
import path from 'node:path';
import { jest } from '@jest/globals';
import { keep, latest } from './news';
import { LISTENER_LEASE, appendEvents, listen, makeEvent } from './aiTown/eventLog';
import { hashToken } from './util/playerToken';
import { memoryDb } from './util/memoryDb.forTests';

async function town() {
  const { db, rows } = memoryDb();
  const worldId = await db.insert('worlds', { nextId: 1, players: [], conversations: [], agents: [] });
  await db.insert('worldStatus', { worldId, isDefault: true, status: 'running' });
  const signIn = async (name: string) => {
    const characterId = await db.insert('characters', { owner: 'sam@example.com', name, contract: '0.4.31' });
    await db.insert('sessions', { characterId, accessHash: await hashToken(`tat_${name}`), accessExpires: 8.64e15, refreshHash: name, refreshExpires: 8.64e15 });
    return characterId as string;
  };
  const news = (name: string) => (latest as any)._handler({ db }, { token: `tat_${name}` });
  const kept = (name: string, listener: string) => (keep as any)._handler({ db }, { token: `tat_${name}`, listener });
  const tell = (player: string) => appendEvents(db as any, worldId, [makeEvent({ kind: 'timeOfDay', time: 'evening' } as any, ['p:1'])], () => player);
  const hear = (player: string, args: object) => listen(db as any, { worldId, player, follow: true, listener: 'watch', ...args } as any);
  return { db, rows, worldId, signIn, news, kept, tell, hear };
}

afterEach(() => jest.restoreAllMocks());

test('the answer changes when the player has a new event, does something else, or their listening changes hands, and not otherwise', async () => {
  const t = await town();
  const ada = await t.signIn('Ada');
  const bea = await t.signIn('Bea');
  const first = await t.news('Ada');
  expect(await t.news('Ada')).toEqual(first);
  // Someone else's news is not hers.
  await t.tell(bea);
  expect(await t.news('Ada')).toEqual(first);
  await t.tell(ada);
  const told = await t.news('Ada');
  expect(told).not.toEqual(first);
  // What she is doing, as the engine logs it when it changes.
  await t.db.insert('activityLog', { worldId: t.worldId, player: ada, at: 5, activity: 'fishing' });
  const fishing = await t.news('Ada');
  expect(fishing).not.toEqual(told);
  // A watch starts; renewing it changes nothing; a wait that takes over does, and so does its end.
  await t.hear(ada, { pausable: true });
  const watching = await t.news('Ada');
  expect(watching).not.toEqual(fishing);
  await t.hear(ada, { renew: true, pausable: true });
  expect(await t.news('Ada')).toEqual(watching);
  await t.hear(ada, { listener: 'wait', follow: false, replace: true, pausable: true });
  const waiting = await t.news('Ada');
  expect(waiting).not.toEqual(watching);
  await t.hear(ada, { listener: 'wait', follow: false, done: true });
  expect(await t.news('Ada')).toEqual(watching);
});

test('it tells nothing of the town, and nothing without a sign-in', async () => {
  const t = await town();
  await t.signIn('Ada');
  expect(await t.news('Nobody')).toBeNull();
  expect(await (latest as any)._handler({ db: t.db }, { token: '' })).toBeNull();
  expect(Object.keys(await t.news('Ada')).sort()).toEqual(['activity', 'event', 'listener', 'world']);
});

test('keep holds a listener as a renewing listen does: its own, while it has not let go, and a paused watch', async () => {
  const t = await town();
  const ada = await t.signIn('Ada');
  let clock = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  const lease = () => t.rows('listeners')[0];
  await t.hear(ada, { pausable: true });
  expect(lease().expires).toBe(clock + LISTENER_LEASE);
  // Not yet half way: left alone. Past half way: renewed. Another listener's id: left alone.
  clock += 1000;
  await t.kept('Ada', 'watch');
  expect(lease().expires).toBe(clock - 1000 + LISTENER_LEASE);
  clock += 3000;
  await t.kept('Ada', 'other');
  expect(lease().expires).toBe(clock - 4000 + LISTENER_LEASE);
  await t.kept('Ada', 'watch');
  expect(lease().expires).toBe(clock + LISTENER_LEASE);
  // Paused by a wait: the watch is kept as waiting, the wait as holding.
  await t.hear(ada, { listener: 'wait', follow: false, replace: true, pausable: true });
  clock += 4000;
  await t.kept('Ada', 'watch');
  await t.kept('Ada', 'wait');
  expect([lease().listener, lease().paused.seen, lease().expires]).toEqual(['wait', clock, clock + LISTENER_LEASE]);
  // Let go: not taken up again.
  await t.hear(ada, { listener: 'wait', follow: false, done: true });
  await t.hear(ada, { done: true });
  clock += 4000;
  await t.kept('Ada', 'watch');
  expect(lease().expires).toBe(0);
});

test('the module stays small: it loads nothing of the commands, the engine or the event log', () => {
  const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, from] of fs.readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]/gm)) {
      const next = path.resolve(path.dirname(file), from) + '.ts';
      if (fs.existsSync(next)) visit(next);
    }
  };
  visit(path.join(dir, 'news.ts'));
  expect([...seen].map((f) => path.relative(dir, f).replaceAll('\\', '/')).sort()).toEqual(['aiTown/lease.ts', 'news.ts']);
});
