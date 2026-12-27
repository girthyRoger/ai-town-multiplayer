// Where something can be built (town-beo): the one rule, for whoever asks for it and for the engine as it is begun.
//
// What it covers has to be plain grass out in the town, as soil has to be (`groundProblem`), and no soil. All round it has
// to be a ring of ground one cell wide that can be walked, with nothing there: so what blocks the ground never closes a way,
// and two things may share a ring. Soil, roads and flowers are fine in one. A felled tree grows back, so it counts as a tree;
// and where something is being built the ground is held, as if it stood.

import type { Point } from '../util/types';
import { BUILDS, footprint } from './builds';
import { Cells, whereText } from './cells';
import { fieldName } from './fields';
import { groundProblem } from './farming';
import { isWalkable } from './mapRefresh';
import { aThing, capital } from './names';
import { Plot, plotId } from './soil';
import type { ThingDef } from './things';
import { tileProps, topTile } from './tileClasses';
import { className } from './vision';
import type { SerializedWorldMap } from './worldMap';

/** The map as it is now (mapNow.ts), and the soil on it. */
export type GroundTown = { map: SerializedWorldMap; soil: ReadonlyMap<string, Pick<Plot, 'owner'>> };

export type Misfit =
  // What is there, on ground it would cover, or in the ring; `by`: "the pond", "Rosa's field", "a tree".
  | { why: 'taken' | 'ring'; cells: Cells; by: string }
  // Some of it, or of its ring, would be outside the town.
  | { why: 'edge' };

const townWidth = ({ width, townWidth = width }: Pick<SerializedWorldMap, 'width' | 'townWidth'>) => townWidth;
const cellKey = (x: number, y: number) => `${x},${y}`;

/** What is on a cell, as a player would call it. */
function whatIsAt({ things = [], places = [], bgTiles }: SerializedWorldMap, x: number, y: number, thing: ThingDef | undefined): string {
  if (thing) return places.find((p) => p.id === thing.id)?.name ?? aThing(thing.kind);
  const { classId } = tileProps(topTile({ bgTiles }, x, y)) ?? {};
  if (!classId) return 'something';
  // The place it is part of, if that is of such cells: "the pond", but not the meadow for flowers in it.
  const place = places.find((p) => p.classId === classId && p.cells.some(([cx, cy]) => cx === x && cy === y));
  return place?.name ?? className(classId);
}

/** Why something of a kind can't be built with its top left cell there; empty: it fits. */
export function misfits(kind: string, corner: Point, { map, soil }: GroundTown): Misfit[] {
  const [w, h] = BUILDS[kind].size;
  const covered = footprint({ kind, x: corner.x, y: corner.y });
  if (corner.x < 1 || corner.y < 1 || corner.x + w >= townWidth(map) || corner.y + h >= map.height) return [{ why: 'edge' }];
  const thingAt = new Map((map.things ?? []).flatMap((t) => t.cells.map(([x, y]) => [cellKey(x, y), t] as const)));
  const found = new Map<string, Misfit & { cells: Cells }>();
  const note = (why: 'taken' | 'ring', x: number, y: number, by: string) => {
    const before = found.get(`${why} ${by}`)?.cells ?? [];
    found.set(`${why} ${by}`, { why, cells: [...before, [x, y]], by });
  };
  for (const [x, y] of covered) {
    const plot = soil.get(plotId(x, y));
    if (plot) note('taken', x, y, fieldName(plot));
    else if (groundProblem(map, x, y)) note('taken', x, y, whatIsAt(map, x, y, thingAt.get(cellKey(x, y))));
  }
  for (let y = corner.y - 1; y <= corner.y + h; y++) {
    for (let x = corner.x - 1; x <= corner.x + w; x++) {
      if (x >= corner.x && x < corner.x + w && y >= corner.y && y < corner.y + h) continue;
      const thing = thingAt.get(cellKey(x, y));
      if (thing || !isWalkable(map, { x, y })) note('ring', x, y, whatIsAt(map, x, y, thing));
    }
  }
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
  return `${capital(aThing(name))} can't stand there: ${why.join('; ')}.`;
}
