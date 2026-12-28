// A new map is pushed into the running town by the deploy (town-beo.5): that it was refused is said there, not only in the engine's log.
import { jest } from '@jest/globals';
import { TOWN_EDITION } from './aiTown/edition';
import type { PlacedRow } from './aiTown/placed';
import { BRAM, LOTS, map, standing } from './aiTown/placedTown.forTests';
import { worldMapsEqual } from './aiTown/mapRefresh';
import { fittingsOf, placedId } from './aiTown/placed';
import { Game } from './aiTown/game';
import { ANSWER_WITHIN, queueRefresh, refresh, refreshAnswer } from './map';
import { memoryDb } from './util/memoryDb.forTests';

const [LOT] = LOTS;
// Where the new map has a tree.
/** The map of the release before, which the town has, and that of another one. */
const BEFORE: typeof map = { ...map, places: [] };
const OTHER = { ...map, places: map.places!.slice(1) };
const [TREE] = map.things!.filter((t) => t.kind === 'tree').map((t) => ({ x: t.cells[0][0], y: t.cells[0][1] }));

/** A town on a map from before, with Bram's bakery in it, or an abandoned one, and flour in its oven. */
async function town(at: { x: number; y: number }, { owner = BRAM as typeof BRAM | null, flour = 3, running = true, engine = 'answers' as 'answers' | 'is stuck' | 'stops' | 'is cleared', saved = BEFORE, queued = [] as Array<typeof map> } = {}) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running, generationNumber: 0, currentTime: 1000 });
  const worldId = await db.insert('worlds', { nextId: 1, players: [], conversations: [], agents: [], clock: { time: 0 } });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: 0, status: 'running', edition: TOWN_EDITION });
  await db.insert('maps', { worldId, ...saved });
  for (const [number, other] of queued.entries()) await db.insert('inputs', { engineId, number, name: 'refreshMap', args: { map: other }, received: 1 });
  const placed = standing({ kind: 'bakery', ...at });
  const id = placedId('bakery', at.x, at.y);
  const oven = fittingsOf(placed, id).find((f) => f.kind === 'oven')!.id;
  for (const { owner: _, ...thing } of placed.values()) {
    const row: PlacedRow = { ...thing, ...(owner && !thing.area ? { owner } : {}), ...(thing.id === oven && flour ? { state: { flour } } : {}), asOf: 0 };
    await db.insert('placed', { worldId, ...row });
  }
  const scheduler = { runAfter: jest.fn(async () => 'job') };
  /** The engine takes in what was sent, with what was put in since the town was saved. */
  const step = async () => {
    const { engine: doc, gameState } = await Game.load(db as any, worldId, rows('engines')[0].generationNumber);
    const game = new Game(doc, worldId, gameState);
    for (const input of rows('inputs').filter((i) => !i.returnValue)) {
      if (late) game.world.things.set(oven, { id: oven, flour: 1 });
      try {
        await db.patch(input._id, { returnValue: { kind: 'ok', value: game.handleInput(1000, input.name, input.args) } });
      } catch (e) {
        await db.patch(input._id, { returnValue: { kind: 'error', message: (e as Error).message } });
      }
    }
  };
  let late = false;
  const run = () =>
    (refresh as any)._handler(
      {
        runMutation: () => (queueRefresh as any)._handler({ db, scheduler }, {}),
        runQuery: async (_: unknown, args: object) => {
          if (engine === 'is cleared') for (const input of rows('inputs')) await db.delete(input._id);
          const heard = await (refreshAnswer as any)._handler({ db }, args);
          if (!heard.answer && engine === 'answers') await step();
          if (engine === 'stops') await db.patch(engineId, { running: false });
          return heard;
        },
      },
      {},
    );
  /** Whether the maps that wait for the engine are all this one, and none of them is marked as answered. */
  const waiting = (one: typeof map) => rows('inputs').map((i) => worldMapsEqual(i.args.map, one) && i.returnValue === undefined);
  return { id, db, rows, run, step, waiting, scheduler, putInLate: () => void (late = true) };
}
// What it waits for is there at once.
beforeEach(() => void jest.spyOn(globalThis, 'setTimeout').mockImplementation(((done: () => void) => void done()) as any));
afterEach(() => void jest.restoreAllMocks());

test('a map with no ground for a building that is not empty is refused, by the building and its owner, with the engine running or not', async () => {
  for (const running of [true, false]) {
    const t = await town(TREE, { running });
    await expect(t.run()).rejects.toThrow(`The map stays as it is: the new one has no ground for Bram's bakery (${t.id}, owner: Bram), and there is something in it.`);
    // One that no engine would answer is not sent.
    expect(t.rows('inputs')).toHaveLength(running ? 1 : 0);
  }
});

test('what was put in there after the town was last saved counts too: the engine checks and applies in one step', async () => {
  const t = await town(TREE, { flour: 0 });
  t.putInLate();
  await expect(t.run()).rejects.toThrow(`(${t.id}, owner: Bram), and there is something in it.`);
});

test('with an engine that does not answer, or is not running, it says so and the map stays queued', async () => {
  const stuck = await town(LOT, { engine: 'is stuck' });
  for (let i = 0; i < 2; i++) await expect(stuck.run()).rejects.toThrow(`has not answered within ${ANSWER_WITHIN / 1000} s`);
  expect(stuck.rows('inputs')).toHaveLength(1);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  expect(await (await town(LOT, { running: false })).run()).toMatchObject({ status: 'queued', engineRunning: false });
});

describe('with another map still in the queue, of a release that has been rolled back or followed by the next', () => {
  test.each([['stopped', false], ['running', true]])('the engine %s: rolled back to the map that the town has, that one is what the engine finds', async (_, running) => {
    const t = await town(LOT, { running, saved: map, queued: [OTHER, BEFORE] });
    expect(await t.run()).toEqual({ status: 'unchanged' });
    expect(t.waiting(map)).toEqual([true, true]);
    // A step that has read the other map already can't be saved.
    expect([t.rows('engines')[0].generationNumber, t.scheduler.runAfter.mock.calls.length]).toEqual(running ? [1, 1] : [0, 0]);
    // It runs again once there are players.
    await t.db.patch(t.rows('engines')[0]._id, { running: true });
    await t.step();
    expect(t.rows('inputs').map((i) => i.returnValue.value.changed)).toEqual([false, false]);
    expect(await t.run()).toEqual({ status: 'unchanged' });
  });

  test('after a deploy that timed out, too', async () => {
    const t = await town(LOT, { engine: 'is stuck', saved: map, queued: [BEFORE] });
    expect(await t.run()).toEqual({ status: 'unchanged' });
    expect(t.waiting(map)).toEqual([true]);
  });

  test('the next release has its map in place of the one before it, and the answer awaited is the engine\'s to that', async () => {
    const t = await town(LOT, { queued: [OTHER] });
    expect(await t.run()).toMatchObject({ status: 'applied', result: { changed: true } });
    expect(t.waiting(map)).toEqual([false]);
    expect(worldMapsEqual(t.rows('inputs')[0].args.map, map)).toBe(true);
  });

  test('refused, with the engine stopped, the map stays as it is, and the one before it is not taken either', async () => {
    const t = await town(TREE, { running: false, queued: [OTHER] });
    await expect(t.run()).rejects.toThrow('The map stays as it is');
    expect(t.waiting(BEFORE)).toEqual([true]);
  });
});

test('run again with its map in the queue, it starts an engine that has died, and says so where it fails', async () => {
  const t = await town(LOT, { engine: 'is stuck', queued: [map] });
  await expect(t.run()).rejects.toThrow(/Run map:refresh again: it starts the engine afresh .*To keep the map there was, deploy the release that has it/);
  expect([t.rows('engines')[0].generationNumber, t.scheduler.runAfter.mock.calls.length, t.rows('inputs').length]).toEqual([1, 1, 1]);
});

test('an engine that stops while it is awaited, for want of players, is as one that did not run; and the refusal is the same', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  const t = await town(LOT, { engine: 'stops' });
  expect(await t.run()).toMatchObject({ status: 'alreadyQueued', engineRunning: false });
  const full = await town(TREE, { engine: 'stops' });
  await expect(full.run()).rejects.toThrow('The map stays as it is');
  expect(full.waiting(BEFORE)).toEqual([true]);
});

test('a town that is cleared while its map is awaited has nothing to be told but that, and what to do', async () => {
  await expect((await town(LOT, { engine: 'is cleared' })).run()).rejects.toThrow(/^The town was cleared while its new map waited.*testing:startedAgain/);
});

test.each<[string, { x: number; y: number }, Parameters<typeof town>[1]]>([
  ['with ground for it', LOT, {}],
  ['when all that is new on it is two fishing spots', LOT, { saved: { ...map, things: map.things!.filter((t) => !['fishing-spot:3', 'fishing-spot:4'].includes(t.id)) } }],
  ['once its owner has emptied it', TREE, { flour: 0 }],
  ['once it is abandoned', TREE, { owner: null }],
])('it is applied %s', async (_, at, more) => {
  const t = await town(at, more);
  expect(await t.run()).toMatchObject({ status: 'applied', result: { changed: true, takenDown: at === LOT ? [] : [t.id] } });
  expect(t.rows('inputs').map((i) => i.name)).toEqual(['refreshMap']);
});
