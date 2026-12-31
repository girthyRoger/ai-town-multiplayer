// That a refusal gives no recipe away (town-p59.9): what a thing is made or built of is for its book to tell, so why a
// command is refused names no amount of it. For the tests of every lane that refuses something:
//
//   expect(refusalsGivingAway((plan) => workRefusal(plan, …), { site: … })).toEqual([]);   every reason of a function that words them
//   expect(recipeAmountsIn(text)).toEqual([]);                                              one text
import { BUILDS } from './builds';
import { FITTINGS } from './fittings';
import { RECIPES } from './recipeTable';
import { isShelter } from './shelter';
import { some } from './stacks';

const IN_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/**
 * The amounts in a text that something is made or built of: "2 wood, of wooden axe". `held`: how many of anything the text
 * may tell the reader that they have; choose HELD, and it is no amount of any recipe.
 */
export function recipeAmountsIn(text: string, { held }: { held?: number } = {}): string[] {
  const costs = [RECIPES, BUILDS, FITTINGS].flatMap((table) => Object.entries(table as Record<string, { takes?: Record<string, number> }>));
  // What rough shelter takes is told for nothing (town-4rn.22), also where something else takes as much.
  const isTold = (kind: string, count: number) => costs.some(([makes, { takes = {} }]) => isShelter(makes) && takes[kind] === count);
  return costs.filter(([makes]) => !isShelter(makes)).flatMap(([makes, { takes = {} }]) =>
    Object.entries(takes).flatMap(([kind, count]) => {
      const number = [`${count}`, ...(IN_WORDS[count] ? [IN_WORDS[count]] : [])].join('|');
      const amount = new RegExp(`(?<![\\w.])(${number}) (more |of the )?(${kind}|${some(kind)})\\b`, 'i');
      return count !== held && !isTold(kind, count) && amount.test(text) ? [`${count} ${kind}, of ${makes}`] : [];
    }),
  );
}

/** How many of a thing someone holds in these tests: as many as nothing takes. */
export const HELD = 7;
const holding = { kind: 'wood', count: HELD };
/** All that a plan that is refused may say beside why. */
export const PLAN = {
  holding, there: holding, stack: holding, belt: [{ kind: 'mallet' }], tool: 'mallet', what: 'wheat', kind: 'windmill', kinds: ['stand'], items: [holding],
  why: 'You are too weak for that.', store: 'chest', into: 'oven', by: 'p:2', price: 2, coins: 1, owner: { name: 'Rosa' }, field: {}, passed: [{ where: '(1, 2)', why: 'indoors' }], last: [63, 63], box: 'here',
};
/** Every reason that a function has a sentence for, by its own `case`s. */
const reasonsOf = (refusal: (...args: never[]) => string) => [...new Set([...refusal.toString().matchAll(/case ['"](\w+)['"]/g)].map(([, reason]) => reason))];

/** What a function that words refusals says for each reason it knows. `more`: of its plans, what PLAN has not, or of the one for a reason. */
export function refusalTexts(refusal: (plan: any, ...rest: any[]) => string, { more = {}, rest = [] }: { more?: object | ((reason: string) => object); rest?: unknown[] } = {}): Record<string, string> {
  const reasons = reasonsOf(refusal);
  if (!reasons.length) throw new Error(`${refusal.name} has no reasons of its own: ask of the function that words them`);
  return Object.fromEntries(reasons.map((reason) => [reason, refusal({ ...PLAN, ...(typeof more === 'function' ? more(reason) : more), reason }, ...rest)]));
}
/** Those that give an amount of a recipe away. */
export const refusalsGivingAway = (...args: Parameters<typeof refusalTexts>) =>
  Object.entries(refusalTexts(...args)).flatMap(([reason, text]) => recipeAmountsIn(text).map((amount) => `${args[0].name}, ${reason}: ${amount}: ${text}`));
