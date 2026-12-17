// Needs (town-a4x.1): a CLI player's meters, each from 100 (fine) to 0, running down with game time.
// Hunger (hunger.ts) and social (social.ts) share the bands: a meter gets worse at 50 or below
// (level 1) and at 25 or below (level 2, critical), and better again only at 60 or above and at
// 35 or above (hysteresis), so a meal cut short or one message doesn't flip it back and forth.
// The level is stored with the value; players are told the band's word, never the number.
import { v } from 'convex/values';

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
