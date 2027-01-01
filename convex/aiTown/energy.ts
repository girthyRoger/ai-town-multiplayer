// Energy (town-4rn.2): the third need, for CLI players only. It runs down while they are awake and
// fills while they sleep (rest.ts). Same bands as the other needs (needs.ts): tired at 50,
// exhausted at 25, better at 60 and 35. At 0 the player falls asleep where they stand.
//
// It goes with the day (town-4rn.15): slowly by day, fast at night, so someone rested at daybreak is
// tired as night falls, with half their energy left, and whoever slept at an odd hour is pulled back
// to the night. Once tired it runs down slowly at any hour (town-4rn.16), so a player can stay up:
// exhausted 30 minutes later, asleep on their feet after 60. Work costs energy on top (farming.ts).
import { Infer } from 'convex/values';
import { LOW_AT, Level, Meter, NEEDS, drain, meterAt, meterValidator, needWord, storedLevel } from './needs';
import { Clock, DAY_MS, PHASES, timeOfDay } from './clock';

export const energyValidator = meterValidator;
export type Energy = Infer<typeof energyValidator>;

export const ENERGY_WORDS = NEEDS.energy.words as readonly ['fine', 'tired', 'exhausted'];
export type EnergyState = (typeof ENERGY_WORDS)[number];

export const energyState = (energy: Meter): EnergyState =>
  needWord('energy', energy) as EnergyState;

/** A meter at a value; full when none is given. */
export const freshEnergy = (value = 100): Energy => meterAt(value);

/** How fast energy runs down awake, as a share of its rate by day (NEEDS.energy.drainMs). */
export const ENERGY_PACE = {
  day: 1,
  /** At night, while fine: from 60 to tired in two minutes. */
  night: 5,
  /** Once tired, day or night: 25 points, a band, in 30 minutes. */
  tired: 25 / 30,
};

/** Runs energy down by `dt` of game time awake; returns as `drain` does. `tiresBy`: how many times as fast as usual (body.ts). */
export function drainEnergy(energy: Meter, clock: Clock | undefined, dt: number, tiresBy = 1): Level | undefined {
  const pace =
    storedLevel(energy) >= 1 ? ENERGY_PACE.tired : timeOfDay(clock).dark ? ENERGY_PACE.night : ENERGY_PACE.day;
  return drain(energy, NEEDS.energy, dt * pace * tiresBy);
}

/**
 * A character new to energy arrives as if they woke at daybreak (town-4rn.12): full in the first
 * minute of the morning, and with what that leaves them the later in the day it is. So they get
 * tired at nightfall with everyone else, and arrive tired at night, never exhausted.
 */
export function arrivalEnergy(clock: Clock | undefined): Energy {
  let left = timeOfDay(clock).dayProgress * DAY_MS;
  let value = 100;
  for (const phase of PHASES) {
    const ms = Math.min(left, phase.ms);
    left -= ms;
    const perMs = 100 / NEEDS.energy.drainMs;
    const pace = phase.dark ? ENERGY_PACE.night : ENERGY_PACE.day;
    const untilTired = Math.max(0, value - LOW_AT) / (perMs * pace);
    value -= perMs * (Math.min(ms, untilTired) * pace + Math.max(0, ms - untilTired) * ENERGY_PACE.tired);
  }
  return freshEnergy(value);
}
