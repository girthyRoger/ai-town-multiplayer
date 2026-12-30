// How much work there is in things, all in (town-p59.23): from the tree, the field, the rock or the water to the thing in the
// arms, with the slowest tool that each step can be done with, and bare hands where they do. The books tell by it how long a
// thing takes one alone, and how long with people of the trades it goes through. Everything comes of the game's own tables.
import { CHOP_MS, YIELD } from './chopping';
import { DAY_MS } from './clock';
import { MILL_MS } from './crafting';
import { REAP_MS, SOW_MS, WATER_MS } from './fieldWork';
import { CATCH } from './fishing';
import { TRADE_SPEED } from './practice';
import { RECIPES } from './recipeTable';
import { ROCKS } from './rocks';
import { CROPS } from './soil';
import { RAW_FISH, WOOD } from './stacks';
import { Job, TIERS, TOOLS } from './tools';
import { MEALS_A_DAY, WINTER_DAYS } from './winter';
import { Trade, WORKS, WorkKind } from './works';

/** How many times as fast as bare hands the slowest tool for a job is. */
export const leastSpeed = (job: Job) => Math.min(...Object.values(TOOLS).filter((tool) => tool.job === job).map(({ tier }) => TIERS[tier].speed));
/** Game time to make one by its recipe, with the slowest tool that does. */
export const makingMs = (makes: string) => RECIPES[makes].ms / (RECIPES[makes].needs ? leastSpeed(RECIPES[makes].needs!) : 1);

/** Sown in a square field so many cells wide, or in one row of as many: how many it gives. */
export const FIELD = 5;
export function harvest(crop: string, wide = FIELD, high = FIELD): number {
  let count = 0;
  for (let x = 0; x < wide; x++) for (let y = 0; y < high; y++) count += CROPS[crop].yields([x > 0, x < wide - 1, y > 0, y < high - 1].filter(Boolean).length);
  return count;
}
/**
 * How many cells of a crop feed one person, of which each makes a meal: `always`, with each cell sown again as it is harvested,
 * and `winter`, out of one harvest for the whole of a hard winter, in which nothing grows.
 */
export function cellsFor(crop: string): { always: number; winter: number } {
  const perCell = harvest(crop) / FIELD ** 2;
  return { always: Math.ceil((MEALS_A_DAY * (CROPS[crop].ripensMs / DAY_MS)) / perCell), winter: Math.ceil((MEALS_A_DAY * WINTER_DAYS) / perCell) };
}
/** How many times a crop is watered until it is ripe. */
export const waterings = (crop: string) => Math.ceil(CROPS[crop].ripensMs / CROPS[crop].waterLastsMs);

/**
 * Game time of the work in one of a kind, with all that goes into it. `helped`: the trades that someone has who does their part
 * of it. What is only picked up or drawn, as berries and water are, is counted as none, and so is the walking.
 */
export function workIn(kind: string, helped: Trade[] = []): number {
  const at = (work: WorkKind, ms: number) => (helped.includes(WORKS[work].trade) ? ms / TRADE_SPEED : ms);
  if (kind === WOOD) return at('chopping', CHOP_MS / ((YIELD.least + YIELD.most) / 2));
  if (kind === RAW_FISH) return at('fishing', CATCH.mean);
  if (kind === 'flour') return workIn('wheat', helped) + at('milling', MILL_MS);
  if (CROPS[kind]) return (at('planting', SOW_MS) + at('watering', waterings(kind) * WATER_MS) + at('harvesting', REAP_MS)) / (harvest(kind) / FIELD ** 2);
  const rock = Object.values(ROCKS).find(({ ore }) => ore === kind);
  if (rock) return at('mining', rock.ms / TIERS[rock.tier].speed / rock.gives);
  const recipe = RECIPES[kind];
  if (!recipe) return 0;
  return (workInAll(recipe.takes, helped) + at(recipe.doing, makingMs(kind))) / (recipe.gives ?? 1);
}
export const workInAll = (takes: Record<string, number>, helped?: Trade[]) => Object.entries(takes).reduce((sum, [kind, count]) => sum + count * workIn(kind, helped), 0);
