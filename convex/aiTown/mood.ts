// Mood (town-eno.1): how a CLI player feels, a number from 0 to 100 that rests at 50 and is told as
// one of five words, never as the number. It is a probe: it changes nothing a character can do, and
// this story asks only whether being told of it changes what players choose. So nothing told of it
// says what would lift it: only what happened to them, and how they feel.
//
// Unlike a need (needs.ts) it has two sides: things that happen move it up or down (MOOD_MOVES, the
// one table of them), and left alone it drifts back to neutral from either side, on game time. The
// word is stored with the value, as a need's band is, with the same kind of gap on the way back.
//
// Every number here is a placeholder, for the playtest to settle.
import { Infer, v } from 'convex/values';
import { DAY_MS } from './clock';

/** From the lowest up. */
export const MOOD_WORDS = ['miserable', 'low', 'neutral', 'content', 'happy'] as const;
export type MoodWord = (typeof MOOD_WORDS)[number];
const NEUTRAL_LEVEL = 2;

/** Where a character new to mood starts, and where mood drifts back to. */
export const NEUTRAL = 50;
/** Game time to drift back to neutral from either end; half as long from one move away. */
export const MOOD_DRIFT_MS = DAY_MS;

// Away from neutral the word changes at once, at the first number; back towards it only at the second.
export const LOW_AT = 35;
export const LOW_OVER_AT = 42;
export const MISERABLE_AT = 15;
export const MISERABLE_OVER_AT = 22;
export const CONTENT_AT = 65;
export const CONTENT_OVER_AT = 58;
export const HAPPY_AT = 85;
export const HAPPY_OVER_AT = 78;

/**
 * What moves mood, by how much, and the sentence that tells it, added to the event that already
 * tells of what happened. `bed` and `ground` are where they slept (SLEEP_SPOTS), by day or by
 * night. One move takes neutral to content, or to low; a second soon after, to happy or miserable.
 */
export const MOOD_MOVES = {
  bread: { by: 25, told: 'The bread lifted your spirits.' },
  bed: { by: 25, told: 'Sleeping in a bed has lifted your spirits.' },
  ground: { by: -25, told: 'Sleeping on the ground has lowered your spirits.' },
} as const satisfies Record<string, { by: number; told: string }>;
export type MoodMove = keyof typeof MOOD_MOVES;

// `level`: the word's place in MOOD_WORDS, stored so that it has a gap on the way back.
export const moodValidator = v.object({ value: v.number(), level: v.optional(v.number()) });
export type Mood = Infer<typeof moodValidator>;

/** The level a value gives with no history. */
function levelOf(value: number): number {
  if (value <= MISERABLE_AT) return 0;
  if (value <= LOW_AT) return 1;
  if (value >= HAPPY_AT) return 4;
  if (value >= CONTENT_AT) return 3;
  return NEUTRAL_LEVEL;
}

/** The level after the value changed, from the level it had. */
function nextLevel(level: number, value: number): number {
  const next = levelOf(value);
  if (level === 0 && next > 0 && value < MISERABLE_OVER_AT) return 0;
  if (level <= 1 && next === NEUTRAL_LEVEL && value < LOW_OVER_AT) return 1;
  if (level === 4 && next < 4 && value > HAPPY_OVER_AT) return 4;
  if (level >= 3 && next === NEUTRAL_LEVEL && value > CONTENT_OVER_AT) return 3;
  return next;
}

const storedLevel = (mood: Mood) => mood.level ?? levelOf(mood.value);
const clamp = (value: number) => Math.min(100, Math.max(0, value));

/** A new mood, or one set by a host: the word its value gives, without history. */
export function freshMood(value = NEUTRAL): Mood {
  const at = clamp(value);
  return { value: at, level: levelOf(at) };
}

export const moodWord = (mood: Mood): MoodWord => MOOD_WORDS[storedLevel(mood)];

/** Whether a change of word went down: only that can wake a player who is waiting. */
export const moodFell = (was: MoodWord, state: MoodWord) => MOOD_WORDS.indexOf(state) < MOOD_WORDS.indexOf(was);

/** "You feel low." */
export const moodText = (state: MoodWord) => `You feel ${state}.`;

function setTo(mood: Mood, value: number) {
  const level = storedLevel(mood);
  mood.value = value;
  mood.level = nextLevel(level, value);
}

/** Something that moves mood has happened. Returns whether it moved: at the end of the scale it can't. */
export function moveMood(mood: Mood, move: MoodMove): boolean {
  const before = mood.value;
  setTo(mood, clamp(before + MOOD_MOVES[move].by));
  return mood.value !== before;
}

/** Drifts towards neutral by `dt` of game time, never past it. */
export function driftMood(mood: Mood, dt: number): void {
  const away = mood.value - NEUTRAL;
  const step = Math.min(Math.abs(away), (dt * NEUTRAL) / MOOD_DRIFT_MS);
  setTo(mood, mood.value - Math.sign(away) * step);
}
