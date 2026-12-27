// Rest (town-4rn.3): sleep is the night. A sleeping player's energy fills, faster in a bed than
// on the ground; their other needs run down more slowly (NEEDS[..].asleepRate); they can't act
// and nobody can wake them yet. They wake by themselves when rested (in a bed, not before morning
// comes, town-4rn.15) or when they become starving, or when they choose to (`town stop`).
//
// SLEEP_SPOTS is the one table of where a player can sleep: in a bed, when they are next to a
// free one (the rooms inside the houses, town-4rn.4), else on the ground where they stand.
//
// Out cold (`outCold`): fainted (hunger.ts) or asleep. One rule for everything a player who is
// out cold can't do, and for what others are told of them.
import { Infer, v } from 'convex/values';
import { Meter, storedLevel } from './needs';
import { point } from '../util/types';
import { Clock, timeOfDay } from './clock';
import { inSpirits } from './workSpeed';

const MINUTE = 60_000;

export type SleepSpotId = 'ground' | 'bed';
export type SleepSpot = {
  id: SleepSpotId;
  /** The rate energy fills there: the game time it would take from 0 to 100, in a neutral mood (workSpeed.ts). */
  fillMs: number;
  /**
   * How rested a sleeper gets there, 0 to 100: they wake by themselves when their energy reaches
   * it. Below 100 it is a poor rest (town-4rn.13): they are tired again well before the day is out.
   */
  fillTo: number;
  /** Whether a sleeper who is rested at night sleeps on until morning (town-4rn.15). */
  untilMorning: boolean;
  /** "on the ground", "in a bed": how it is told. */
  told: string;
};
export const SLEEP_SPOTS: Record<SleepSpotId, SleepSpot> = {
  ground: { id: 'ground', fillMs: 68 * MINUTE, fillTo: 60, untilMorning: false, told: 'on the ground' },
  bed: { id: 'bed', fillMs: 34 * MINUTE, fillTo: 100, untilMorning: true, told: 'in a bed' },
};

/** Whether a sleep is slept out: they are as rested as one gets there. Only then are they told how they slept (town-eno.8). */
export const sleptOut = (on: SleepSpotId, energy: { value: number } | undefined) => !!energy && energy.value >= SLEEP_SPOTS[on].fillTo - 1e-6;

/** Whether a sleeper as rested as they get there sleeps on: in a bed, until morning. */
export const sleepsOn = (spot: SleepSpotId, clock: Clock | undefined) =>
  SLEEP_SPOTS[spot].untilMorning && timeOfDay(clock).dark;

/**
 * Whether someone awake may go to sleep: when tired, and next to a free bed also when no better
 * rested than the ground leaves a sleeper (town-4rn.17), so a poor rest can be put right at once.
 */
export const maySleep = (energy: Meter, on: SleepSpotId) =>
  storedLevel(energy) >= 1 || (on === 'bed' && energy.value <= SLEEP_SPOTS.ground.fillTo + 1e-6);

/** A player who fell asleep from exhaustion can't get up until their energy is back to this: 7.5 minutes on the ground, in a neutral mood. */
export const COLLAPSE_WAKE_AT = 11;

// `on`: where (SLEEP_SPOTS); `thingId`: the bed; `since`: game time it started; `collapsed`: they
// fell asleep where they stood, with their energy at 0; `from`: in a bed, the cell they got in
// from, where they stand again on waking; `byFire`: a fire burned near them as they fell asleep (fires.ts, town-b4k.12);
// `spirits`: the mood they fell asleep in, which says how fast energy fills (workSpeed.ts).
export const sleepValidator = v.object({
  on: v.union(v.literal('ground'), v.literal('bed')),
  thingId: v.optional(v.string()),
  from: v.optional(point),
  since: v.number(),
  collapsed: v.optional(v.boolean()),
  byFire: v.optional(v.boolean()),
  ...inSpirits,
});
export type Sleep = Infer<typeof sleepValidator>;

/** Why a sleeper woke by themselves: rested (energy full), or hungry (they became starving). */
export type WokeUpReason = 'rested' | 'hungry';

export type OutCold = 'fainted' | 'asleep';
export type MaybeOut = { hunger?: { faintedFor?: number }; sleep?: { thingId?: string } };

/** Fainted or asleep, else undefined. Fainting comes first: a sleeper who faints is fainted. */
export function outCold(p: MaybeOut | undefined): OutCold | undefined {
  if (p?.hunger?.faintedFor !== undefined) return 'fainted';
  if (p?.sleep) return 'asleep';
  return undefined;
}

export const isAsleep = (p: MaybeOut | undefined) => outCold(p) === 'asleep';

/** "Rosa has fainted." / "Rosa is asleep.": why someone can't be invited, joined or waited for. */
export const outColdText = (name: string, out: OutCold) =>
  out === 'fainted' ? `${name} has fainted.` : `${name} is asleep.`;

/** Whether a sleeper may get up by choice (`town stop`): not while still spent after collapsing. */
export const canGetUp = (sleep: Sleep, energy: { value: number } | undefined) =>
  !sleep.collapsed || (energy?.value ?? 100) >= COLLAPSE_WAKE_AT;

/** Why they could do nothing with their hands (`handsOf` in command.ts), told once it is over. */
export const HANDS = { asleep: 'You were asleep.', fainted: 'You had fainted.', noPlayer: 'You had left the town.' };
export const isHands = (reason: string): reason is keyof typeof HANDS => Object.hasOwn(HANDS, reason);
