// Tools (epic town-p59, and of metal town-beo and town-r1r): goods of kinds of their own (stacks.ts), one of which makes
// one job faster while it is on its owner's belt, and wears with every use of it. What the belt does is in belt.ts; what
// each is made of is its recipe (recipeTable.ts).
//
// This is data alone, and imports nothing but the contracts, so that anything can read it.
import { SAWMILL_CONTRACT, SMITHY_CONTRACT, TOOLS_CONTRACT } from '../contract';

/** What tools are for. Mining, hammering and gutting can't be done without one. */
export type Job = 'felling' | 'tilling' | 'fishing' | 'watering' | 'mining' | 'hammering' | 'gutting';
/** What tools are made of, and how many times as fast as bare hands each is. Trial numbers. */
export const TIERS = { wooden: { speed: 1.25 }, copper: { speed: 1.5 }, iron: { speed: 2 } };
export type Tier = keyof typeof TIERS;

export type Tool = {
  job: Job;
  tier: Tier;
  /** How much of it one use wears, in percent. */
  wears: number;
  /** What is left of it as it breaks; absent: nothing. */
  scrap?: { kind: string; count: number };
  /** Of a watering can: how many cells it waters with one bucket. */
  holds?: number;
  /** The first contract that is told of it. */
  since: string;
};

/** How much one use wears a tool, in percent: a tree or a rock, a cell or a catch or a fish, a piece hammered. Trial numbers. */
const WEARS: Record<Job, number> = { felling: 2, mining: 2, tilling: 1, fishing: 1, watering: 1, gutting: 1, hammering: 0.5 };
/** How many cells a bucket waters by hand. A placeholder for the playtest to tune (town-ryd.9). */
export const BUCKET_WATERS = 5;
/** How many cells a watering can waters with one bucket. Trial numbers. */
const COPPER_CAN = 10;
const IRON_CAN = 15;

const tool = (job: Job, tier: Tier, since: string): Tool => ({ job, tier, wears: WEARS[job], since });
/** Every tool of a metal. Broken, it leaves half of the two bars that went into it. */
const ofMetal = (tier: 'copper' | 'iron', since: string, holds: number): Record<string, Tool> => {
  const made = (job: Job): Tool => ({ ...tool(job, tier, since), scrap: { kind: `${tier} scrap`, count: 1 } });
  return {
    [`${tier} axe`]: made('felling'),
    [`${tier} hoe`]: made('tilling'),
    [`${tier} rod`]: made('fishing'),
    [`${tier} pickaxe`]: made('mining'),
    [`${tier} hammer`]: made('hammering'),
    [`${tier} watering can`]: { ...made('watering'), holds },
    [`${tier} knife`]: made('gutting'),
  };
};

/** By the kind of goods it is. Another is a row here, and its recipe. */
export const TOOLS: Record<string, Tool> = {
  'wooden axe': tool('felling', 'wooden', TOOLS_CONTRACT),
  'wooden hoe': tool('tilling', 'wooden', TOOLS_CONTRACT),
  'wooden rod': tool('fishing', 'wooden', TOOLS_CONTRACT),
  // The hammer and the pickaxe of wood come with what they are for: raising buildings, and copper.
  mallet: tool('hammering', 'wooden', SMITHY_CONTRACT),
  'wooden pickaxe': tool('mining', 'wooden', SMITHY_CONTRACT),
  ...ofMetal('copper', SMITHY_CONTRACT, COPPER_CAN),
  ...ofMetal('iron', SAWMILL_CONTRACT, IRON_CAN),
};
export const isTool = (kind: string) => Object.hasOwn(TOOLS, kind);
