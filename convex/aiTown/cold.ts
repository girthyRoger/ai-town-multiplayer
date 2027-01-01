// The cold of a hard winter (winter.ts): how warm each place is, and how warm that keeps whoever is there. Only while the winter
// is on (`isCold`) does anyone get cold: the rest of the time it is mild everywhere (MILD), and nobody has a meter for it.
//
// A place's temperature follows from whether it is dark, from what is over it and from the fires that burn there (DEGREES). Each
// player's `warmth` is a meter from 100 to 0 in the bands of the needs (needs.ts), warm, cold and freezing: it falls below
// COMES_BACK_ABOVE degrees, the faster the colder it is, and comes back above. Whoever is cold works more slowly
// (practice.ts) and is in lower spirits (mood.ts), and hypothermia sets in (body.ts): `chillOf` says whether it rises or falls.
//
// Nobody is told the meter, but the word for it; the degrees they are told. Only a player with a body has it: one who can die, and is told of it.
//
// The rules here work on plain data, so the engine and the player API decide alike. What the engine does as the winter comes
// and goes is in winterWork.ts.
import type { Point } from '../util/types';
import { buildingOf } from './areas';
import { Clock, timeOfDay } from './clock';
import { STOVE, hasFire, isLit, litFireNear } from './fires';
import { CRITICAL_AT, LOW_AT, Meter, fill, spend, storedLevel } from './needs';
import type { ThingDef, ThingState } from './things';
import { PUBLIC_HOUSE_ID, isRunDown, runDownText } from './publicHouse';
import type { Winter } from './winter';

const MINUTE = 60_000;

/** Whether the winter is on now. */
export const isCold = (winter: Winter | undefined): boolean => !!winter?.begun && !winter.over;

// ---------------------------------------------------------------------------
// Places
// ---------------------------------------------------------------------------

/** Degrees by day and in the dark, by what is at a place. Trial numbers, as all here. */
export const DEGREES = {
  open: { day: 0, dark: -15 },
  fire: { day: 10, dark: -5 },
  leanTo: { day: 5, dark: -10 },
  leanToByFire: { day: 15, dark: 0 },
  // Four walls and no fire.
  building: { day: 10, dark: -5 },
  // The public house with its stove lit: too large for the one stove.
  publicHouse: { day: 10, dark: 8 },
  // And run-down (publicHouse.ts): it holds no heat, lit or not, and is as any building with no fire.
  runDown: { day: 10, dark: -5 },
  heated: { day: 18, dark: 18 },
} as const;
export type Shelter = keyof typeof DEGREES;
/** The same outside a winter: nowhere so cold that anyone would cool, and nowhere under a roof or by a fire colder than in the open. */
export const MILD: Record<Shelter, { day: number; dark: number }> = {
  open: { day: 24, dark: 18 },
  fire: { day: 26, dark: 22 },
  leanTo: { day: 24, dark: 19 },
  leanToByFire: { day: 26, dark: 23 },
  building: { day: 24, dark: 20 },
  publicHouse: { day: 26, dark: 24 },
  runDown: { day: 24, dark: 20 },
  heated: { day: 26, dark: 24 },
};

type Who = { position: Point; inside?: string; sleep?: { on: string }; collapsed?: { bed?: { on: string } } };
/** Those of the things in the town whose fire is lit: all that `shelterOf` needs of them. */
export const litFires = (things: ThingDef[], states: Map<string, ThingState>) => things.filter((t) => hasFire(t.kind) && isLit(states, t));

/** What is at the place where someone is. A lean-to is over whoever lies in it. */
export function shelterOf(who: Who, things: ThingDef[], states: Map<string, ThingState>): Shelter {
  if (who.inside !== undefined) return shelterIn(who.inside, things, states);
  const byFire = litFireNear(things, states, who);
  if ((who.sleep ?? who.collapsed?.bed)?.on === 'lean-to') return byFire ? 'leanToByFire' : 'leanTo';
  return byFire ? 'fire' : 'open';
}
/** What is in a building, by one of its rooms: a fire on either floor warms both. */
export function shelterIn(room: string, things: ThingDef[], states: Map<string, ThingState>): Shelter {
  if (room === PUBLIC_HOUSE_ID && isRunDown(states)) return 'runDown';
  const lit = things.filter((t) => t.area !== undefined && buildingOf(t.area) === buildingOf(room) && hasFire(t.kind) && isLit(states, t));
  return !lit.length ? 'building' : lit.some((t) => t.kind !== STOVE) ? 'heated' : 'publicHouse';
}
/** `winter`: that a hard one is on (`isCold`). */
export const degreesAt = (shelter: Shelter, clock: Clock | undefined, winter: boolean): number => (winter ? DEGREES : MILD)[shelter][timeOfDay(clock).dark ? 'dark' : 'day'];

/** A berry bush in the frost: bare for as long as that lasts (`World.tickThings`). */
export const freezesBush = (states: Map<string, ThingState>, id: string) => void states.set(id, { id, berries: 0, frozen: true });

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export const WARMTH_WORDS = ['warm', 'cold', 'freezing'] as const;
/** At which each begins (needs.ts). */
export const [COLD_AT, FREEZING_AT] = [LOW_AT, CRITICAL_AT];
export type WarmthState = (typeof WARMTH_WORDS)[number];
/** No meter, as outside a winter: warm. */
export const warmthState = (warmth: Meter | undefined): WarmthState => WARMTH_WORDS[warmth ? storedLevel(warmth) : 0];

/** Degrees at which someone neither cools nor warms up. */
export const COMES_BACK_ABOVE = 10;
/** Of the meter, for each minute and each degree below that: cold after 13 minutes in the open by day, freezing after 20. */
export const LOSES = 0.375;
/** Of the meter, a minute, where it is warmer than that. */
export const REGAINS = 10;
/** As warm as one gets in the public house: no longer freezing, and cold still. */
export const REFUGE = 45;

/** `dt` of game time passes in a hard winter for someone at such a place. `coolsBy`: how many times as fast as usual they get cold (body.ts). */
export function stepWarmth(warmth: Meter, shelter: Shelter, clock: Clock | undefined, dt: number, coolsBy = 1) {
  const minutes = dt / MINUTE;
  const degrees = degreesAt(shelter, clock, true);
  const loss = Math.max(0, COMES_BACK_ABOVE - degrees) * LOSES * minutes * coolsBy;
  if (shelter === 'publicHouse') {
    if (warmth.value < REFUGE) fill(warmth, Math.min(REFUGE - warmth.value, REGAINS * minutes));
    else spend(warmth, Math.min(warmth.value - REFUGE, loss));
  } else if (degrees > COMES_BACK_ABOVE) fill(warmth, REGAINS * minutes);
  else if (loss) spend(warmth, loss);
}

/** What a place does to the hypothermia (body.ts) of someone as warm as they are: `rises`, `falls`, or neither; by a lit fire, or in a building that one warms, it falls, however cold they are still. */
export type Chill = 'rises' | 'falls' | 'stays';
const BY_FIRE: ReadonlySet<Shelter> = new Set<Shelter>(['fire', 'leanToByFire', 'publicHouse', 'heated']);
export function chillOf(warmth: Meter | undefined, shelter: Shelter, clock: Clock | undefined): Chill {
  if (warmthState(warmth) === 'warm' || BY_FIRE.has(shelter)) return 'falls';
  return degreesAt(shelter, clock, true) < COMES_BACK_ABOVE ? 'rises' : 'stays';
}

/** How many times as long all work takes, by how warm they are. */
const TAKES = { warm: 1, cold: 1.25, freezing: 1.5 } as const satisfies Record<WarmthState, number>;
export const coldTakes = (warmth: Meter | undefined): number => TAKES[warmthState(warmth)];

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const degreesText = (degrees: number) => `${degrees} °C`;
const AT: Record<Shelter, string> = {
  open: 'here, out in the open',
  fire: 'here by the fire',
  leanTo: 'here in the lean-to',
  leanToByFire: 'here in the lean-to by the fire',
  building: 'in here, with no fire lit',
  publicHouse: 'in here, with the stove lit',
  runDown: 'in here',
  heated: 'in here, with a fire lit',
};
/** How cold it is where someone is, and outside. */
export function temperatureTold(shelter: Shelter, clock: Clock | undefined, winter: boolean, states: ReadonlyMap<string, ThingState>): { here: number; outside: number; text: string } {
  const [here, outside] = [degreesAt(shelter, clock, winter), degreesAt('open', clock, winter)];
  return { here, outside, text: `It is ${degreesText(here)} ${AT[shelter]}${shelter === 'open' ? '' : `, and ${degreesText(outside)} out in the open`}.${shelter === 'runDown' ? ` ${runDownText(states)}` : ''}` };
}

/** That someone's warmth is in another band now. */
export function warmthText(state: WarmthState, was: WarmthState): string {
  if (state === 'warm') return 'You are warm again.';
  if (state === 'freezing') return 'You are freezing: work takes you half as long again, and your mood is a lot lower.';
  return `${was === 'freezing' ? 'You are no longer freezing, but you are still cold' : 'You are cold'}: work takes you a quarter longer, and your mood is lower.`;
}

/** What someone died of. */
export type Cause = 'cold' | 'hunger' | 'both' | 'wasting' | 'scurvy';
export const OF: Record<Cause, string> = { cold: 'of the cold', hunger: 'of hunger', both: 'of cold and hunger', wasting: 'of wasting, from eating no protein', scurvy: 'of scurvy, from eating no vitamins' };
