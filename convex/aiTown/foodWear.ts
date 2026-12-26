// How a food wears (town-eno.3): eaten again and again, it lifts the spirits less. Each food by itself has a level: at 0 its
// feeling is full, at 1 two thirds of it, at 2 one third, at 3 nothing. Two things move it, and nothing else:
//
//   eaten                       one level up, or it stays at 3; its time starts afresh
//   a town day without eating it  one level down, and at 0 it is as if never eaten
//
// It is game time of the player's own, as a feeling's is, so it stands still while they are out of the town. It is kept with
// their feelings, in their mood (mood.ts), and so is saved, and cleared as they die, with them. Hunger knows nothing of it.
import { Infer, v } from 'convex/values';
import { DAY_MS } from './clock';

/** What is left of its feeling, by its level. */
const LEFT = [1, 2 / 3, 1 / 3, 0] as const;
export type WearLevel = 0 | 1 | 2 | 3;
const MOST: WearLevel = 3;
/** Game time without it that takes it one level down. */
export const REST_MS = DAY_MS;

// `level`: 1 to 3; one at 0 is not kept. `since`: the game time since it last moved.
export const foodWearValidator = v.object({ food: v.string(), level: v.number(), since: v.number() });
export type FoodWear = Infer<typeof foodWearValidator>;

const levelFrom = (n: number) => Math.max(0, Math.min(MOST, n)) as WearLevel;
export const wearOf = (worn: FoodWear[] | undefined, food: string): WearLevel => levelFrom(worn?.find((w) => w.food === food)?.level ?? 0);
/** The share of its feeling that a food leaves now: 1, all of it. */
export const shareLeft = (level: WearLevel): number => LEFT[level];

/** The food is eaten. */
export const wear = (worn: FoodWear[] | undefined, food: string): FoodWear[] => [
  ...(worn ?? []).filter((w) => w.food !== food),
  { food, level: levelFrom(wearOf(worn, food) + 1), since: 0 },
];

/** `dt` of game time passes. */
export const rest = (worn: FoodWear[], dt: number): FoodWear[] =>
  worn.flatMap(({ food, level, since }) => {
    const time = since + dt;
    const steps = Math.floor(time / REST_MS);
    const now = levelFrom(level - steps);
    return now > 0 ? [{ food, level: now, since: time - steps * REST_MS }] : [];
  });

/** What a meal does for the spirits, if not all it can: less, or nothing. */
export type Worn = 'less' | 'nothing';
/** As it is told with the meal; never which food would do more. */
export const wornText = (food: string, worn: Worn) =>
  `You've had a lot of ${food} lately, and it ${worn === 'less' ? 'lifts your spirits less' : 'does nothing for your spirits'}.`;
