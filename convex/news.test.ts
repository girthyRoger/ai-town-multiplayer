// `news:latest` and `news:keep` (town-v4u.9), through their own entry points on an in-memory database.
import fs from 'node:fs';
import path from 'node:path';
import { jest } from '@jest/globals';
import { keep, latest, taken } from './news';
import { LISTENER_LEASE, appendEvents, listen, makeEvent } from './aiTown/eventLog';
import { couldWake } from './aiTown/wake';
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
  const kept = (name: string, listener: string, more: object = {}) => (keep as any)._handler({ db }, { token: `tat_${name}`, listener, ...more });
  const tell = (player: string) => appendEvents(db as any, worldId, [makeEvent({ kind: 'timeOfDay', time: 'evening' } as any, ['p:1'])], () => player);
  const hear = (player: string, args: object) => listen(db as any, { worldId, player, follow: true, listener: 'watch', ...args } as any);
  // An event with a base score, for someone behind a shield.
  const happen = (player: string, kind: string, base: number, shield: number) =>
    appendEvents(db as any, worldId, [makeEvent({ kind } as any, ['p:1'])], () => player, async () => ({ base, intensity: 1, relevance: 1, proximity: 1 }), (data, _id, b) => couldWake(data, b, shield));
  return { db, rows, worldId, signIn, news, kept, tell, hear, happen };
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
  expect(Object.keys(await t.news('Ada')).sort()).toEqual(['activity', 'event', 'listener', 'wake', 'world']);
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

test('wake moves only for an event that could wake them as they are: one above their shield, an invite, or what always tells', async () => {
  const t = await town();
  const ada = await t.signIn('Ada');
  const wake = async () => (await t.news('Ada')).wake;
  // Behind the shield of someone talking: a passer-by is held, and no check is asked for.
  await t.happen(ada, 'inView', 0.3, 0.6);
  expect([await wake(), (await t.news('Ada')).event]).toEqual([0, 1]);
  await t.happen(ada, 'inView', 0.7, 0.6);
  expect(await wake()).toBe(2);
  await t.happen(ada, 'invited', 0.1, 0.6);
  expect(await wake()).toBe(3);
  // Asleep, nothing but what always tells.
  await t.happen(ada, 'inView', 0.9, Infinity);
  expect(await wake()).toBe(3);
  await t.happen(ada, 'wokeUp', 0, Infinity);
  expect(await wake()).toBe(5);
});

test('keep says what a listen with nothing to read said: what was shown, and letting go, as listen does them', async () => {
  let clock = 2_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  // The same things done to two towns, by listen in one and by keep in the other: the holds end the same.
  const both = async (does: (t: Awaited<ReturnType<typeof town>>, ada: string, by: 'listen' | 'keep') => Promise<void>) => {
    const out = [];
    for (const by of ['listen', 'keep'] as const) {
      clock = 2_000_000;
      const t = await town();
      const ada = await t.signIn('Ada');
      await does(t, ada, by);
      const { _id, _creationTime, worldId, ...lease } = t.rows('listeners')[0];
      out.push({ lease, timeouts: t.rows('wakeLog').filter((w) => w.kind === 'timeout').length });
    }
    expect(out[1]).toEqual(out[0]);
    return out[1];
  };
  // A watch says it has shown up to 4.
  expect(
    await both(async (t, ada, by) => {
      await t.hear(ada, { pausable: true });
      clock += 1000;
      if (by === 'listen') await t.hear(ada, { renew: true, pausable: true, after: 4 });
      else expect(await t.kept('Ada', 'watch', { after: 4, afterWorld: t.worldId })).toBe(true);
    }),
  ).toMatchObject({ lease: { delivered: 4, listener: 'watch' } });
  // A wait that gave up lets go, and the watch it paused has delivery back.
  expect(
    await both(async (t, ada, by) => {
      await t.hear(ada, { pausable: true });
      await t.hear(ada, { listener: 'wait', follow: false, replace: true, pausable: true, wake: { shield: 0.05 } });
      clock += 2000;
      if (by === 'listen') await t.hear(ada, { listener: 'wait', follow: false, done: true, timedOut: true, after: 0 });
      else expect(await t.kept('Ada', 'wait', { done: true, timedOut: true, after: 0, afterWorld: t.worldId })).toBe(true);
    }),
  ).toMatchObject({ lease: { listener: 'watch', follow: true }, timeouts: 1 });
  // A wait with no watch behind it.
  expect(
    await both(async (t, ada, by) => {
      await t.hear(ada, { listener: 'wait', follow: false, replace: true, pausable: true, wake: { shield: 0.05 } });
      clock += 2000;
      if (by === 'listen') await t.hear(ada, { listener: 'wait', follow: false, done: true, after: 7 });
      else await t.kept('Ada', 'wait', { done: true, after: 7, afterWorld: t.worldId });
    }),
  ).toMatchObject({ lease: { expires: 0, delivered: 7 }, timeouts: 0 });
  // A hold that is another's is not this listener's to keep or let go.
  const t = await town();
  const ada = await t.signIn('Ada');
  await t.hear(ada, { pausable: true });
  expect(await t.kept('Ada', 'other', { done: true })).toBe(false);
  expect(t.rows('listeners')[0].expires).not.toBe(0);
});

test('taken: the last command sent and the last the engine took in, and nothing without a sign-in', async () => {
  const t = await town();
  await t.signIn('Ada');
  const engineId = await t.db.insert('engines', { running: true, generationNumber: 0, processedInputNumber: 3 });
  await t.db.patch(t.rows('worldStatus')[0]._id, { engineId });
  const ask = (name: string) => (taken as any)._handler({ db: t.db }, { token: `tat_${name}` });
  expect(await ask('Ada')).toEqual({ last: -1, processed: 3, running: true, world: t.worldId, event: 0 });
  await t.db.insert('inputs', { engineId, number: 4, name: 'moveTo', args: {}, received: 1 });
  expect(await ask('Ada')).toMatchObject({ last: 4, processed: 3, running: true });
  await t.db.patch(engineId, { processedInputNumber: 4 });
  expect(await ask('Ada')).toMatchObject({ last: 4, processed: 4, running: true, event: 0 });
  expect(await ask('Nobody')).toBeNull();
});
