// Every recipe (town-ryd.6, town-8lk.4, town-eno.9), as plain data: what is made, where, of what and in how long. Another is
// a row here, and the goods made one in STACK_KINDS (stacks.ts) and, eaten, one in FOODS (foods.ts). What the oven and the
// fire pit take follows from it (`CONTAINERS`, containers.ts), and so do the commands. The rules are in recipes.ts.
import { FIRE_PIT, OVEN } from './fires';
import type { Make } from './works';
import { BAKED_POTATO, BERRIES, BLUEBERRY_MUFFIN, BREAD, COOKED_FISH, FISH_STEW, FISH_TACOS, PUMPKIN_PIE, PUMPKIN_SOUP, RAW_FISH, WATER } from './stacks';

const FLOUR = 'flour';
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
/** Game time to bake one bread. */
export const LOAF_MS = 20 * SECOND;
/** Game time to cook one fish. */
export const COOK_MS = MINUTE;

/** The books that tell recipes (books.ts), by the word each is bought with. */
export type BookId = 'farming' | 'cooking';
export type Recipe = {
  /** The work it is, and with it the command. */
  doing: Make;
  /** The kind of thing it is made at. One with a fire (fires.ts) has to be lit. */
  at: string;
  /** What is taken for one, and how many of each: out of that thing, where it is put first, or of one kind out of the arms. */
  takes: Record<string, number>;
  from: 'thing' | 'arms';
  /** Game time for one, in a neutral mood (workSpeed.ts). */
  ms: number;
  /** The book that tells it: nothing else in the town does. */
  book: BookId;
};
/** By the kind of goods made. */
export const RECIPES: Record<string, Recipe> = {
  [BREAD]: { doing: 'baking', at: OVEN, takes: { [FLOUR]: 1, [WATER]: 1 }, from: 'thing', ms: LOAF_MS, book: 'cooking' },
  [FISH_TACOS]: { doing: 'baking', at: OVEN, takes: { [FLOUR]: 1, [WATER]: 1, [COOKED_FISH]: 1 }, from: 'thing', ms: MINUTE, book: 'cooking' },
  [BLUEBERRY_MUFFIN]: { doing: 'baking', at: OVEN, takes: { [FLOUR]: 1, [WATER]: 1, [BERRIES]: 1 }, from: 'thing', ms: 3 * MINUTE, book: 'cooking' },
  [PUMPKIN_PIE]: { doing: 'baking', at: OVEN, takes: { [FLOUR]: 1, [WATER]: 1, pumpkin: 1 }, from: 'thing', ms: 5 * MINUTE, book: 'cooking' },
  [COOKED_FISH]: { doing: 'cooking', at: FIRE_PIT, takes: { [RAW_FISH]: 1 }, from: 'arms', ms: COOK_MS, book: 'cooking' },
  [BAKED_POTATO]: { doing: 'cooking', at: FIRE_PIT, takes: { potato: 1 }, from: 'thing', ms: 30 * SECOND, book: 'cooking' },
  [PUMPKIN_SOUP]: { doing: 'cooking', at: FIRE_PIT, takes: { pumpkin: 1, [WATER]: 1 }, from: 'thing', ms: MINUTE, book: 'cooking' },
  [FISH_STEW]: { doing: 'cooking', at: FIRE_PIT, takes: { [COOKED_FISH]: 1, potato: 1, [WATER]: 1 }, from: 'thing', ms: 3 * MINUTE, book: 'cooking' },
};
/** What is made where it is not said: all there was before the others (town-eno.9), and what an older CLI means. */
export const FIRST_MADE = { baking: BREAD, cooking: COOKED_FISH } satisfies Partial<Record<Make, string>>;

/** Of a recipe out of the arms: the one kind it takes, and how many for one. */
export const outOfArms = ({ takes }: Recipe) => Object.entries(takes)[0];
/** The recipes whose goods are put into a kind of thing, by what they make. */
export const madeIn = (container: string) => Object.entries(RECIPES).filter(([, r]) => r.at === container && r.from === 'thing');
