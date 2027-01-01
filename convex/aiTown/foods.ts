// What is eaten of what is carried or lies in reach (town-ryd.6, town-8lk.4, town-eno.9), as plain data. Each is eaten whole or
// not at all. Another food is a row here, the goods one in STACK_KINDS (stacks.ts), and its feeling one in FEELINGS (mood.ts).
// Berries eaten at a bush are no goods, and go by things.ts.
import type { TimedKind } from './mood';
import { CANDY_CANE, CHOCOLATE, LOLLIPOP, ROCK_CANDY } from './treats';
import { BAKED_POTATO, BEAN_HOTPOT, PICKLED_CABBAGE, BERRIES, BLUEBERRY_MUFFIN, BREAD, COOKED_FISH, FISH_STEW, FISH_TACOS, PUMPKIN_PIE, PUMPKIN_SOUP } from './stacks';

/** Game time to eat one. */
export const EAT_BREAD_MS = 5_000;
/** What a whole meal fills: the meter, from empty. */
export const WHOLE_MEAL = 100;
/** What berries picked off a bush fill, in meter points: a full bush, half a meal, gives two. */
export const BERRIES_FILL = 25;

export type Food = {
  /** Points of the hunger meter it fills. */
  fills: number;
  /** Game time to eat it. */
  ms: number;
  /** One of it, as the player reads it: "You ate a bread". */
  one: string;
  /** Its name is of more than one: "the fish tacos ... are gone". */
  many?: true;
  /** The feeling it leaves (FEELINGS); absent: none. */
  feeling?: TimedKind;
  /** The kind of event that tells of it. Those with one of their own came before the others. */
  toldBy: 'ateBread' | 'ateCookedFish' | 'ateFood';
};
const meal = { fills: WHOLE_MEAL, ms: EAT_BREAD_MS };
export const FOODS: Record<string, Food> = {
  [BREAD]: { ...meal, one: 'a bread', feeling: 'ateBread', toldBy: 'ateBread' },
  [COOKED_FISH]: { ...meal, one: 'a cooked fish', feeling: 'ateCookedFish', toldBy: 'ateCookedFish' },
  [BAKED_POTATO]: { ...meal, one: 'a baked potato', feeling: 'ateBakedPotato', toldBy: 'ateFood' },
  [PUMPKIN_SOUP]: { ...meal, one: 'a pumpkin soup', feeling: 'atePumpkinSoup', toldBy: 'ateFood' },
  [FISH_TACOS]: { ...meal, one: 'some fish tacos', many: true, feeling: 'ateFishTacos', toldBy: 'ateFood' },
  [FISH_STEW]: { ...meal, one: 'a fish stew', feeling: 'ateFishStew', toldBy: 'ateFood' },
  [BLUEBERRY_MUFFIN]: { ...meal, one: 'a blueberry muffin', feeling: 'ateBlueberryMuffin', toldBy: 'ateFood' },
  [PUMPKIN_PIE]: { ...meal, one: 'a pumpkin pie', feeling: 'atePumpkinPie', toldBy: 'ateFood' },
  [BEAN_HOTPOT]: { ...meal, one: 'a bean hotpot', feeling: 'ateBeanHotpot', toldBy: 'ateFood' },
  [PICKLED_CABBAGE]: { ...meal, one: 'some pickled cabbage', feeling: 'atePickledCabbage', toldBy: 'ateFood' },
  [BERRIES]: { fills: BERRIES_FILL, ms: EAT_BREAD_MS, one: 'some berries', many: true, toldBy: 'ateFood' },
  // The merchant's candies (treats.ts): nobody is less hungry for one, so they are eaten when full too, and are no meal.
  [ROCK_CANDY]: { fills: 0, ms: EAT_BREAD_MS, one: 'a rock candy', feeling: 'ateRockCandy', toldBy: 'ateFood' },
  [LOLLIPOP]: { fills: 0, ms: EAT_BREAD_MS, one: 'a lollipop', feeling: 'ateLollipop', toldBy: 'ateFood' },
  [CHOCOLATE]: { fills: 0, ms: EAT_BREAD_MS, one: 'a chocolate', feeling: 'ateChocolate', toldBy: 'ateFood' },
  [CANDY_CANE]: { fills: 0, ms: EAT_BREAD_MS, one: 'a candy cane', feeling: 'ateCandyCane', toldBy: 'ateFood' },
};
/** Whether one who is full can't eat it. */
export const isFilling = (kind: string) => (FOODS[kind]?.fills ?? 0) > 0;
export const isFood = (kind: string) => Object.hasOwn(FOODS, kind);

/** What others see someone at who eats one. */
export type EatingFood = `eating ${string}`;
export const eatingFood = (food: string = BREAD): EatingFood => `eating ${food}`;
/** The food someone is seen eating; undefined: they are at something else. */
export const foodSeen = (activity: string): string | undefined => {
  const food = activity.startsWith('eating ') ? activity.slice('eating '.length) : undefined;
  return food !== undefined && isFood(food) ? food : undefined;
};
