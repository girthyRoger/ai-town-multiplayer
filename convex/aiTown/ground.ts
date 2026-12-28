// Where something can be built (town-beo): the one rule, for whoever asks for it, for the engine as it is begun, and for
// the open ground that `look` tells of.
//
// What it covers has to be grass out in the town, and no soil. Flowers may grow in it, which they may not where soil is to be
// (`groundProblem`, farming.ts): while something is there they are not (mapNow.ts). All round it has to be a ring of ground one
// cell wide that can be walked, with nothing there: so what blocks the ground never closes a way, and two things may share a
// ring. Soil, roads and flowers are fine in one. A felled tree is open ground for both, and does not grow back while it would be
// in the way (`treesInTheWay`, gap.ts). Where something is being built the ground is held, as if it stood.

import type { Point } from '../util/types';
import { townWidth } from './areas';
import { BUILDS, LEAN_TO, footprint, isBuild } from './builds';
import { Box, Cells, keyed, whereText } from './cells';
import { fieldName } from './fields';
import { thingsByCell } from './farming';
import { canBeBuiltOn, gapRound, isGrassy, isTaken } from './gap';
import { KEPT_FOR, isKeptFree } from './merchantPlace';
import { aThing, capital } from './names';
import type { Placed } from './placed';
import { canBeRoofed } from './shelter';
import { Plot, plotId } from './soil';
import { whatIsAt } from './telling';
import { isTree } from './trees';
import type { SerializedWorldMap } from './worldMap';

/** The map as it is now (mapNow.ts), and the soil on it. */
export type GroundTown = { map: SerializedWorldMap; soil: ReadonlyMap<string, Pick<Plot, 'owner'>> };

export type Misfit =
  // What is there, on ground it would cover, or in the ring; `by`: "the pond", "Rosa's field", "a tree".
  | { why: 'taken' | 'ring'; cells: Cells; by: string }
  // Some of it, or of its ring, would be outside the town.
  | { why: 'edge' };

/** Why something of a kind can't be built with its top left cell there; empty: it fits. */
export function misfits(kind: string, corner: Point, { map, soil }: GroundTown): Misfit[] {
  const [w, h] = BUILDS[kind].size;
  const covered = footprint({ kind, x: corner.x, y: corner.y });
  if (corner.x < 1 || corner.y < 1 || corner.x + w >= townWidth(map) || corner.y + h >= map.height) return [{ why: 'edge' }];
  // The first on a cell: the doors of a building come after it.
  const thingAt = thingsByCell(map);
  const what = (x: number, y: number) => isKeptFree(map, x, y) && !thingAt.has(plotId(x, y)) ? KEPT_FOR : whatIsAt(map, x, y, thingAt.get(plotId(x, y))) ?? 'something';
  const found = new Map<string, Misfit & { cells: Cells }>();
  const note = (why: 'taken' | 'ring', x: number, y: number, by: string) => {
    const before = found.get(`${why} ${by}`)?.cells ?? [];
    found.set(`${why} ${by}`, { why, cells: [...before, [x, y]], by });
  };
  for (const [x, y] of covered) {
    const plot = soil.get(plotId(x, y));
    if (plot) note('taken', x, y, fieldName(plot));
    else if (isKeptFree(map, x, y) || !canBeBuiltOn(map, x, y, thingAt.get(plotId(x, y)))) note('taken', x, y, what(x, y));
  }
  // Nor may the gap be there, where the merchant and the horse will close it.
  for (const [x, y] of gapRound({ kind, ...corner })) if (isKeptFree(map, x, y) || isTaken(map, x, y, thingAt.get(plotId(x, y)))) note('ring', x, y, what(x, y));
  return [...found.values()];
}

/** "A smithy can't stand there: (41, 20) is Rosa's field; the gap round it is broken at 44: 18-20 by the copse." */
export function misfitText(kind: string, found: Misfit[]): string {
  const [name] = BUILDS[kind].names;
  const why = found.map((misfit) => {
    if (misfit.why === 'edge') return 'it and the gap round it would not be all in the town';
    const where = whereText(misfit.cells);
    return misfit.why === 'taken' ? `${where} is ${misfit.by}` : `the gap round it is broken at ${where} by ${misfit.by}`;
  });
  return keyed(`${capital(aThing(name))} can't stand there: ${why.join('; ')}.`);
}

/** Why a host can't put something up, in words; undefined: they can. By the rules for players, but for what it takes and who may. */
export function whyNotThere({ kind, x, y, owned }: Point & { kind: string; owned: boolean }, town: GroundTown, placed: ReadonlyMap<string, Placed>): string | undefined {
  if (!isBuild(kind)) return `Nobody can build ${aThing(kind)}. What can be built: ${Object.keys(BUILDS).join(', ')}`;
  if (BUILDS[kind].owned && !owned) return `${capital(aThing(kind))} is somebody's: give their name`;
  if (![x, y].every(Number.isInteger)) return 'Give whole numbers';
  // A lean-to goes over a straw bed, whose ground it is.
  if (kind === LEAN_TO) return canBeRoofed(placed, x, y) ? undefined : 'A lean-to goes over a straw bed: put one there first';
  const found = misfits(kind, { x, y }, town);
  return found.length ? misfitText(kind, found) : undefined;
}

// ---------------------------------------------------------------------------
// Open ground, as `look` tells of it
// ---------------------------------------------------------------------------

/** The size of building that the open ground told of has room for, and how many pieces of it are told. */
export const ROOM_FOR: [w: number, h: number] = [5, 6];
const PATCHES = 4;

// What a cell is not good for: to be covered by a building; to be in the gap round one either.
const NOT_COVERED = 1;
const NOT_IN_GAP = 2;

/**
 * Of a box, by column and row, what each cell is not good for: what `misfits` says of it. That asks for each cell what is there
 * and why; this has every cell in view to ask about, so it goes through the things once and looks at the ground alone.
 */
function unfitCells({ map, soil }: GroundTown, { x0, y0, x1, y1 }: Box): Uint8Array {
  const [width, height] = [x1 - x0 + 1, y1 - y0 + 1];
  const unfit = new Uint8Array(width * height).fill(NOT_COVERED | NOT_IN_GAP);
  for (let x = Math.max(x0, 0); x <= Math.min(x1, townWidth(map) - 1); x++) {
    for (let y = Math.max(y0, 0); y <= Math.min(y1, map.height - 1); y++) {
      if (isKeptFree(map, x, y) || map.objectTiles.some((layer) => layer[x][y] !== -1)) continue;
      unfit[(x - x0) * height + y - y0] = isGrassy(map, x, y) && !soil.has(plotId(x, y)) ? 0 : NOT_COVERED;
    }
  }
  for (const { kind, cells } of map.things ?? []) {
    // What a tree blocks is in the layers; of a felled one, nothing is.
    if (isTree({ kind })) continue;
    for (const [x, y] of cells) if (x >= x0 && x <= x1 && y >= y0 && y <= y1) unfit[(x - x0) * height + y - y0] = NOT_COVERED | NOT_IN_GAP;
  }
  return unfit;
}

/** How many cells of a rectangle are not good for something, in no more time for a large one than for a small one (a summed-area table). */
function counter(unfit: Uint8Array, height: number, use: number) {
  const width = unfit.length / height;
  const sums = new Int32Array((width + 1) * (height + 1));
  const at = (x: number, y: number) => x * (height + 1) + y;
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) sums[at(x + 1, y + 1)] = (unfit[x * height + y] & use ? 1 : 0) + sums[at(x, y + 1)] + sums[at(x + 1, y)] - sums[at(x, y)];
  }
  return (x: number, y: number, w: number, h: number) => sums[at(x + w, y + h)] - sums[at(x, y + h)] - sums[at(x + w, y)] + sums[at(x, y)];
}

/** The largest rectangle of open cells with room for a building, the first from the west and the north of those as large. */
function largest(open: Uint8Array, height: number): Box | undefined {
  const [w, h] = ROOM_FOR;
  let [best, most]: [Box | undefined, number] = [undefined, 0];
  // For each row, how many open cells there are in it from this column westward.
  const run = new Int32Array(height);
  for (let x = 0; x < open.length / height; x++) {
    for (let y = 0; y < height; y++) run[y] = open[x * height + y] ? run[y] + 1 : 0;
    for (let y0 = 0; y0 < height; y0++) {
      let wide = run[y0];
      for (let y1 = y0; y1 < height && (wide = Math.min(wide, run[y1])) >= w; y1++) {
        const [high, area] = [y1 - y0 + 1, wide * (y1 - y0 + 1)];
        if (high >= h && area > most) [best, most] = [{ x0: x - wide + 1, y0, x1: x, y1 }, area];
      }
    }
  }
  return best;
}

/**
 * The open ground a building could stand on, of those whose top left cell is in view: up to four rectangles, the largest
 * first, that share no cell. A building fits anywhere in one. For it is made of cells that some fitting building covers, and the
 * gap round that building has every cell next to such a one that is not itself covered by it, so all of them can be in a gap.
 */
export function openPatches(view: Box, town: GroundTown): Box[] {
  const [w, h] = ROOM_FOR;
  // Of the corners in view, all that a building there covers, and one cell more all round.
  const box = { x0: view.x0 - 1, y0: view.y0 - 1, x1: view.x1 + w, y1: view.y1 + h };
  const height = box.y1 - box.y0 + 1;
  const unfit = unfitCells(town, box);
  const [covering, inGap] = [counter(unfit, height, NOT_COVERED), counter(unfit, height, NOT_IN_GAP)];
  const open = new Uint8Array(unfit.length);
  for (let x = 1; x + w < unfit.length / height; x++) {
    for (let y = 1; y + h < height; y++) {
      if (covering(x, y, w, h) || inGap(x - 1, y - 1, w + 2, h + 2)) continue;
      for (let column = x; column < x + w; column++) open.fill(1, column * height + y, column * height + y + h);
    }
  }
  const patches: Box[] = [];
  for (let found = largest(open, height); found && patches.length < PATCHES; found = largest(open, height)) {
    const { x0, y0, x1, y1 } = found;
    for (let x = x0; x <= x1; x++) open.fill(0, x * height + y0, x * height + y1 + 1);
    patches.push({ x0: x0 + box.x0, y0: y0 + box.y0, x1: x1 + box.x0, y1: y1 + box.y0 });
  }
  return patches;
}
