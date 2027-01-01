// Rest (town-4rn.3): sleep is the night. A sleeping player's energy fills, faster in a bed than
// on the ground; their other needs run down more slowly (NEEDS[..].asleepRate); they can't act
// and nobody can wake them yet. They wake by themselves when rested (in a bed, not before morning
// comes, town-4rn.15) or when they become starving, or when they choose to (`town stop`).
//
// SLEEP_SPOTS is the one table of where a player can sleep: in a bed, when they are next to a
// free one (the rooms inside the houses, town-4rn.4), or on straw out in the town, with a lean-to
// over it or none (shelter.ts, town-4rn.19), else on the ground where they stand.
//
// Out cold (`outCold`): fainted (hunger.ts) or asleep. One rule for what a player who is out cold can't
// do or notice, and for what others are told of them. Helpless (`helpless`): that, or collapsed (body.ts): who has
// collapsed notices all, and can talk, and can do nothing else.
import { Infer, v } from 'convex/values';
import { Meter, storedLevel } from './needs';
import { point } from '../util/types';
import { Clock, timeOfDay } from './clock';
import { Body, isIll } from './body';
import { isBed } from './furniture';
import { inSpirits } from './workSpeed';
import { SHELTER_CONTRACT, knows } from '../contract';

const MINUTE = 60_000;

// But for the ground, each is the kind of thing that one sleeps in.
export type SleepSpotId = 'ground' | 'bed' | 'straw bed' | 'lean-to';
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
  // Rough shelter (town-4rn.20): as quick as a bed, and a night in it lasts until morning too, but it rests one less.
  'straw bed': { id: 'straw bed', fillMs: 34 * MINUTE, fillTo: 80, untilMorning: true, told: 'on a straw bed' },
  'lean-to': { id: 'lean-to', fillMs: 34 * MINUTE, fillTo: 90, untilMorning: true, told: 'in a lean-to' },
};
/** The feeling that a sleep slept out leaves by where it was: rough shelter leaves none (town-4rn.21). That of a fire is one more. */
export const SLEPT = { ground: 'sleptOnGround', bed: 'sleptInBed' } as const satisfies Partial<Record<SleepSpotId, string>>;

/** Whether a sleep is slept out: they are as rested as one gets there. Only then are they told how they slept (town-eno.8). */
export const sleptOut = (on: SleepSpotId, energy: { value: number } | undefined) => !!energy && energy.value >= SLEEP_SPOTS[on].fillTo - 1e-6;

/** Whether a sleeper as rested as they get there sleeps on: in a bed, until morning. */
export const sleepsOn = (spot: SleepSpotId, clock: Clock | undefined) =>
  SLEEP_SPOTS[spot].untilMorning && timeOfDay(clock).dark;

/**
 * Whether someone awake may go to sleep: when tired, and next to a free bed, of straw or not, also when no better
 * rested than the ground leaves a sleeper (town-4rn.17), so a poor rest can be put right at once. In a bed, whoever is ill may too, tired or
 * not (`liesIn`).
 */
export const maySleep = (energy: Meter, on: SleepSpotId, body: Body | undefined) => isTiredFor(energy, on) || (on !== 'ground' && isIll(body));
/** Whether they lie in a bed for being ill alone: then, by day, they stay until they are better, or get up. */
export const liesIn = (energy: Meter, on: SleepSpotId) => !isTiredFor(energy, on);
const isTiredFor = (energy: Meter, on: SleepSpotId) =>
  storedLevel(energy) >= 1 || (on !== 'ground' && energy.value <= SLEEP_SPOTS.ground.fillTo + 1e-6);

/** A player who fell asleep from exhaustion can't get up until their energy is back to this: 7.5 minutes on the ground, in a neutral mood. */
export const COLLAPSE_WAKE_AT = 11;

// `on`: where (SLEEP_SPOTS); `thingId`: the bed; `since`: game time it started; `collapsed`: they
// fell asleep where they stood, with their energy at 0; `from`: in a bed, the cell they got in
// from, where they stand again on waking; `byFire`: a fire burned near them as they fell asleep (fires.ts, town-b4k.12);
// `home`: the word for the home that the bed is in, as they fell asleep (comfort.ts, town-eno.27);
// `toldToLook`: a morning of a chapter came while they slept, so they are pointed to the board as they wake (town-eno.38);
// `liesIn`: they went to bed by day for being ill alone (`liesIn`); it ends as night falls, from when on it is a sleep as any;
// `spirits`: the mood they fell asleep in, which says how fast energy fills (workSpeed.ts).
export const sleepValidator = v.object({
  on: v.union(v.literal('ground'), v.literal('bed'), v.literal('straw bed'), v.literal('lean-to')),
  thingId: v.optional(v.string()),
  from: v.optional(point),
  since: v.number(),
  collapsed: v.optional(v.boolean()),
  byFire: v.optional(v.boolean()),
  liesIn: v.optional(v.literal(true)),
  toldToLook: v.optional(v.literal(true)),
  home: v.optional(v.union(v.literal('bare'), v.literal('plain'), v.literal('comfortable'), v.literal('fine'))),
  ...inSpirits,
});
export type Sleep = Infer<typeof sleepValidator>;

// Collapsed (body.ts), since when, by the wall clock. `bed`: someone laid them in one (lifting.ts): which, of what kind, and the cell beside it,
// where they stand once they come round.
export const collapsedValidator = v.object({ since: v.number(), bed: v.optional(v.object({ thingId: v.string(), on: v.union(v.literal('bed'), v.literal('straw bed'), v.literal('lean-to')), from: point })) });
export type Collapsed = Infer<typeof collapsedValidator>;

/** The bed that someone lies in, asleep or collapsed: nobody else can have it. */
export const bedOf = (p: { sleep?: { thingId?: string }; collapsed?: { bed?: { thingId: string } } }): string | undefined => p.sleep?.thingId ?? p.collapsed?.bed?.thingId;

/** Where someone sleeps who lies down in a bed of a kind, or in none. */
export const spotIn = (bed: { kind: string } | undefined) => (!bed ? 'ground' : isBed(bed.kind) ? 'bed' : bed.kind) as SleepSpotId;

/** Where someone sleeps, as a CLI is told it: one from before rough shelter knows only the ground and a bed. */
export const spotFor = (on: SleepSpotId, contract: string | undefined): SleepSpotId => (on === 'ground' || knows(contract, SHELTER_CONTRACT) ? on : 'bed');

/** Why a sleeper woke by themselves: rested (energy full), hungry (they became starving), or cold (they became cold, or freezing). */
export type WokeUpReason = 'rested' | 'hungry' | 'cold';

export type OutCold = 'fainted' | 'asleep';
export type Helpless = OutCold | 'collapsed';
export type MaybeOut = { hunger?: { faintedFor?: number }; sleep?: unknown; collapsed?: unknown };

/** Fainted or asleep, else undefined. Fainting comes first: a sleeper who faints is fainted. */
export function outCold(p: MaybeOut | undefined): OutCold | undefined {
  if (p?.hunger?.faintedFor !== undefined) return 'fainted';
  if (p?.sleep) return 'asleep';
  return undefined;
}

/** Out cold or collapsed, else undefined: they can do nothing with their hands or feet. */
export const helpless = (p: MaybeOut | undefined): Helpless | undefined => outCold(p) ?? (p?.collapsed ? 'collapsed' : undefined);

export const isAsleep = (p: MaybeOut | undefined) => outCold(p) === 'asleep';

/** "Rosa has fainted." / "Rosa is asleep.": why someone can't be invited, joined or waited for. */
export const outColdText = (name: string, out: Helpless) =>
  out === 'asleep' ? `${name} is asleep.` : `${name} has ${out}.`;

/** Whether a sleeper may get up by choice (`town stop`): not while still spent after collapsing. */
export const canGetUp = (sleep: Sleep, energy: { value: number } | undefined) =>
  !sleep.collapsed || (energy?.value ?? 100) >= COLLAPSE_WAKE_AT;

/** Why they could do nothing with their hands (`handsOf` in command.ts), told once it is over. */
export const HANDS = { asleep: 'You were asleep.', fainted: 'You had fainted.', collapsed: 'You had collapsed.', lifting: 'You are carrying someone, so your hands are full. town put down lays them down.', noPlayer: 'You had left the town.' };
export const isHands = (reason: string): reason is keyof typeof HANDS => Object.hasOwn(HANDS, reason);
