// A new map is pushed into the running town by the deploy (town-beo.5): that it was refused is said there, not only in the engine's log.
import { jest } from '@jest/globals';
import { TOWN_EDITION } from './aiTown/edition';
import type { PlacedRow } from './aiTown/placed';
import { BRAM, LOTS, map, standing } from './aiTown/placedTown.forTests';
import { fittingsOf, placedId } from './aiTown/placed';
import { refresh } from './map';
import { memoryDb } from './util/memoryDb.forTests';

const [LOT] = LOTS;
// Where the new map has a tree.
const [TREE] = map.things!.filter((t) => t.kind === 'tree').map((t) => ({ x: t.cells[0][0], y: t.cells[0][1] }));

/** A town on a map from before, with Bram's bakery in it, or an abandoned one, and flour in its oven. */
async function town(at: { x: number; y: number }, { owner = BRAM as typeof BRAM | null, flour = 3 } = {}) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 0, currentTime: 1000 });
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
  return { id, rows, run: () => (refresh as any)._handler({ db, scheduler }, {}) };
}

test('a map with no ground for a building that is not empty is refused, by the building and its owner, and is not sent to the engine', async () => {
  const t = await town(TREE);
  await expect(t.run()).rejects.toThrow(`The map stays as it is: the new one has no ground for Bram's bakery (${t.id}, owner: Bram), and there is something in it.`);
  expect(t.rows('inputs')).toEqual([]);
});

test.each<[string, { x: number; y: number }, Parameters<typeof town>[1]]>([
  ['with ground for it', LOT, {}],
  ['once its owner has emptied it', TREE, { flour: 0 }],
  ['once it is abandoned', TREE, { owner: null }],
])('it is sent %s', async (_, at, more) => {
  const t = await town(at, more);
  expect(await t.run()).toMatchObject({ status: 'queued' });
  expect(t.rows('inputs').map((i) => i.name)).toEqual(['refreshMap']);
});
