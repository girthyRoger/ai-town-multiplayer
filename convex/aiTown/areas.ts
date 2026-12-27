// Areas (town-4rn.4): the town, and the rooms inside its buildings. A room is a pocket of the
// town's own grid, in a strip east of the town (data/map/interiors.json, tools/map/generate.mjs),
// so walking, talking and groups work indoors as they do outside. A position stays x and y.
//
// The rules that make a room a place of its own:
// - A player is in one area: `player.inside` is the room's id, absent out in the town. Only going
//   through a door changes it (the `useDoor` input); no walk leads from one area to another,
//   because every cell around a room is blocked.
// - Nothing is seen or heard between areas (vision.ts `sameArea`): players, things (a thing's
//   `area`) and named places (all out in the town).
// - As a second guard, the map keeps every room further from the town and from other rooms than
//   any player can see or hear (ISOLATION), so code that only measures distance is right too.
//   areas.test.ts checks the generated map against it.
import { VISION } from '../constants';
import { Point } from '../util/types';
import type { AreaDef } from './worldMap';

/** No walkable cell of one area may be this near a walkable cell of another, in cells. */
export const ISOLATION = VISION.playerRange;

/** How many columns of a map are the town's own; the rooms are east of them. Of a map from before there were any, all. */
export const townWidth = ({ width, townWidth = width }: { width: number; townWidth?: number }) => townWidth;

/** The room a cell is in, or undefined for the town (and for the empty strip between rooms). */
export function areaAt(areas: AreaDef[] | undefined, p: Point): AreaDef | undefined {
  const x = Math.round(p.x);
  const y = Math.round(p.y);
  return (areas ?? []).find(({ rect: [x0, y0, x1, y1] }) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
}

/** The name of an area by id: a room's name, or "the town". */
export function areaName(areas: AreaDef[] | undefined, id: string | undefined): string {
  return (id && (areas ?? []).find((a) => a.id === id)?.name) || 'the town';
}
