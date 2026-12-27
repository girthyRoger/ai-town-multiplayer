import type { ThingState } from '../convex/aiTown/things';
import { isFelled, isTree } from '../convex/aiTown/trees';
import type { WorldMap } from '../convex/aiTown/worldMap';

// The ground as the page draws it (components/PixiStaticMap.tsx), which changes while the page is open (town-beo): on the map as
// it is now (convex/aiTown/mapNow.ts) there are no flowers and no stumps under what players put up, and they are there again once
// that is gone.

/** A rectangle of the map's cells, edges included. */
export type Region = { x0: number; y0: number; x1: number; y1: number };

/** The tiles that are drawn on a cell, from the lowest up. */
export const tilesAt = ({ bgTiles, objectTiles }: Pick<WorldMap, 'bgTiles' | 'objectTiles'>, x: number, y: number) =>
  [...bgTiles, ...objectTiles].map((layer) => layer[x][y]).filter((tile) => tile !== -1);

/** The cells of a region whose ground is not on one map what it is on the other. The object layers only close cells, and show nothing. */
export function changedCells({ bgTiles: was }: Pick<WorldMap, 'bgTiles'>, { bgTiles: now }: Pick<WorldMap, 'bgTiles'>, { x0, y0, x1, y1 }: Region): Array<{ x: number; y: number }> {
  const changed: Array<{ x: number; y: number }> = [];
  for (let x = x0; x <= x1; x++) {
    // Most columns are the very same ones.
    const others = now.flatMap((layer, l) => (layer[x] === was[l][x] ? [] : [[was[l][x], layer[x]]]));
    if (others.length) for (let y = y0; y <= y1; y++) if (others.some(([a, b]) => a[y] !== b[y])) changed.push({ x, y });
  }
  return changed;
}

/** The trees of the map that are felled, each a stump, or `covered` where something was put up on any of its ground. */
export function felledTrees(map: Pick<WorldMap, 'things' | 'serialize'>, states: Map<string, ThingState>): ReadonlyMap<string, 'stump' | 'covered'> {
  const cellsNow = new Map(map.things.filter(isTree).map(({ id, cells }) => [id, cells.length]));
  const felled = (map.serialize().things ?? []).filter((t) => isTree(t) && isFelled(states, t.id));
  return new Map(felled.map(({ id, cells }) => [id, cellsNow.get(id) === cells.length ? 'stump' : 'covered']));
}
