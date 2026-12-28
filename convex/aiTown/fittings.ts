// What is fitted into a building (epics town-beo, town-r1r, town-mzt), at the places its room has for it, or, of a sawmill,
// under its roof. Each is a row of the table `placed` of its own, whose `area` is the building: it is the building's
// owner's, and goes with it.

import { FIREPLACE, OVEN } from './fires';
import { FURNITURE, PlaceFor } from './furniture';

/**
 * A place for a fitting: the kind of what comes with the building, or what furniture it is for (`PlaceFor`), and its top left cell,
 * counted from the top left one of the room, or of the building. `faces`: the way that a chair is turned there, to its table.
 */
export type Spot = { kind: string; at: number[]; faces?: Faces };
export type Faces = 'up' | 'down' | 'left' | 'right';

export type Fitting = {
  /** What a player calls it by. */
  names: string[];
  size: [w: number, h: number];
  /** Of furniture, which its building's owner places there: what it goes to. Absent: it comes with the building. */
  goes?: PlaceFor;
  /** What a site for one is built of, of those begun before furniture was made and placed (town-eno.24): none is begun any more. */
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
export { FIREPLACE };
export const FITTINGS: Record<string, Fitting> = {
  [COUNTER]: { names: [COUNTER, 'counters'], size: [1, 1] },
  [FURNACE]: { names: [FURNACE, 'furnaces'], size: [1, 1] },
  [ANVIL]: { names: [ANVIL, 'anvils'], size: [1, 1] },
  [SAW_BENCH]: { names: [SAW_BENCH, 'saw benches', 'sawbench', 'saw'], size: [1, 1] },
  [MILLSTONE]: { names: [MILLSTONE, 'millstones'], size: [1, 1] },
  [OVEN]: { names: [OVEN, 'ovens'], size: [1, 1] },
  [FIREPLACE]: { names: [FIREPLACE, 'fireplaces', 'hearth', 'hearths'], size: [2, 1] },
  ...FURNITURE,
  bed: { ...FURNITURE.bed, takes: { plank: 6 } },
  chest: { ...FURNITURE.chest, takes: { plank: 4, nails: 2 } },
};
