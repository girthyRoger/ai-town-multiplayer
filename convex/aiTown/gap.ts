// The ground that something players build stands on, and the gap round it (town-beo): what each cell has to be. Whether something
// fits is asked of it in ground.ts (`misfits`), and by the same cells a felled tree is held back: it does not grow again
// where, standing, it would be in the way of what was built since.

import { townWidth } from './areas';
import { BUILDS, footprint, isBuild } from './builds';
import type { Cells } from './cells';
import type { Placed } from './placed';
import { plotId } from './soil';
import type { ThingDef } from './things';
import { FLOWERS, GRASS, tileProps, topTile } from './tileClasses';
import { isTree } from './trees';
import type { SerializedWorldMap } from './worldMap';

/** Whether what lies there is grass, with flowers in it or none. */
export const isGrassy = (map: Pick<SerializedWorldMap, 'bgTiles'>, x: number, y: number) => tileProps(topTile(map, x, y, FLOWERS))?.classId === GRASS;

/** Whether a cell is no good even for a gap: it is blocked, or `thing` is there. */
export const isTaken = (map: Pick<SerializedWorldMap, 'objectTiles'>, x: number, y: number, thing: ThingDef | undefined) =>
  // A tree that stands blocks all of its cells, so one whose cell is open is felled, and is not in the way.
  map.objectTiles.some((layer) => layer[x]?.[y] !== -1) || (!!thing && !isTree(thing));

/** Whether a cell is such that something can be built on it, whatever soil there is. */
export const canBeBuiltOn = (map: SerializedWorldMap, x: number, y: number, thing: ThingDef | undefined) => x < townWidth(map) && !isTaken(map, x, y, thing) && isGrassy(map, x, y);

/** The cells round something with its top left cell there, corners included. */
export function gapRound({ kind, x, y }: { kind: string; x: number; y: number }): Cells {
  const [w, h] = BUILDS[kind].size;
  const cells: number[][] = [];
  for (let cy = y - 1; cy <= y + h; cy++) {
    for (let cx = x - 1; cx <= x + w; cx++) if (cx < x || cx >= x + w || cy < y || cy >= y + h) cells.push([cx, cy]);
  }
  return cells;
}

/** The trees, by their ids, that would stand on the ground of what is placed, standing or being built, or in the gap round it. */
export function treesInTheWay(things: ThingDef[], placed: ReadonlyMap<string, Placed>): ReadonlySet<string> {
  // What is fitted into a building is within its ground, or in its room.
  const built = [...placed.values()].filter((p) => p.area === undefined && isBuild(p.kind));
  if (!built.length) return new Set();
  const needed = new Set(built.flatMap((p) => [...footprint(p), ...gapRound(p)]).map(([x, y]) => plotId(x, y)));
  return new Set(things.filter((t) => isTree(t) && t.cells.some(([x, y]) => needed.has(plotId(x, y)))).map((t) => t.id));
}
