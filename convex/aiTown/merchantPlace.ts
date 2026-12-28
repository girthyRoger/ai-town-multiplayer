// Where the visiting merchant walks and stands (town-3fb.18), on the town's one map: in by the road at the west edge, to the
// grass in front of the public house, beside its door, and out by the road at the east edge. That the map has them so is
// checked in merchantPlace.test.ts, for whoever changes it.
//
// The merchant stands on a cell, and the horse on the two east of it. While they stand there nobody walks on these three.
import type { Point } from '../util/types';
import type { Cells } from './cells';
import type { ThingDef } from './things';
import type { SerializedWorldMap } from './worldMap';

/** What the merchant is called. */
export const MERCHANT_NAME = 'Gideon';
export const MERCHANT = 'merchant';
export const MERCHANT_HORSE = "merchant's horse";
export const MERCHANT_ID = 'merchant';
export const HORSE_ID = "merchant's horse";

/** The cells of the edges of the town that they come in by and leave by, and which way out is. */
export const WAY_IN = { at: { x: 0, y: 21 }, out: -1 } as const;
export const WAY_OUT = { at: { x: 63, y: 18 }, out: 1 } as const;
/** How far past the edge the walk begins and ends, so that the horse is out of the town too. */
export const PAST_EDGE = 3;
/** How many cells behind the merchant the horse walks, on the same way. */
export const HORSE_BEHIND = 1.5;

/** Where the merchant stands, if it is free. */
export const STOP: Point = { x: 31, y: 25 };
/** The cells that the two stand on, the merchant's first. */
export const standOn = ({ x, y }: Point): Cells => [[x, y], [x + 1, y], [x + 2, y]];
type Sized = Pick<SerializedWorldMap, 'height' | 'width' | 'townWidth'>;
/** Whether nothing can be built or tilled on a cell, as it is kept free for the merchant. */
export const isKeptFree = (map: Sized, x: number, y: number) => y === STOP.y && x >= STOP.x && x < STOP.x + 3 && hasPlace(map);
export const KEPT_FOR = 'the place kept free for the merchant';

/** Whether a map has the edges and the place. Another than the town's own has none, and no merchant comes. */
export const hasPlace = ({ height, townWidth, width }: Sized) => height > STOP.y && (townWidth ?? width) === WAY_OUT.at.x + 1;

/** The two as things on the map, while they stand. */
export function thingsStanding(at: Point): ThingDef[] {
  const [here, ...beside] = standOn(at);
  return [{ id: MERCHANT_ID, kind: MERCHANT, cells: [[...here]] }, { id: HORSE_ID, kind: MERCHANT_HORSE, cells: beside.map((c) => [...c]) }];
}

export type Step = { x: number; y: number; /** Which way they face. */ dx: number; dy: number };
/** Where someone is who has walked so many cells of a way; before its first cell, further back in a line. */
export function alongWay(way: ReadonlyArray<readonly number[]>, walked: number): Step {
  const last = way.length - 1;
  const i = Math.max(0, Math.min(Math.floor(walked), last - 1));
  const [[x0, y0], [x1, y1]] = [way[i], way[Math.min(i + 1, last)]];
  const gone = last > 0 ? Math.min(walked, last) - i : 0;
  return { x: x0 + (x1 - x0) * gone, y: y0 + (y1 - y0) * gone, dx: x1 - x0, dy: y1 - y0 };
}
