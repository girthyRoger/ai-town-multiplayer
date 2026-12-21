// Energy (town-4rn.2): the third need, for CLI players only. It runs down from 100 to 0 over one
// day awake (NEEDS.energy), whatever the player is doing, and fills while they sleep (rest.ts).
// Same bands as the other needs (needs.ts): tired at 50, exhausted at 25, better at 60 and 35.
// At 0 the player falls asleep where they stand. A new character starts full.
import { Infer } from 'convex/values';
import { Meter, NEEDS, meterAt, meterValidator, needWord } from './needs';

export const energyValidator = meterValidator;
export type Energy = Infer<typeof energyValidator>;

export const ENERGY_WORDS = NEEDS.energy.words as readonly ['fine', 'tired', 'exhausted'];
export type EnergyState = (typeof ENERGY_WORDS)[number];

export const energyState = (energy: Meter): EnergyState =>
  needWord('energy', energy) as EnergyState;

/** A new character's meter, and one for a character from before energy existed: full. */
export const freshEnergy = (value = 100): Energy => meterAt(value);
