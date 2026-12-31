// How far someone who can hardly walk gets (body.ts).
import { manhattanDistance } from '../util/geometry';
import type { Point } from '../util/types';
import { isLame } from './body';
import type { SerializedPlayer } from './player';
import { DOOR } from './things';
import type { SerializedWorldMap } from './worldMap';

/** Whether someone who can hardly walk (body.ts) wants to go farther than the nearest building: its door, or what is no farther off. In a room they get about. */
export function isTooFar({ things }: Pick<SerializedWorldMap, 'things'>, who: Pick<SerializedPlayer, 'body' | 'position' | 'inside'>, to: Point): boolean {
  if (who.inside !== undefined || !isLame(who)) return false;
  const doors = (things ?? []).filter((t) => t.kind === DOOR && t.area === undefined).flatMap((t) => t.cells.map(([x, y]) => manhattanDistance(who.position, { x, y })));
  return manhattanDistance(who.position, to) > Math.max(2, Math.min(...doors));
}
