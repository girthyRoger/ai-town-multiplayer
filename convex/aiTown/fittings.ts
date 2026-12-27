// What is fitted into a building (epics town-beo, town-r1r, town-mzt), at the places its room has for it, or, of a sawmill,
// under its roof. Each is a row of the table `placed` of its own, whose `area` is the building: it is the building's
// owner's, and goes with it.

import { OVEN } from './fires';

/** A place for a fitting: its kind and its top left cell, counted from the top left one of the room, or of the building. */
export type Spot = { kind: string; at: number[] };

export type Fitting = {
  size: [w: number, h: number];
  /** What it is built of, by its building's owner. Absent: it comes with the building. */
  takes?: Record<string, number>;
};
/** Where goods are for sale while their seller is away (town-beo.21). */
export const COUNTER = 'counter';
// Where ore is smelted, metal forged, and logs sawn (recipeTable.ts).
export const FURNACE = 'furnace';
export const ANVIL = 'anvil';
export const SAW_BENCH = 'saw bench';
export const FITTINGS: Record<string, Fitting> = {
  [COUNTER]: { size: [1, 1] },
  [FURNACE]: { size: [1, 1] },
  [ANVIL]: { size: [1, 1] },
  [SAW_BENCH]: { size: [1, 1] },
  millstone: { size: [1, 1] },
  [OVEN]: { size: [1, 1] },
  fireplace: { size: [2, 1] },
  bed: { size: [1, 2], takes: { plank: 6 } },
  chest: { size: [1, 1], takes: { plank: 4, nails: 2 } },
};
