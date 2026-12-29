// The rocks that can be mined, as data alone, so that anything can read it; the rules of mining are in mining.ts.
import { DAY_MS } from './clock';
import type { Tier } from './tools';

export type Rock = {
  /** The kind of goods that comes out of it, and how many of them. No more than one stack holds. */
  ore: string;
  gives: number;
  /** Game time to mine it, at the speed of bare hands (workSpeed.ts). */
  ms: number;
  /** Game time until it has ore again. */
  backMs: number;
  /** The least that the pickaxe has to be made of. */
  tier: Tier;
};
/** As long as it takes to cut down a tree: 2 town hours. */
const MINE_MS = DAY_MS / 12;
/** By the kind of thing. Iron is the scarcer. Trial numbers. */
export const ROCKS: Record<string, Rock> = {
  'copper rock': { ore: 'copper ore', gives: 4, ms: MINE_MS, backMs: 3 * DAY_MS, tier: 'wooden' },
  'iron rock': { ore: 'iron ore', gives: 3, ms: MINE_MS, backMs: 5 * DAY_MS, tier: 'copper' },
};
