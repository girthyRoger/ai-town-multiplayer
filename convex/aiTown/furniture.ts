// Furniture (epic town-eno): goods of kinds of their own (stacks.ts) that are made (recipeTable.ts), carried and sold as any
// other, and do nothing until they are placed in a building (furnishing.ts), where each is a fitting (fittings.ts) of the same kind.
//
// This is data alone, and imports nothing, so that anything can read it.

/** Sat at once there are chairs at it, and food is set out on it (seating.ts, containers.ts). */
export const TABLE = 'table';

/** What a place in a room is for. A better piece goes to the same kind of place as a plain one. */
export type PlaceFor = 'bed' | 'chest' | 'table' | 'chair' | 'light' | 'decoration';

export type Piece = {
  /** What a player calls it by; the first is how it is told. */
  names: string[];
  /** The cells it covers once it is placed. */
  size: [w: number, h: number];
  goes: PlaceFor;
  /** A better piece than the plain one for its place, which a fine home needs some of (comfort.ts), and which lasts longer (town-eno.28). */
  better?: true;
};

/** By the kind of goods, and of thing, it is. Another is a row here, and its recipe. */
export const FURNITURE: Record<string, Piece> = {
  bed: { names: ['bed', 'beds'], size: [1, 2], goes: 'bed' },
  chest: { names: ['chest', 'chests'], size: [1, 1], goes: 'chest' },
  [TABLE]: { names: [TABLE, 'tables'], size: [2, 1], goes: 'table' },
  chair: { names: ['chair', 'chairs'], size: [1, 1], goes: 'chair' },
  candlestick: { names: ['candlestick', 'candlesticks', 'candle', 'candles'], size: [1, 1], goes: 'light' },
  'potted plant': { names: ['potted plant', 'potted plants', 'plant', 'plants'], size: [1, 1], goes: 'decoration' },
  'iron bed': { names: ['iron bed', 'iron beds'], size: [1, 2], goes: 'bed', better: true },
  'iron chest': { names: ['iron chest', 'iron chests'], size: [1, 1], goes: 'chest', better: true },
  'iron lantern': { names: ['iron lantern', 'iron lanterns', 'lantern', 'lanterns'], size: [1, 1], goes: 'light', better: true },
  'copper hen': { names: ['copper hen', 'copper hens', 'hen', 'hens'], size: [1, 1], goes: 'decoration', better: true },
  'cushioned chair': { names: ['cushioned chair', 'cushioned chairs'], size: [1, 1], goes: 'chair', better: true },
};
/** How many nights with someone asleep in the home a piece lasts until it is worn out (upkeep.ts). Trial numbers. */
export const LASTS = { simple: 20, better: 40 };
/** Those that players were told of, where they stand, before there was furniture to make. */
const KNOWN_BEFORE = ['bed', 'chest'];
export const newPieces = () => Object.keys(FURNITURE).filter((kind) => !KNOWN_BEFORE.includes(kind));
export const isFurniture = (kind: string) => Object.hasOwn(FURNITURE, kind);
export const isBetter = (kind: string) => isFurniture(kind) && !!FURNITURE[kind].better;
const goesTo = (goes: PlaceFor) => (kind: string) => isFurniture(kind) && FURNITURE[kind].goes === goes;
/** A bed of any make, which is slept in and let as every other; and so a chest, which holds as much, and a chair. */
export const isBed = goesTo('bed');
export const isChest = goesTo('chest');
export const isChair = goesTo('chair');
