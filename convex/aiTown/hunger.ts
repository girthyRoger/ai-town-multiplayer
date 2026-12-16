// Hunger (town-3xm.1): every CLI player has one meter from 100 (full) to 0 that runs down with game
// time, the engine's ticks, so it stops while the town is paused or the player is out of it. At 50
// or below the player is hungry, at 25 or below starving; at 0 they faint where they stand for a
// while and wake with the meter at WAKE_HUNGER. Built-in characters have no meter.
import { Infer, v } from 'convex/values';

/** Game time for the meter to run from 100 to 0. */
export const HUNGER_DRAIN_MS = 30 * 60 * 1000;
export const HUNGRY_AT = 50;
export const STARVING_AT = 25;
/** Game time a fainted player stays down. */
export const FAINT_MS = 2 * 60 * 1000;
/** The meter when a fainted player wakes: just above starving. */
export const WAKE_HUNGER = 30;

// `value` 0..100 (a fraction while it runs down); `faintedFor`: while fainted, the game time left
// until they wake.
export const hungerValidator = v.object({ value: v.number(), faintedFor: v.optional(v.number()) });
export type Hunger = Infer<typeof hungerValidator>;

export type HungerState = 'fine' | 'hungry' | 'starving' | 'fainted';

export const isFainted = (hunger: Hunger | undefined) => hunger?.faintedFor !== undefined;

export function hungerState(hunger: Hunger): HungerState {
  if (isFainted(hunger)) return 'fainted';
  if (hunger.value <= STARVING_AT) return 'starving';
  if (hunger.value <= HUNGRY_AT) return 'hungry';
  return 'fine';
}

/**
 * The meter as a player is told it: a whole number, rounded up so that it always agrees with the
 * word (50.4 is 51 and fine, 50 hungry).
 */
export function hungerView(hunger: Hunger) {
  return { value: Math.ceil(hunger.value), state: hungerState(hunger) };
}

/** Seconds of game time until a fainted player wakes (0 if they are not fainted). */
export const secondsUntilAwake = (hunger: Hunger | undefined) =>
  Math.ceil((hunger?.faintedFor ?? 0) / 1000);
