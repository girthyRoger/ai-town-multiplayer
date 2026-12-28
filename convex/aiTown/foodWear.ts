// How a food wears (town-eno.3): eaten again and again, it lifts the spirits less. Each food by itself has a level: at 0 its
// feeling is full, at 1 two thirds of it, at 2 one third, at 3 nothing. Two things move it, and nothing else:
//
//   eaten                 one level up, or it stays at 3; the town day that begins with the meal is one it was eaten in
//   a town day without it   one level down, the first of them counted from the end of that day; at 0 it is as if never eaten
//
// So eaten once a town day it wears down to nothing in three days, and eaten every other day it is always as good as new.
// It is game time of the player's own, as a feeling's is, so it stands still while they are out of the town. It is kept with
// their feelings, in their mood (mood.ts), and so is saved, and cleared as they die, with them. Hunger knows nothing of it.
import { Infer, v } from 'convex/values';
import { DAY_MS } from './clock';
import { FOODS } from './foods';
import { some } from './stacks';
import { isTreat } from './treats';

/** What is left of its feeling, by its level. */
const LEFT = [1, 2 / 3, 1 / 3, 0] as const;
export type WearLevel = 0 | 1 | 2 | 3;
const MOST: WearLevel = 3;
/** Game time without it that takes it one level down. */
const REST_MS = DAY_MS;

// `level`: 1 to 3; one at 0 is not kept. `left`: the game time until it goes one level down.
export const foodWearValidator = v.object({ food: v.string(), level: v.number(), left: v.number() });
export type FoodWear = Infer<typeof foodWearValidator>;

const levelFrom = (n: number) => Math.max(0, Math.min(MOST, n)) as WearLevel;
export const wearOf = (worn: FoodWear[] | undefined, food: string): WearLevel => levelFrom(worn?.find((w) => w.food === food)?.level ?? 0);
/** The share of its feeling that a food leaves now: 1, all of it. */
export const shareLeft = (level: WearLevel): number => LEFT[level];

/** The food is eaten. */
export const wear = (worn: FoodWear[] | undefined, food: string): FoodWear[] => [
  ...(worn ?? []).filter((w) => w.food !== food),
  { food, level: levelFrom(wearOf(worn, food) + 1), left: DAY_MS + REST_MS },
];

/** How a food wears, for the cooking book: the share of its feeling each time it is eaten in a row, from the first. */
export const LADDER: readonly number[] = LEFT;

/** `dt` of game time passes. */
export const rest = (worn: FoodWear[], dt: number): FoodWear[] =>
  worn.flatMap(({ food, level, left }) => {
    const steps = dt < left ? 0 : 1 + Math.floor((dt - left) / REST_MS);
    const now = levelFrom(level - steps);
    return now > 0 ? [{ food, level: now, left: left - dt + steps * REST_MS }] : [];
  });

/** What a meal does for the spirits, if not all it can: less, or nothing. */
export type Worn = 'less' | 'nothing';
/** As it is told with the meal; never which food would do more. */
export function wornText(food: string, worn: Worn): string {
  // A treat is one of several: "a lot of lollipops".
  const [it, lifts, does] = FOODS[food]?.many || isTreat(food) ? ['they', 'lift', 'do'] : ['it', 'lifts', 'does'];
  return `You've had a lot of ${isTreat(food) ? some(food) : food} lately, and ${it} ${worn === 'less' ? `${lifts} your spirits less` : `${does} nothing for your spirits`}.`;
}
