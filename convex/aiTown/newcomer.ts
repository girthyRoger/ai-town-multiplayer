// What someone has who comes into the town for the first time: their needs, health and mood. One who dies has the
// same again (health.ts, town-0jt.1).
import type { Clock } from './clock';
import { Energy, arrivalEnergy } from './energy';
import { Health, freshHealth } from './health';
import { Hunger, freshHunger } from './hunger';
import { Mood, freshMood } from './mood';
import { Social, startingSocial } from './social';

export type Stats = { hunger: Hunger; social: Social; energy: Energy; health: Health; mood: Mood };

/** Of all of them; who is played with an older CLI has only those it knows of. */
export const newcomerStats = (clock: Clock | undefined): Stats => ({
  hunger: freshHunger(100),
  social: startingSocial(),
  energy: arrivalEnergy(clock),
  health: freshHealth(),
  mood: freshMood(),
});
