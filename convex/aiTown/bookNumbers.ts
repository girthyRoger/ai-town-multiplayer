// The numbers of trades that are still being built (epics town-b4k, town-beo, town-r1r): what the books want to know of
// them. A book says a thing only once its number is here, so none tells one that is made up. Each lane adds its line below,
// out of its own table, and takes its name out of `STILL_TO_COME` in books.test.ts; the books need no other change.
import { LAPSES_AFTER, PIECE_ENERGY, PIECE_MS, piecesOf } from './building';
import { ROCKS } from './rocks';
import type { Tier } from './tools';
import { WEARS, repairs, unusedMs } from './upkeep';

/** How something is raised (town-beo.4). */
export type Raising = {
  /** Game time to work one piece in, with a mallet, or with bare hands where they will do. */
  pieceMs: number;
  /** What a piece costs, in points of energy. */
  pieceEnergy: number;
  /** The pieces of work in a kind of building, or in what is fitted into one; 0: not known. */
  piecesOf: (kind: string) => number;
  /** Game time after which a site that nobody cares for is gone, and a campfire that has not burned. */
  lapsesAfterMs: number;
};
/** What comes out of a rock (town-beo.6, town-r1r.5). */
export type Rock = {
  ore: string;
  gives: number;
  /** Game time to mine it, with bare hands' speed. */
  ms: number;
  /** Game time until it can be mined again. */
  backMs: number;
  /** The least that the pickaxe has to be made of. */
  tier: Tier;
};
/** What becomes of what stands (town-beo.5). */
export type Upkeep = {
  /** By kind: what it takes to repair one that is worn out. */
  repairs: Record<string, Record<string, number>>;
  /** How much one thing made there wears what it is made at, and a day of use a building, in percent. */
  wears: { make: number; day: number };
  /** By kind of what is built: game time without use after which anyone may take it down. */
  unusedMs: Record<string, number>;
};

// Each a function, asked as a book is read: a module can be read here before the one that its numbers are in.
export const NUMBERS: {
  raising?: () => Raising;
  /** By kind of rock: "copper rock". */
  rocks?: () => Record<string, Rock>;
  upkeep?: () => Upkeep;
  /** Whether a hard winter stops fishing and all that grows, as it is built (town-eno.39). Absent: it does not yet, and no book says so. */
  winter?: () => boolean;
} = {
  raising: () => ({ pieceMs: PIECE_MS, pieceEnergy: PIECE_ENERGY, piecesOf, lapsesAfterMs: LAPSES_AFTER }),
  rocks: () => ROCKS,
  upkeep: () => ({ repairs: Object.fromEntries(Object.entries(repairs()).map(([kind, { takes }]) => [kind, takes])), wears: WEARS, unusedMs: unusedMs() }),
};
