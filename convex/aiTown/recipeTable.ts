// Every recipe (town-ryd.6, town-8lk.4, town-eno.9; tools, metal and planks, epics town-p59, town-beo and town-r1r), as plain
// data: what is made, where, of what and in how long. Another is a row here, and the goods made one in STACK_KINDS (stacks.ts) and, eaten, one in FOODS (foods.ts). What the oven, the stove and the
// fire pit take follows from it (`CONTAINERS`, containers.ts), and so do the commands. The rules are in recipes.ts.
import { FIRE_PIT, OVEN, STOVE, worksAs } from './fires';
import { WORKBENCH } from './builds';
import { ANVIL, FURNACE, SAW_BENCH } from './fittings';
import { BAKED_POTATO, BEANS, BEAN_HOTPOT, CABBAGE, SALT, SALTED_FISH, BERRIES, BLUEBERRY_MUFFIN, BREAD, COOKED_FISH, FISH_STEW, FISH_TACOS, GUTTED_FISH, PUMPKIN_PIE, PUMPKIN_SOUP, RAW_FISH, WATER, WOOD } from './stacks';
import { Job, TOOLS, Tier } from './tools';
import type { Make } from './works';

const FLOUR = 'flour';
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
/** Game time to bake one bread. */
export const LOAF_MS = 20 * SECOND;
/** Game time to cook one fish. */
export const COOK_MS = MINUTE;

/** The books that tell recipes (books.ts), by the word each is bought with. */
export type BookId = 'farming' | 'woodcutting' | 'cooking' | 'baking' | 'fishing' | 'tools' | 'building' | 'mining' | 'smithing';
export type Recipe = {
  /** The work it is, and with it the command. */
  doing: Make;
  /** The kind of thing it is made at. One with a fire (fires.ts) has to be lit. Absent: wherever one stands. */
  at?: string;
  /** What is taken for one, and how many of each: out of that thing, where it is put first, or of one kind out of the arms. */
  takes: Record<string, number>;
  /** What does as well in place of a kind it takes, one for one. */
  accepts?: Record<string, string[]>;
  from: 'thing' | 'arms';
  /** The job that a tool on the belt is needed for (tools.ts). Absent: bare hands do. */
  needs?: Job;
  /** How many come of it at once. Absent: one. */
  gives?: number;
  /** Game time for one, in a neutral mood (workSpeed.ts). */
  ms: number;
  /** The book that tells it: nothing else in the town does. */
  book: BookId;
};

/** What tools are made of: a wooden one of wood alone, and one of metal of bars and a handle. Trial numbers. */
const WOOD_FOR_A_TOOL = 2;
const BARS_FOR_A_TOOL = 2;
const smelted = (metal: 'copper' | 'iron'): Recipe =>
  // The wood is what it burns: a furnace's fire is fed by the work (fires.ts). Scrap goes in as ore does.
  ({ doing: 'smelting', at: FURNACE, takes: { [`${metal} ore`]: 1, [WOOD]: 1 }, accepts: { [`${metal} ore`]: [`${metal} scrap`] }, from: 'thing', ms: MINUTE, book: 'smithing' });
const forged = (takes: Record<string, number>, ms: number, gives?: number): Recipe =>
  ({ doing: 'forging', at: ANVIL, takes, from: 'thing', needs: 'hammering', ...(gives ? { gives } : {}), ms, book: 'smithing' });
const toolOf = (tier: Tier): Recipe =>
  tier === 'wooden'
    ? { doing: 'toolmaking', at: WORKBENCH, takes: { [WOOD]: WOOD_FOR_A_TOOL }, from: 'arms', ms: MINUTE, book: 'tools' }
    : forged({ [tier]: BARS_FOR_A_TOOL, [WOOD]: 1 }, 2 * MINUTE);

/** Game time to work one plank, or one bar, into a piece of furniture. A trial number. */
const PLANK_MS = 30 * SECOND;
/** Furniture of wood, out of what is in a workbench (town-eno.24). */
const joined = (takes: Record<string, number>): Recipe =>
  ({ doing: 'woodworking', at: WORKBENCH, takes, from: 'thing', needs: 'hammering', ms: takes.plank * PLANK_MS, book: 'building' });

/** Furniture of metal, at an anvil: the longer, the more goes into it. */
const wrought = (takes: Record<string, number>): Recipe => forged(takes, Object.values(takes).reduce((sum, n) => sum + n, 0) * PLANK_MS);

/** By the kind of goods made. */
export const RECIPES: Record<string, Recipe> = {
  [BREAD]: { doing: 'baking', at: OVEN, takes: { [FLOUR]: 1, [WATER]: 1 }, from: 'thing', ms: LOAF_MS, book: 'baking' },
  [FISH_TACOS]: { doing: 'baking', at: OVEN, takes: { [FLOUR]: 1, [WATER]: 1, [COOKED_FISH]: 1 }, from: 'thing', ms: MINUTE, book: 'baking' },
  [BLUEBERRY_MUFFIN]: { doing: 'baking', at: OVEN, takes: { [FLOUR]: 1, [WATER]: 1, [BERRIES]: 1 }, from: 'thing', ms: 3 * MINUTE, book: 'baking' },
  [PUMPKIN_PIE]: { doing: 'baking', at: OVEN, takes: { [FLOUR]: 1, [WATER]: 1, pumpkin: 1 }, from: 'thing', ms: 5 * MINUTE, book: 'baking' },
  [COOKED_FISH]: { doing: 'cooking', at: FIRE_PIT, takes: { [RAW_FISH]: 1 }, accepts: { [RAW_FISH]: [GUTTED_FISH, SALTED_FISH] }, from: 'arms', ms: COOK_MS, book: 'cooking' },
  [BAKED_POTATO]: { doing: 'cooking', at: FIRE_PIT, takes: { potato: 1 }, from: 'thing', ms: 30 * SECOND, book: 'cooking' },
  // What is held over a flame is roasted at a fire on the ground, and what wants a pot is made at the stove (town-b4k.10).
  [PUMPKIN_SOUP]: { doing: 'cooking', at: STOVE, takes: { pumpkin: 1, [WATER]: 1 }, from: 'thing', ms: MINUTE, book: 'cooking' },
  [FISH_STEW]: { doing: 'cooking', at: STOVE, takes: { [COOKED_FISH]: 1, potato: 1, [WATER]: 1 }, from: 'thing', ms: 3 * MINUTE, book: 'cooking' },
  // All four nutrients in one pot (nutrients.ts), and so more goes into it than into any other.
  [BEAN_HOTPOT]: { doing: 'cooking', at: STOVE, takes: { [BEANS]: 1, potato: 1, [CABBAGE]: 1, [SALT]: 1, [WATER]: 1 }, from: 'thing', ms: 3 * MINUTE, book: 'cooking' },
  [GUTTED_FISH]: { doing: 'gutting', takes: { [RAW_FISH]: 1 }, from: 'arms', needs: 'gutting', ms: 20 * SECOND, book: 'fishing' },
  plank: { doing: 'sawing', at: SAW_BENCH, takes: { [WOOD]: 1 }, from: 'arms', ms: 20 * SECOND, book: 'woodcutting' },
  copper: smelted('copper'),
  iron: smelted('iron'),
  nails: forged({ copper: 1 }, 30 * SECOND, 5),
  'copper blade': forged({ copper: 3 }, 2 * MINUTE),
  bed: joined({ plank: 6 }),
  chest: joined({ plank: 4, nails: 2 }),
  table: joined({ plank: 4 }),
  chair: joined({ plank: 2 }),
  'potted plant': joined({ plank: 1, [BERRIES]: 3 }),
  candlestick: wrought({ copper: 2 }),
  'iron bed': wrought({ plank: 4, iron: 3 }),
  'iron chest': wrought({ plank: 4, iron: 2 }),
  'iron lantern': wrought({ iron: 2, copper: 1 }),
  'copper hen': wrought({ copper: 3 }),
  'cushioned chair': joined({ plank: 2, wheat: 5 }),
  ...Object.fromEntries(Object.entries(TOOLS).map(([kind, { tier }]) => [kind, toolOf(tier)])),
};
/** What is made where it is not said: all there was before the others (town-eno.9), and what an older CLI means. */
export const FIRST_MADE = { baking: BREAD, cooking: COOKED_FISH } satisfies Partial<Record<Make, string>>;

/** Of a recipe out of the arms: the one kind it takes, and how many for one. */
export const outOfArms = ({ takes }: Recipe) => Object.entries(takes)[0];
/** The recipes whose goods are put into a kind of thing, by what they make. */
export const madeIn = (container: string) => Object.entries(RECIPES).filter(([, r]) => r.at === worksAs(container) && r.from === 'thing');
