// Every recipe (town-ryd.6, town-8lk.4, town-eno.9), as plain data: what is made, where, of what and in how long. Another is
// a row here, and the goods made one in STACK_KINDS (stacks.ts) and, eaten, one in FOODS (foods.ts). What the oven and the
// fire pit take follows from it (`CONTAINERS`, containers.ts), and so do the commands. The rules are in recipes.ts.
import { FIRE_PIT, OVEN } from './fires';
import { BAKED_POTATO, BERRIES, BLUEBERRY_MUFFIN, BREAD, COOKED_FISH, FISH_STEW, FISH_TACOS, PUMPKIN_PIE, PUMPKIN_SOUP, RAW_FISH, WATER } from './stacks';

const FLOUR = 'flour';
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
/** Game time to bake one bread. */
export const LOAF_MS = 20 * SECOND;
/** Game time to cook one fish. */
export const COOK_MS = MINUTE;

export type Recipe = {
  /** The work it is, and with it the command: bake, or cook. */
  doing: 'baking' | 'cooking';
  /** The kind of thing it is made at. One with a fire (fires.ts) has to be lit. */
  at: string;
  /** What one takes, one of each: out of that thing, where it is put first, or one kind out of the arms. */
  takes: string[];
  from: 'thing' | 'arms';
  /** Game time for one, in a neutral mood (workSpeed.ts). */
  ms: number;
};
/** By the kind of goods made. */
export const RECIPES: Record<string, Recipe> = {
  [BREAD]: { doing: 'baking', at: OVEN, takes: [FLOUR, WATER], from: 'thing', ms: LOAF_MS },
  [FISH_TACOS]: { doing: 'baking', at: OVEN, takes: [FLOUR, WATER, COOKED_FISH], from: 'thing', ms: MINUTE },
  [BLUEBERRY_MUFFIN]: { doing: 'baking', at: OVEN, takes: [FLOUR, WATER, BERRIES], from: 'thing', ms: 3 * MINUTE },
  [PUMPKIN_PIE]: { doing: 'baking', at: OVEN, takes: [FLOUR, WATER, 'pumpkin'], from: 'thing', ms: 5 * MINUTE },
  [COOKED_FISH]: { doing: 'cooking', at: FIRE_PIT, takes: [RAW_FISH], from: 'arms', ms: COOK_MS },
  [BAKED_POTATO]: { doing: 'cooking', at: FIRE_PIT, takes: ['potato'], from: 'thing', ms: 30 * SECOND },
  [PUMPKIN_SOUP]: { doing: 'cooking', at: FIRE_PIT, takes: ['pumpkin', WATER], from: 'thing', ms: MINUTE },
  [FISH_STEW]: { doing: 'cooking', at: FIRE_PIT, takes: [COOKED_FISH, 'potato', WATER], from: 'thing', ms: 3 * MINUTE },
};
/** What is made where it is not said: all there was before the others (town-eno.9), and what an older CLI means. */
export const FIRST_MADE: Record<Recipe['doing'], string> = { baking: BREAD, cooking: COOKED_FISH };

/** The recipes whose goods are put into a kind of thing, by what they make. */
export const madeIn = (container: string) => Object.entries(RECIPES).filter(([, r]) => r.at === container && r.from === 'thing');
