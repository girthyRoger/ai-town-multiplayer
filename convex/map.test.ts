// A new map is pushed into the running town by the deploy (town-beo.5): that it was refused is said there, not only in the engine's log.
import { jest } from '@jest/globals';
import { TOWN_EDITION } from './aiTown/edition';
import type { PlacedRow } from './aiTown/placed';
import { BRAM, LOTS, map, standing } from './aiTown/placedTown.forTests';
import { fittingsOf, placedId } from './aiTown/placed';
import { inputStatus } from './aiTown/main';
import { Game } from './aiTown/game';
import { ANSWER_WITHIN, queueRefresh, refresh } from './map';
import { memoryDb } from './util/memoryDb.forTests';

const [LOT] = LOTS;
// Where the new map has a tree.
const [TREE] = map.things!.filter((t) => t.kind === 'tree').map((t) => ({ x: t.cells[0][0], y: t.cells[0][1] }));

/** A town on a map from before, with Bram's bakery in it, or an abandoned one, and flour in its oven. */
async function town(at: { x: number; y: number }, { owner = BRAM as typeof BRAM | null, flour = 3, running = true, engine = 'answers' as 'answers' | 'is stuck' } = {}) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running, generationNumber: 0, currentTime: 1000 });
  const worldId = await db.insert('worlds', { nextId: 1, players: [], conversations: [], agents: [], clock: { time: 0 } });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: 0, status: 'running', edition: TOWN_EDITION });
  await db.insert('maps', { worldId, ...map, places: [] });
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
          const answer = await (inputStatus as any)._handler({ db }, args);
          if (!answer && engine === 'answers') await step();
          return answer;
        },
      },
      {},
    );
  return { id, rows, run, putInLate: () => void (late = true) };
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

test.each<[string, { x: number; y: number }, Parameters<typeof town>[1]]>([
  ['with ground for it', LOT, {}],
  ['once its owner has emptied it', TREE, { flour: 0 }],
  ['once it is abandoned', TREE, { owner: null }],
])('it is applied %s', async (_, at, more) => {
  const t = await town(at, more);
  expect(await t.run()).toMatchObject({ status: 'applied', result: { changed: true, takenDown: at === LOT ? [] : [t.id] } });
  expect(t.rows('inputs').map((i) => i.name)).toEqual(['refreshMap']);
});
