// Hunger (town-3xm.1): every CLI player has one meter from 100 (full) to 0 that runs down with game
// time, the engine's ticks, so it stops while the town is paused or the player is out of it. It
// becomes hungry at 50 or below and starving at 25 or below, and better again only at 60 and 35
// (the bands of needs.ts, town-a4x.1); at 0 they faint where they stand for a while and wake with
// the meter at WAKE_HUNGER, still starving until they eat. Built-in characters have no meter.
import { Infer, v } from 'convex/values';
import { CRITICAL_AT, LOW_AT, NEEDS, levelOf, levelValidator, storedLevel } from './needs';

/** Game time for the meter to run from 100 to 0. */
export const HUNGER_DRAIN_MS = NEEDS.hunger.drainMs;
export const HUNGRY_AT = LOW_AT;
export const STARVING_AT = CRITICAL_AT;
/** Game time a fainted player stays down. */
export const FAINT_MS = 2 * 60 * 1000;
/** The meter when a fainted player wakes: just above 25, so still starving (better only at 35). */
export const WAKE_HUNGER = 30;

// `value` 0..100 (a fraction while it runs down); `level`: the band (needs.ts), stored so it has
// hysteresis (missing on meters saved before town-a4x.1: worked out from the value); `faintedFor`:
// while fainted, the game time left until they wake.
export const hungerValidator = v.object({
  value: v.number(),
  level: levelValidator,
  faintedFor: v.optional(v.number()),
});
export type Hunger = Infer<typeof hungerValidator>;

export type HungerState = 'fine' | 'hungry' | 'starving' | 'fainted';
export const HUNGER_WORDS = NEEDS.hunger.words as readonly ['fine', 'hungry', 'starving'];

export const isFainted = (hunger: Hunger | undefined) => hunger?.faintedFor !== undefined;

export function hungerState(hunger: Hunger): HungerState {
  if (isFainted(hunger)) return 'fainted';
  return HUNGER_WORDS[storedLevel(hunger)];
}

/** A full meter for a new player, or one set by a host: the band its value gives. */
export const freshHunger = (value: number): Hunger => ({ value, level: levelOf(value) });

/**
 * The meter as a player is told it: a whole number, rounded up, and the band's word. Players on
 * contract 0.4 and later are told the word only (`bandsOnly`, town-a4x.3).
 */
export function hungerView(hunger: Hunger, bandsOnly = false) {
  const state = hungerState(hunger);
  return bandsOnly ? { state } : { value: Math.ceil(hunger.value), state };
}

/** Seconds of game time until a fainted player wakes (0 if they are not fainted). */
export const secondsUntilAwake = (hunger: Hunger | undefined) =>
  Math.ceil((hunger?.faintedFor ?? 0) / 1000);
