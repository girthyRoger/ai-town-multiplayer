// What a player can use a thing from: being next to it, or, for a thing with a front, in front of it.
import type { Point } from '../util/types';
import type { ThingDef } from './things';
import { STAND } from './buyers';

/** Used only from the row south of it (the user's choice of 24 Dec 2026): the stand has a counter. */
export const hasFront = (kind: string) => kind === STAND;

/** On or next to (8 neighbours) one of the thing's cells; for one with a front, only south of it. */
export function withinReach(position: Point, { kind, cells }: Pick<ThingDef, 'kind' | 'cells'>): boolean {
  const x = Math.round(position.x);
  const y = Math.round(position.y);
  return cells.some(([cx, cy]) => Math.abs(cx - x) <= 1 && (hasFront(kind) ? y - cy === 1 : Math.abs(cy - y) <= 1));
}
