// Where a player can use a thing from: next to it, or, for a kind that has a front, in front of it, or, for a kind
// that is stood on, on one of its cells.
//
// The rule here works on plain data, as in stacks.ts, so the engine and the player API (which answers
// before the engine has applied the command) decide in the same way.
import type { Point } from '../util/types';
import type { ThingDef } from './things';

export const STAND = 'stand';
export const FISHING_SPOT = 'fishing spot';
// A tree is cut from beside the cells it stands on (town-8lk.2, trees.ts), any of the 8 around each.
export const TREE = 'tree';
/** What a felled tree is told as. */
export const STUMP = 'stump';

// The kinds used only from in front, the row south of them: the stand has a counter (the user's choice
// of 24 Dec 2026, town-3fb.9). Another is a name here.
const WITH_FRONT = [STAND];
export const hasFront = (kind: string) => WITH_FRONT.includes(kind);
// The kinds used only by standing on them: a fishing spot is ground at the water's edge, and blocks nothing
// (town-8lk.1).
const STOOD_ON = [FISHING_SPOT];
export const isStoodOn = (kind: string) => STOOD_ON.includes(kind);

type Placed = Pick<ThingDef, 'kind' | 'cells'>;

/** On or next to (8 neighbours) one of the thing's cells. */
function isBeside(position: Point, { cells }: Placed): boolean {
  const x = Math.round(position.x);
  const y = Math.round(position.y);
  return cells.some(([cx, cy]) => Math.abs(cx - x) <= 1 && Math.abs(cy - y) <= 1);
}

/** Near enough to use the thing: beside it; of a kind with a front, in the row south of it, its corners included; of a kind stood on, on it. */
export function withinReach(position: Point, thing: Placed): boolean {
  if (isStoodOn(thing.kind)) return thing.cells.some(([x, y]) => x === Math.round(position.x) && y === Math.round(position.y));
  if (!isBeside(position, thing)) return false;
  return !hasFront(thing.kind) || Math.round(position.y) > Math.max(...thing.cells.map(([, y]) => y));
}

/** Beside a thing, but not where alone it is used from: in front of it, or on it. */
export const isAtWrongSide = (position: Point, thing: Placed) => isBeside(position, thing) && !withinReach(position, thing);
