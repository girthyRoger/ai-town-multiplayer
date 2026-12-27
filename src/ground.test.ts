// The ground follows what players put up on it (town-beo), on the town's own map and as the page is sent it.
import { BUILDS, footprint } from '../convex/aiTown/builds';
import { gapRound } from '../convex/aiTown/gap';
import { misfits } from '../convex/aiTown/ground';
import { mapNow } from '../convex/aiTown/mapNow';
import type { Placed } from '../convex/aiTown/placed';
import { TOWN, map as saved, standing } from '../convex/aiTown/placedTown.forTests';
import type { ThingState } from '../convex/aiTown/things';
import { isFlowers } from '../convex/aiTown/tileClasses';
import { isTree } from '../convex/aiTown/trees';
import { WorldMap } from '../convex/aiTown/worldMap';
import { changedCells, felledTrees, tilesAt } from './ground';

type Ground = ReadonlyArray<readonly number[]>;
const trees = saved.things!.filter(isTree);
const NOTHING = new Map<string, Placed>();
const SITE = { brought: [], done: 0 };
const down = (ids: string[]) => new Map<string, ThingState>(ids.map((id) => [id, { id, felledFor: 5 }]));
/** The page's map with this placed on it, all of its trees standing but for the `felled`. */
function shown(placed: Map<string, Placed>, felled: string[] = []) {
  const map = new WorldMap(saved);
  map.rejoin(placed, down(felled));
  return { map, looks: felledTrees(map, down(felled)) };
}
/** The first corner where a house fits, with these trees felled, whose ground is as is looked for. */
function lotWhere(felled: string[], is: (cells: Ground) => boolean) {
  const on = { map: mapNow(saved, NOTHING, down(felled)), soil: new Map() };
  const [w, h] = BUILDS.house.size;
  for (let x = 1; x < TOWN.x1 - w; x++) for (let y = 1; y < TOWN.y1 - h; y++) if (is(footprint({ kind: 'house', x, y })) && !misfits('house', { x, y }, on).length) return { kind: 'house', x, y };
  throw new Error('no house fits there');
}
const flowersOn = (map: WorldMap, cells: Ground) => cells.filter(([x, y]) => tilesAt(map, x, y).some(isFlowers)).map(String);

test('flowers go as a site is marked on them, and are back once it is gone, and no other ground is drawn again', () => {
  const before = shown(NOTHING).map;
  const lot = lotWhere([], (cells) => flowersOn(before, cells).length > 1);
  const flowers = flowersOn(before, footprint(lot));
  const built = shown(standing({ ...lot, site: SITE })).map;
  expect(flowersOn(built, footprint(lot))).toEqual([]);
  const cells = (from: WorldMap, to: WorldMap) => changedCells(from, to, TOWN).map(({ x, y }) => `${x},${y}`).sort();
  expect(cells(before, built)).toEqual([...flowers].sort());
  // As it stands it has a room, for which the map is wider: the town's ground is as it was.
  const stands = shown(standing(lot)).map;
  expect(stands.width).toBeGreaterThan(before.width);
  expect(cells(built, stands)).toEqual([]);
  const after = shown(NOTHING).map;
  expect(cells(stands, after)).toEqual([...flowers].sort());
  expect(flowersOn(after, footprint(lot))).toEqual(flowers);
});

test('a felled tree is a stump, but for one that something was put up on, if only in part, until that is gone', () => {
  const felled = trees.map((t) => t.id);
  const treeAt = new Map(trees.flatMap((t) => t.cells.map((cell) => [String(cell), t])));
  const treesOn = (cells: Ground) => [...new Set(cells.flatMap((cell) => treeAt.get(String(cell)) ?? []))];
  // One of them half under it: some of its cells are in the gap.
  const isPartly = (cells: Ground) => treesOn(cells).some((t) => t.cells.some((cell) => !cells.some((c) => String(c) === String(cell))));
  const lot = lotWhere(felled, isPartly);
  const under = treesOn(footprint(lot)).map((t) => t.id);
  const beside = treesOn(gapRound(lot)).map((t) => t.id).find((id) => !under.includes(id));
  for (const site of [SITE, undefined]) {
    const { looks } = shown(standing({ ...lot, site }), felled);
    expect([...looks].filter(([, look]) => look === 'covered').map(([id]) => id).sort()).toEqual([...under].sort());
    if (beside) expect(looks.get(beside)).toBe('stump');
  }
  expect([...shown(NOTHING, felled).looks.values()].every((look) => look === 'stump')).toBe(true);
  expect(shown(standing(lot)).looks.size).toBe(0);
});
