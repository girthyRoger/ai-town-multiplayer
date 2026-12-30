// The town's clock (town-4rn.1): one for everyone, running on game time (the engine's ticks), so
// it stands still while the town is paused or empty. A day is DAY_MS long and is told as the time
// of day, a word and never a number: morning, afternoon, evening, night.
//
// PHASES is the one table of the day: change a length, or add a time of day, here. Night changes
// nothing for players yet (the user, 20 Dec 2026): it is told and shown.
import { Infer, v } from 'convex/values';

const MINUTE = 60_000;

export type PhaseId = 'morning' | 'afternoon' | 'evening' | 'night';
export type PhaseDef = {
  id: PhaseId;
  /** Game time it lasts. */
  ms: number;
  /** Whether it is dark. How the page lights the town through the day is its own table (src/sky.ts). */
  dark: boolean;
  /** How its start is told: "It is morning.", "Night has fallen." */
  starts: string;
};

/** The day, in order from its start. */
export const PHASES: readonly PhaseDef[] = [
  { id: 'morning', ms: 14 * MINUTE, dark: false, starts: 'It is morning.' },
  { id: 'afternoon', ms: 14 * MINUTE, dark: false, starts: 'It is afternoon.' },
  { id: 'evening', ms: 12 * MINUTE, dark: false, starts: 'It is evening.' },
  { id: 'night', ms: 20 * MINUTE, dark: true, starts: 'Night has fallen.' },
];
export const DAY_MS = PHASES.reduce((sum, p) => sum + p.ms, 0);

// `time`: game time since the start of the first morning. A world from before the clock starts
// at 0, as a new one does. `still`: how much of that time the soil stood still, frozen (cold.ts).
export const clockValidator = v.object({ time: v.number(), still: v.optional(v.number()) });
export type Clock = Infer<typeof clockValidator>;

export const newClock = (): Clock => ({ time: 0 });

/** The time that has gone by for the soil and what grows in it, by which its rows are dated (asOf.ts). */
export const soilTime = (clock: Clock | undefined) => (clock?.time ?? 0) - (clock?.still ?? 0);

export type TimeOfDay = {
  phase: PhaseId;
  dark: boolean;
  /** The day, from 1. */
  day: number;
  /** How far through the day (0 to 1) and through this time of day: for the page's dial. */
  dayProgress: number;
  phaseProgress: number;
};

export function timeOfDay(clock: Clock | undefined): TimeOfDay {
  const time = Math.max(0, clock?.time ?? 0);
  const into = time % DAY_MS;
  let start = 0;
  for (const p of PHASES) {
    if (into < start + p.ms) {
      return {
        phase: p.id,
        dark: p.dark,
        day: Math.floor(time / DAY_MS) + 1,
        dayProgress: into / DAY_MS,
        phaseProgress: (into - start) / p.ms,
      };
    }
    start += p.ms;
  }
  // Not reached: the phases cover the day.
  return {
    phase: PHASES[0].id,
    dark: PHASES[0].dark,
    day: Math.floor(time / DAY_MS) + 1,
    dayProgress: 0,
    phaseProgress: 0,
  };
}

/** The share of the day that has gone, from 0 to 1, for the town's own log (town-3fb.10). */
export const dayGone = (clock: Clock | undefined) => Math.round(timeOfDay(clock).dayProgress * 1000) / 1000;

export const phaseDef = (id: string): PhaseDef | undefined => PHASES.find((p) => p.id === id);

/** Game time from the start of a day to the start of a time of day (for a host setting the clock). */
export function phaseStart(id: PhaseId): number {
  let start = 0;
  for (const p of PHASES) {
    if (p.id === id) return start;
    start += p.ms;
  }
  return 0;
}

/**
 * Moves the clock on by `dt` of game time. Returns the time of day it has become, if it changed
 * (a step longer than a time of day tells only the last).
 */
export function advance(clock: Clock, dt: number): PhaseId | undefined {
  const before = timeOfDay(clock).phase;
  clock.time += Math.max(0, dt);
  const after = timeOfDay(clock).phase;
  return after !== before ? after : undefined;
}

/** What players are told of the time: the word only. */
export const timeView = (clock: Clock | undefined) => ({ phase: timeOfDay(clock).phase });
