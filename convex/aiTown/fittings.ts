// What is fitted into a building (epics town-beo, town-r1r, town-mzt), at the places its room has for it, or, of a sawmill,
// under its roof. Each is a row of the table `placed` of its own, whose `area` is the building: it is the building's
// owner's, and goes with it.

import { OVEN } from './fires';

/** A place for a fitting: its kind and its top left cell, counted from the top left one of the room, or of the building. */
export type Spot = { kind: string; at: number[] };

export type Fitting = {
  /** What a player calls it by. */
  names: string[];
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
// Where wheat is ground, in a mill of a character's own; and the fire of a house.
export const MILLSTONE = 'millstone';
export const FIREPLACE = 'fireplace';
export const FITTINGS: Record<string, Fitting> = {
  [COUNTER]: { names: [COUNTER, 'counters'], size: [1, 1] },
  [FURNACE]: { names: [FURNACE, 'furnaces'], size: [1, 1] },
  [ANVIL]: { names: [ANVIL, 'anvils'], size: [1, 1] },
  [SAW_BENCH]: { names: [SAW_BENCH, 'saw benches', 'sawbench', 'saw'], size: [1, 1] },
  [MILLSTONE]: { names: [MILLSTONE, 'millstones'], size: [1, 1] },
  [OVEN]: { names: [OVEN, 'ovens'], size: [1, 1] },
  [FIREPLACE]: { names: [FIREPLACE, 'fireplaces', 'hearth', 'hearths'], size: [2, 1] },
  bed: { names: ['bed', 'beds'], size: [1, 2], takes: { plank: 6 } },
  chest: { names: ['chest', 'chests'], size: [1, 1], takes: { plank: 4, nails: 2 } },
};
