// What players build out in the town (epics town-b4k, town-p59, town-beo, town-r1r, town-mzt): a row for each kind. Where
// one would fit is in ground.ts, and how it is joined to the map in mapNow.ts. What is fitted into a building is in
// fittings.ts.

import { upstairsOf } from './areas';
import type { Cells } from './cells';
import { FITTINGS, COUNTER, SAW_BENCH, Spot } from './fittings';
import { FIRE_PIT } from './fires';
import { PICKLING_BARREL, SALTING_BARREL } from './curing';
import { aThing } from './names';
import type { Placed } from './placed';
import { LAYOUTS, Layout, LayoutId, slotCorner } from './rooms';
import { WOOD } from './stacks';

export type Build = {
  /** What a player calls it by; the first is how it is told. */
  names: string[];
  /** The cells of its picture, the roof included. */
  size: [w: number, h: number];
  /** Row by row, which of them it closes (`#`) once it stands. Absent: all. */
  closes?: string[];
  /** What it is built of. */
  takes: Record<string, number>;
  /** What it is built with. Absent: bare hands. */
  tool?: 'hammer';
  /** Whether it is its builder's own. Absent: nobody's. */
  owned?: true;
  /** Of a building, which is a named place: its tile class (data/tileClasses.ts), which says how tall it is. */
  classId?: string;
  /** The columns of its door, in its bottom row. */
  door?: number[];
  /** Its room's layout. Absent: it has none that can be entered. */
  room?: LayoutId;
  /** The layout of the floor above it, which the stairs in the room lead to (town-1cf.1). Absent: it has one floor. */
  upper?: LayoutId;
  /** The places for its fittings, of a building without a room. */
  spots?: Spot[];
};

const HOUSE = 'structure.house';
export const WORKBENCH = 'workbench';
/** What one sleeps on before there is a house, and what goes over it (shelter.ts). */
export const STRAW_BED = 'straw bed';
export const LEAN_TO = 'lean-to';
/** Where something is being built, as a thing: ground that is held, and can be walked across. */
export const BUILDING_SITE = 'building site';
export const BUILDS: Record<string, Build> = {
  [FIRE_PIT]: { names: ['campfire', FIRE_PIT], size: [1, 1], takes: { [WOOD]: 3 } },
  [WORKBENCH]: { names: [WORKBENCH, 'bench'], size: [1, 1], takes: { [WOOD]: 10 }, owned: true },
  // As long as someone lies on the ground. A lean-to stands on the very cells of the straw bed that it goes over; its roof is drawn over those behind it.
  [STRAW_BED]: { names: [STRAW_BED, 'straw beds', 'straw', 'bed of straw'], size: [2, 1], takes: { wheat: 5 }, owned: true },
  [LEAN_TO]: { names: [LEAN_TO, 'lean-tos', 'lean to', 'leanto', 'shelter'], size: [2, 1], takes: { [WOOD]: 20 }, owned: true },
  // Where salt keeps fish and cabbage through a winter (curing.ts). Trial numbers.
  [SALTING_BARREL]: { names: [SALTING_BARREL, 'salting barrels', 'fish barrel'], size: [1, 1], takes: { plank: 3 }, owned: true },
  [PICKLING_BARREL]: { names: [PICKLING_BARREL, 'pickling barrels', 'pickle barrel'], size: [1, 1], takes: { plank: 3 }, owned: true },
  smithy: { names: ['smithy', 'forge'], size: [5, 6], takes: { [WOOD]: 60 }, tool: 'hammer', owned: true, classId: HOUSE, door: [1, 2], room: 'smithyRoom', upper: 'upperRoom' },
  sawmill: {
    names: ['sawmill'], size: [4, 4], takes: { [WOOD]: 40, 'copper blade': 1 }, tool: 'hammer', owned: true, classId: HOUSE,
    spots: [{ kind: COUNTER, at: [1, 3] }, { kind: SAW_BENCH, at: [2, 3] }],
  },
  mill: {
    names: ['mill'], size: [5, 7], takes: { plank: 90, nails: 20 }, tool: 'hammer', owned: true, classId: 'structure.windmill', door: [2], room: 'millRoom', upper: 'upperRoom',
    closes: ['.....', '.....', '.###.', '.###.', '.###.', '.###.', '.###.'],
  },
  bakery: { names: ['bakery'], size: [5, 6], takes: { plank: 90, nails: 20 }, tool: 'hammer', owned: true, classId: HOUSE, door: [1, 2], room: 'bakeryRoom', upper: 'upperRoom' },
  house: {
    names: ['house'], size: [5, 7], takes: { plank: 30, nails: 5 }, tool: 'hammer', owned: true, classId: HOUSE, door: [3], room: 'houseRoom',
    closes: ['.###.', '#####', '#####', '#####', '#####', '#####', '..##.'],
  },
};
export const isBuild = (kind: string) => Object.hasOwn(BUILDS, kind);

/** What someone is told who was moved off its ground as it was put up, or put out of it as it was taken down. */
export const MOVED_ASIDE = {
  putUp: 'Something was put up where you were, and you were moved to the nearest free ground.',
  merchantStops: 'Gideon the merchant and the horse stopped where you were, and you were moved to the nearest free ground.',
  takenDown: 'The building you were in was taken down. You are in front of where it stood.',
};

/** What someone is told whose building stands, or who worked on it as it was finished. */
export const builtText = (kind: string, mine: boolean) => `${mine ? 'Your' : 'The'} ${(BUILDS[kind] ?? FITTINGS[kind]).names[0]} is finished, and ${kind === STRAW_BED ? 'can be slept on' : 'stands'}.`;

// What becomes of what a player built, and nobody used or worked on for too long (town-b4k.11).
const LAPSED = {
  gone: (is: string) => `Nobody worked on your building site (${aThing(is)}) for too long, and the ground is free again. What was brought lies there.`,
  anyones: (is: string) => `Nobody used your ${is} for too long, and anyone may take it down now.`,
  abandoned: (is: string) => `Nobody used your ${is} for too long. It is abandoned: what is in it is for anyone, and anyone may take it down.`,
  // Straw that was slept on until nothing was left of it (shelter.ts): by itself, or in a lean-to.
  wornOut: (is: string) => `Your ${is} is worn out, and nothing is left of it.`,
  strawGone: () => 'The straw in your lean-to is worn out, and nothing is left of it. The lean-to stands, and new straw can be laid in it.',
  // By another, after either of the two before that.
  pulledDown: (is: string) => `Somebody took down the ${is} that you had left unused for too long.`,
};
export type Lapsed = keyof typeof LAPSED;
/** What the one who built it is told. `coins`: those that they had set aside at its counter. */
export const lapsedText = (kind: string, now: Lapsed, { coins }: { coins?: number } = {}) =>
  `${LAPSED[now]((BUILDS[kind] ?? FITTINGS[kind]).names[0])}${coins ? ' The coins that you had set aside at its counter are yours again.' : ''}`;

type At = { kind: string; x: number; y: number };

/** Every cell of something built, or fitted, with its top left cell there. */
export function footprint({ kind, x, y }: At): Cells {
  const [w, h] = (BUILDS[kind] ?? FITTINGS[kind]).size;
  return Array.from({ length: w * h }, (_, i) => [x + (i % w), y + Math.floor(i / w)]);
}

/** Those of them that nobody can stand on once it is there. */
export function closedBy(thing: At): Cells {
  const closes = BUILDS[thing.kind]?.closes;
  return closes ? footprint(thing).filter(([x, y]) => closes[y - thing.y][x - thing.x] === '#') : footprint(thing);
}

/** The places for the fittings that come with a kind of building; in a house, those for furniture too. */
export function spotsOf(kind: string): Spot[] {
  const { room, spots = [] } = BUILDS[kind];
  return room ? LAYOUTS[room].spots : spots;
}

/** The places in the home of a kind of building: on the floor above, of one that has it (town-1cf.2). None: it is no home. */
export function homeSpotsOf(kind: string): Spot[] {
  const { upper } = BUILDS[kind];
  const spots = upper ? LAYOUTS[upper].spots : spotsOf(kind);
  return spots.some((spot) => spot.kind === 'bed') ? spots : [];
}

/** A floor of a building that stands: its area, and the slot of its room. */
export type Floor = { area: string; slot: number; layout: Layout };
/** Its floors, the ground floor first; none, of what has no room. */
export function floorsOf({ id, kind, room, upper }: Pick<Placed, 'id' | 'kind' | 'room' | 'upper'>): Floor[] {
  const { room: below, upper: above } = BUILDS[kind] ?? {};
  if (!below || room === undefined) return [];
  return [{ area: id, slot: room, layout: LAYOUTS[below] }, ...(above && upper !== undefined ? [{ area: upstairsOf(id), slot: upper, layout: LAYOUTS[above] }] : [])];
}
/** The floor of a building that a cell of the grid is on. */
export const floorAt = (building: Placed, { x, y }: { x: number; y: number }): Floor | undefined =>
  floorsOf(building).find(({ slot, layout: { w, h } }) => {
    const corner = slotCorner(slot);
    return x >= corner.x && x < corner.x + w && y >= corner.y && y < corner.y + h;
  });

/** Where one places furniture, as players are told it. */
export const IN_YOUR_HOME = 'in a house of yours, or upstairs in a smithy, bakery or mill of yours,';
