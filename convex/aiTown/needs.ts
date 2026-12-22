// Needs (town-a4x.1): a CLI player's meters, each from 100 (fine) to 0, running down with game time.
// Hunger (hunger.ts) and social (social.ts) share the bands: a meter gets worse at 50 or below
// (level 1) and at 25 or below (level 2, critical), and better again only at 60 or above and at
// 35 or above (hysteresis), so a meal cut short or one message doesn't flip it back and forth.
// The level is stored with the value; players are told the band's word, never the number.
//
// NEEDS is the one table of every need (town-4rn.2): its words, how fast it runs down awake, and how
// fast while asleep. A new need is an entry here, a field on the player, and whatever fills it.
import { Infer, v } from 'convex/values';

export const LOW_AT = 50;
export const CRITICAL_AT = 25;
export const LOW_BETTER_AT = 60;
export const CRITICAL_BETTER_AT = 35;

/** 0 fine, 1 low (hungry, lonely), 2 critical (starving, very lonely). */
export type Level = 0 | 1 | 2;
export const levelValidator = v.optional(v.number());

/** The level a value gives with no history: a new meter, or one set by a host. */
export function levelOf(value: number): Level {
  return value <= CRITICAL_AT ? 2 : value <= LOW_AT ? 1 : 0;
}

/** The level after the value changed, from the level it had: worse at once, better with a gap. */
export function nextLevel(level: number | undefined, value: number): Level {
  if (level === undefined) return levelOf(value);
  let next = Math.max(level, levelOf(value)) as Level;
  if (next === 2 && value >= CRITICAL_BETTER_AT) next = 1;
  if (next === 1 && value >= LOW_BETTER_AT) next = 0;
  return next;
}

/** The meter's level: as stored, or from its value for one saved before levels were. */
export const storedLevel = (meter: { value: number; level?: number }): Level =>
  (meter.level ?? levelOf(meter.value)) as Level;

/** A need's meter as stored: `value` 0..100 and its band (missing on meters saved before bands). */
export const meterValidator = v.object({ value: v.number(), level: levelValidator });
export type Meter = Infer<typeof meterValidator>;

export type NeedId = 'hunger' | 'social' | 'energy';
export type NeedDef = {
  id: NeedId;
  /** The band's word, by level: fine, low, critical. */
  words: readonly [string, string, string];
  /** Game time for the meter to run from 100 to 0 while the player is awake. */
  drainMs: number;
  /** How fast it runs down while the player sleeps, as a share of the awake rate (town-4rn.3). */
  asleepRate: number;
  /** The kind of the event told when the band gets worse. */
  event: 'hunger' | 'social' | 'energy';
};

const MINUTE = 60_000;
export const NEEDS: Record<NeedId, NeedDef> = {
  hunger: { id: 'hunger', words: ['fine', 'hungry', 'starving'], drainMs: 30 * MINUTE, asleepRate: 1 / 3, event: 'hunger' },
  social: { id: 'social', words: ['fine', 'lonely', 'very lonely'], drainMs: 30 * MINUTE, asleepRate: 1 / 3, event: 'social' },
  // By day, while fine: a point a minute. At night, and once tired, it runs at another pace
  // (energy.ts), so tiredness comes with nightfall. Sleeping fills it (rest.ts), so it never runs
  // down asleep.
  energy: { id: 'energy', words: ['fine', 'tired', 'exhausted'], drainMs: 100 * MINUTE, asleepRate: 0, event: 'energy' },
};

/** The band's word of a need's meter: "hungry", "very lonely", "tired". */
export const needWord = (id: NeedId, meter: { value: number; level?: number }): string =>
  NEEDS[id].words[storedLevel(meter)];

/** Every critical word (starving, very lonely, exhausted): a guaranteed break-through (town-a4x.9). */
export const CRITICAL_WORDS: ReadonlySet<string> = new Set(Object.values(NEEDS).map((n) => n.words[2]));

/** A full meter, or one set by a host: the band its value gives, without history. */
export const meterAt = (value: number): Meter => {
  const v = Math.min(100, Math.max(0, value));
  return { value: v, level: levelOf(v) };
};

/**
 * Runs a meter down by `dt` of game time (asleep: at the need's asleep rate) and returns the new
 * level if the band got worse, which is told once each time.
 */
export function drain(meter: Meter, def: NeedDef, dt: number, asleep = false): Level | undefined {
  return spend(meter, ((dt * 100) / def.drainMs) * (asleep ? def.asleepRate : 1));
}

/** Takes `points` off a meter at once (tilling, town-ryd.2), down to 0; returns as `drain` does. */
export function spend(meter: Meter, points: number): Level | undefined {
  const before = storedLevel(meter);
  meter.value = Math.max(0, meter.value - points);
  meter.level = nextLevel(before, meter.value);
  return meter.level > before ? (meter.level as Level) : undefined;
}

/** Fills a meter by `points`, up to 100; the band gets better only with a gap (hysteresis). */
export function fill(meter: Meter, points: number): void {
  meter.value = Math.min(100, meter.value + points);
  meter.level = nextLevel(storedLevel(meter), meter.value);
}
