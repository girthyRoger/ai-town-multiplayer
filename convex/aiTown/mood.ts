// Mood as feelings (town-eno.2): how a CLI player feels is the sum of what has happened to them
// lately. A feeling has a kind (its cause), a strength that lifts or lowers mood, and either a time
// it lasts or a condition it is held under. It has its full strength until it ends, all at once. A
// character holds at most one of each kind: the same thing again starts its time afresh. Mood is
// neutral, 0, plus the strengths of the feelings held now; nothing drifts.
//
// FEELINGS is the one table of them: a new source is a row, and whatever calls `startFeeling` (a
// timed one) or a line in CONDITIONS (a held one).
//
// Mood is told as one of five words, never as the number, and changes nothing a character can do.
// Nothing told of it says what would lift it: only what happened to them, and how they feel. The
// word is stored with the feelings, as a need's band is (needs.ts), with a gap on the way back.
import { Infer, v } from 'convex/values';
import { DAY_MS } from './clock';
import { storedLevel } from './needs';

/** From the lowest up. */
export const MOOD_WORDS = ['miserable', 'low', 'neutral', 'content', 'happy'] as const;
export type MoodWord = (typeof MOOD_WORDS)[number];
const NEUTRAL_LEVEL = 2;

// Away from neutral (0) the word changes at once, at the first number; back towards it only at the
// second. Below neutral the same, negative: low at -15, miserable at -35.
export const FIRST_AT = 15;
export const FIRST_OVER_AT = 8;
export const SECOND_AT = 35;
export const SECOND_OVER_AT = 28;

type NeedMeter = { value: number; level?: number };
export type Needs = { hunger?: NeedMeter; social?: NeedMeter };
/** What a feeling can be held under, from the bands of the needs (needs.ts): level 1 or 2 of each. */
const CONDITIONS = {
  starving: (n: Needs) => !!n.hunger && storedLevel(n.hunger) === 2,
  lonely: (n: Needs) => !!n.social && storedLevel(n.social) === 1,
  'very lonely': (n: Needs) => !!n.social && storedLevel(n.social) === 2,
};
export type Condition = keyof typeof CONDITIONS;

export type FeelingDef = {
  /** What it comes from, in words. Not told to players yet (town-eno.5). */
  cause: string;
  /** What it adds to mood, up or down. */
  strength: number;
  /** The sentence added to the event that tells of what happened, if any. */
  told?: string;
} & ({ /** Game time it lasts. */ lastsMs: number; while?: undefined } | { /** Held as long as this is so. */ while: Condition; lastsMs?: undefined });

/** Every kind of feeling. INTERIM strengths and times: the real table is town-eno.4. */
export const FEELINGS = {
  sleptOnGround: { cause: 'slept on the ground', strength: -25, lastsMs: DAY_MS, told: 'Sleeping on the ground has lowered your spirits.' },
  malnourished: { cause: 'malnourished', strength: -25, while: 'starving' },
  veryLonely: { cause: 'very lonely', strength: -25, while: 'very lonely' },
  lonely: { cause: 'lonely', strength: -15, while: 'lonely' },
  goodTalk: { cause: 'had a good talk', strength: 5, lastsMs: DAY_MS / 4 },
  sleptInBed: { cause: 'slept in a bed', strength: 10, lastsMs: DAY_MS, told: 'Sleeping in a bed has lifted your spirits.' },
  ateBread: { cause: 'ate a bread', strength: 10, lastsMs: DAY_MS / 4, told: 'The bread lifted your spirits.' },
} as const satisfies Record<string, FeelingDef>;
export type FeelingKind = keyof typeof FEELINGS;
/** The kinds that last a time: those that something happening starts. */
export type TimedKind = { [K in FeelingKind]: (typeof FEELINGS)[K] extends { lastsMs: number } ? K : never }[FeelingKind];

export const isFeelingKind = (kind: string): kind is FeelingKind => Object.hasOwn(FEELINGS, kind);
const feelingDef = (kind: FeelingKind): FeelingDef => FEELINGS[kind];

export type Feeling = { kind: FeelingKind; /** Game time left; none on a held one. */ left?: number };
/** `level`: the word's place in MOOD_WORDS, stored so that it has a gap on the way back. */
export type Mood = { feelings: Feeling[]; level: number };

// As saved: this shape, or the probe's (town-eno.1), one number, which worlds and characters saved
// before this still hold; `loadMood` reads either. A kind is any string here, so a row that is
// later renamed or removed can't stop a saved world from loading.
export const moodValidator = v.union(
  v.object({ feelings: v.array(v.object({ kind: v.string(), left: v.optional(v.number()) })), level: v.number() }),
  v.object({ value: v.number(), level: v.optional(v.number()) }),
);
export type SavedMood = Infer<typeof moodValidator>;

/** Neutral, with no feelings: a character new to mood. */
export const freshMood = (): Mood => ({ feelings: [], level: NEUTRAL_LEVEL });

/** A saved mood. One from the probe is neutral with no feelings; a kind no longer in the table is gone. */
export function loadMood(saved: SavedMood): Mood {
  if (!('feelings' in saved)) return freshMood();
  const feelings = saved.feelings.flatMap(({ kind, left }): Feeling[] => {
    if (!isFeelingKind(kind)) return [];
    const { lastsMs } = feelingDef(kind);
    return [lastsMs === undefined ? { kind } : { kind, left: left ?? lastsMs }];
  });
  return { feelings, level: saved.level };
}

/** Neutral (0) plus the strengths of the feelings held now. */
export const moodValue = (mood: Mood): number => mood.feelings.reduce((sum, f) => sum + FEELINGS[f.kind].strength, 0);

/** The level a value gives with no history. */
function levelOf(value: number): number {
  const steps = Math.abs(value) >= SECOND_AT ? 2 : Math.abs(value) >= FIRST_AT ? 1 : 0;
  return NEUTRAL_LEVEL + Math.sign(value) * steps;
}

/** The level after the value changed, from the level it had. */
function nextLevel(level: number, value: number): number {
  const next = levelOf(value);
  if (level === 0 && next > 0 && value < -SECOND_OVER_AT) return 0;
  if (level <= 1 && next === NEUTRAL_LEVEL && value < -FIRST_OVER_AT) return 1;
  if (level === 4 && next < 4 && value > SECOND_OVER_AT) return 4;
  if (level >= 3 && next === NEUTRAL_LEVEL && value > FIRST_OVER_AT) return 3;
  return next;
}

export const moodWord = (mood: SavedMood): MoodWord => MOOD_WORDS[loadMood(mood).level] ?? 'neutral';

/** Whether a change of word went down: only that can wake a player who is waiting. */
export const moodFell = (was: MoodWord, state: MoodWord) => MOOD_WORDS.indexOf(state) < MOOD_WORDS.indexOf(was);

/** "You feel low." */
export const moodText = (state: MoodWord) => `You feel ${state}.`;

// How the probe's events named what moved mood: events logged before this may still be read.
const PROBE_KINDS: Record<string, FeelingKind> = { bread: 'ateBread', bed: 'sleptInBed', ground: 'sleptOnGround' };
/** The sentence that tells of a feeling starting, if it has one. */
export function feelingText(kind: string): string | undefined {
  const now = PROBE_KINDS[kind] ?? kind;
  return isFeelingKind(now) ? feelingDef(now).told : undefined;
}

/** Something happened: the feeling starts, or its time starts afresh (`left`: a host's own time). */
export function startFeeling(mood: Mood, kind: TimedKind, left: number = FEELINGS[kind].lastsMs): void {
  mood.feelings = [...mood.feelings.filter((f) => f.kind !== kind), { kind, left }];
}

/** `dt` of game time passes: a feeling whose time is up ends. */
export function ageFeelings(mood: Mood, dt: number): void {
  mood.feelings = mood.feelings
    .map((f) => (f.left === undefined ? f : { ...f, left: f.left - dt }))
    .filter((f) => f.left === undefined || f.left > 0);
}

/** Starts and ends the feelings held under a condition, as the needs are now. */
export function holdFeelings(mood: Mood, needs: Needs): void {
  for (const kind of Object.keys(FEELINGS) as FeelingKind[]) {
    const condition = feelingDef(kind).while;
    if (!condition) continue;
    const held = mood.feelings.some((f) => f.kind === kind);
    const holds = CONDITIONS[condition](needs);
    if (holds && !held) mood.feelings.push({ kind });
    if (!holds && held) mood.feelings = mood.feelings.filter((f) => f.kind !== kind);
  }
}

/** Works out the word again from the feelings held now. Returns the word it was, if it changed. */
export function settleWord(mood: Mood): MoodWord | undefined {
  const was = moodWord(mood);
  mood.level = nextLevel(mood.level, moodValue(mood));
  return moodWord(mood) !== was ? was : undefined;
}

/** Why a host can't give a feeling of this kind; undefined when they can. */
export function cantGive(kind: string): string | undefined {
  if (!isFeelingKind(kind)) return `No such feeling: ${kind}. Kinds: ${Object.keys(FEELINGS).join(', ')}`;
  const condition = feelingDef(kind).while;
  return condition && `${kind} is held while a player is ${condition}: set that need instead`;
}
