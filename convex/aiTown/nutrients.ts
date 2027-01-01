// The four nutrients (town-0jt.7), and which of them each food carries (CARRIES). A meal covers
// what it carries for COVERS_MS from when it is eaten, however much of it was covered still. What is not covered any more has a condition
// rise (body.ts), one for each nutrient, which falls again at the same speed once it is.
//
// Only in a chapter that began with it (`hasNutrition`, chapter.ts). Everyone has all four covered as it begins, or as they first come into it.
import { Infer, v } from 'convex/values';
import { DAY_MS } from './clock';
import { NUTRITION_CONTRACT, knows } from '../contract';
import { listNames } from './names';

export const NUTRIENTS = ['carbs', 'protein', 'fibre', 'vitamins'] as const;
export type Nutrient = (typeof NUTRIENTS)[number];

/**
 * What everything that is eaten carries, and what it is made of: each thing that is grown, caught or picked carries two, but for the potato,
 * the poorest, and a meal all that goes into it does. Nothing that grows in a garden carries protein. What the merchant brings carries
 * nothing. A new food is a row here too.
 */
const CARRIES: Record<string, readonly Nutrient[]> = {
  potato: ['carbs'],
  wheat: ['carbs', 'fibre'],
  flour: ['carbs', 'fibre'],
  pumpkin: ['fibre', 'vitamins'],
  cabbage: ['fibre', 'vitamins'],
  beans: ['protein', 'fibre'],
  berries: ['fibre', 'vitamins'],
  'raw fish': ['protein', 'vitamins'],
  'gutted fish': ['protein', 'vitamins'],
  'salted fish': ['protein', 'vitamins'],
  'cooked fish': ['protein', 'vitamins'],
  'pickled cabbage': ['fibre', 'vitamins'],
  'baked potato': ['carbs'],
  'pumpkin soup': ['fibre', 'vitamins'],
  'fish stew': ['carbs', 'protein', 'vitamins'],
  'bean hotpot': ['carbs', 'protein', 'fibre', 'vitamins'],
  bread: ['carbs', 'fibre'],
  'fish tacos': ['carbs', 'protein', 'fibre', 'vitamins'],
  'blueberry muffin': ['carbs', 'fibre', 'vitamins'],
  'pumpkin pie': ['carbs', 'fibre', 'vitamins'],
  'rock candy': [],
  lollipop: [],
  chocolate: [],
  'candy cane': [],
  'pot of tea': [],
};
/** What a kind of goods carries; undefined: it is neither food nor made into any. */
export const carriedBy = (kind: string): readonly Nutrient[] | undefined => (Object.hasOwn(CARRIES, kind) ? CARRIES[kind] : undefined);
/** Whether it is food, or made into it, and not a treat: of these a house holds one stack each (stores.ts). */
export const isNourishing = (kind: string) => !!carriedBy(kind)?.length;

/** Game time that a meal covers what it carries. A trial number. */
export const COVERS_MS = 2 * DAY_MS;

// Of each, the game time that it is covered for; below 0, for how long it has not been.
export const coveredValidator = v.object({ carbs: v.number(), protein: v.number(), fibre: v.number(), vitamins: v.number() });
export type Covered = Infer<typeof coveredValidator>;

export const allCovered = (): Covered => ({ carbs: COVERS_MS, protein: COVERS_MS, fibre: COVERS_MS, vitamins: COVERS_MS });
export const isCovered = (covered: Covered, nutrient: Nutrient) => covered[nutrient] > 0;
/** Whether someone has had some of each lately. */
export const wellFed = (covered: Covered | undefined) => !!covered && NUTRIENTS.every((n) => isCovered(covered, n));

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** "carbs and fibre"; "no nutrients", of what carries none. */
export const nutrientsText = (carried: readonly Nutrient[]) => (carried.length ? listNames([...carried]) : 'no nutrients');

/** The same of a kind of goods, beside its name, for a CLI that shows it: "carries carbs and fibre". */
export function carriesTo(contract: string | undefined, kind: string): { carries?: string } {
  const carried = knows(contract, NUTRITION_CONTRACT) ? carriedBy(kind) : undefined;
  return carried ? { carries: nutrientsText(carried) } : {};
}

/** How long someone has gone without: "for less than a day", "for 1 day", "for 3 days". */
const withoutFor = (ms: number) => {
  const days = Math.floor(ms / DAY_MS);
  return days < 1 ? 'for less than a day' : `for ${days === 1 ? '1 day' : `${days} days`}`;
};

/** Where someone stands with each, as they are told it: `without`, of what is not covered, for how long it has not been. */
export type NutrientTold = { nutrient: Nutrient; covered: boolean; without?: string };
export type NutritionTold = { nutrients: NutrientTold[]; text: string };
export function nutritionTold(covered: Covered): NutritionTold {
  const nutrients = NUTRIENTS.map((nutrient): NutrientTold => (isCovered(covered, nutrient) ? { nutrient, covered: true } : { nutrient, covered: false, without: withoutFor(-covered[nutrient]) }));
  const has = nutrients.filter((n) => n.covered).map((n) => n.nutrient);
  const lacks = nutrients.filter((n) => !n.covered);
  const text = [...(has.length ? [`You have had enough ${listNames(has)} lately.`] : []), ...lacks.map(({ nutrient, without }) => `No ${nutrient} ${without}.`)].join(' ');
  return { nutrients, text };
}
