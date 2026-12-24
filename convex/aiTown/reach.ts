// Where a player can use a thing from: next to it, or, for a kind that has a front, in front of it.
//
// The rule here works on plain data, as in stacks.ts, so the engine and the player API (which answers
// before the engine has applied the command) decide in the same way.
import type { Point } from '../util/types';
import type { ThingDef } from './things';

export const STAND = 'stand';

// The kinds used only from in front, the row south of them: the stand has a counter (the user's choice
// of 24 Dec 2026, town-3fb.9). Another is a name here.
const WITH_FRONT = [STAND];
export const hasFront = (kind: string) => WITH_FRONT.includes(kind);

type Placed = Pick<ThingDef, 'kind' | 'cells'>;

/** On or next to (8 neighbours) one of the thing's cells. */
function isBeside(position: Point, { cells }: Placed): boolean {
  const x = Math.round(position.x);
  const y = Math.round(position.y);
  return cells.some(([cx, cy]) => Math.abs(cx - x) <= 1 && Math.abs(cy - y) <= 1);
}

/** Near enough to use the thing: beside it; of a kind with a front, in the row south of it, its corners included. */
export function withinReach(position: Point, thing: Placed): boolean {
  if (!isBeside(position, thing)) return false;
  return !hasFront(thing.kind) || Math.round(position.y) > Math.max(...thing.cells.map(([, y]) => y));
}

/** Beside a thing, but not in front of it, from where alone it is used. */
export const isAtWrongSide = (position: Point, thing: Placed) => isBeside(position, thing) && !withinReach(position, thing);
