// Energy (town-4rn.2): the third need, for CLI players only. It runs down from 100 to 0 over one
// day awake (NEEDS.energy), whatever the player is doing, and fills while they sleep (rest.ts).
// Same bands as the other needs (needs.ts): tired at 50, exhausted at 25, better at 60 and 35.
// At 0 the player falls asleep where they stand. A new character starts with the energy of the
// time of day (arrivalEnergy).
import { Infer } from 'convex/values';
import { Meter, NEEDS, meterAt, meterValidator, needWord } from './needs';
import { Clock, timeOfDay } from './clock';

export const energyValidator = meterValidator;
export type Energy = Infer<typeof energyValidator>;

export const ENERGY_WORDS = NEEDS.energy.words as readonly ['fine', 'tired', 'exhausted'];
export type EnergyState = (typeof ENERGY_WORDS)[number];

export const energyState = (energy: Meter): EnergyState =>
  needWord('energy', energy) as EnergyState;

/** A meter at a value; full when none is given. */
export const freshEnergy = (value = 100): Energy => meterAt(value);

/** The least a character arrives with: tired, never exhausted, however late it is. */
export const ARRIVAL_FLOOR = 30;
/**
 * A character new to energy arrives as if they woke at daybreak (town-4rn.12): full in the first
 * minute of the morning, and less the later in the day it is, at the rate energy runs down awake
 * (a day from full to empty). So someone who arrives in the evening gets tired in the night with
 * everyone else, where arriving full they would be wide awake until the next afternoon.
 */
export const arrivalEnergy = (clock: Clock | undefined): Energy =>
  freshEnergy(Math.max(ARRIVAL_FLOOR, 100 * (1 - timeOfDay(clock).dayProgress)));
