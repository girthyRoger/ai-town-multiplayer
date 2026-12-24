// For tests only: an oven that is ready but for what is in it, as the tests of baking start from.
import type { ThingState } from './things';

export const OVEN_1 = { id: 'oven:1', kind: 'oven', cells: [[10, 6]] };
/** The state of an oven one can bake at, with this flour and water in it. */
export const readyOven = (held: { flour?: number; water?: number }): ThingState => ({ id: OVEN_1.id, ...held });
