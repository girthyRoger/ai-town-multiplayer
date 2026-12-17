// How important a player memory is (town-w80.6): one of five words, least to most, chosen by the
// character's agent when it keeps the memory. Player contract 0.3 speaks the words; the 0.2 line
// spoke whole numbers 0-9, which map onto the words in pairs (0-1 trivial ... 8-9 vital).

import { v } from 'convex/values';

export const IMPORTANCE = ['trivial', 'minor', 'notable', 'important', 'vital'] as const;
export type Importance = (typeof IMPORTANCE)[number];

/** Importance when the agent gives none. */
export const DEFAULT_IMPORTANCE: Importance = 'notable';

/**
 * As stored. Memories kept before town-w80.6 held 0-9; `migrateImportanceWords` (store.ts) turns
 * them into words, and anything still a number is read as its word.
 */
export const storedImportance = v.union(
  v.number(),
  v.literal('trivial'),
  v.literal('minor'),
  v.literal('notable'),
  v.literal('important'),
  v.literal('vital'),
);

/** The word for a stored importance: a word as it is, a 0-9 number by its pair. */
export function importanceWord(stored: number | string): Importance {
  if (typeof stored === 'number') {
    return IMPORTANCE[Math.min(4, Math.max(0, Math.floor(stored / 2)))];
  }
  return (IMPORTANCE as readonly string[]).includes(stored)
    ? (stored as Importance)
    : DEFAULT_IMPORTANCE;
}

/** Its step, 0 (trivial) to 4 (vital), for ranking. */
export const importanceStep = (stored: number | string) => IMPORTANCE.indexOf(importanceWord(stored));

/** The number a 0.2 CLI is shown: the top of the word's pair (trivial 1 ... notable 5 ... vital 9). */
export const importanceNumber = (stored: number | string) => 2 * importanceStep(stored) + 1;

const WORDS_PROBLEM = `Importance must be one of ${IMPORTANCE.join(', ')} (least to most important); nothing was kept.`;
const NUMBERS_PROBLEM =
  'Importance must be a whole number from 0 (mundane) to 9 (life-changing); nothing was kept.';

/**
 * What the agent gave, as a word, or why it can't be kept. `numbers`: the CLI speaks the 0.2
 * line, which gives whole numbers 0-9; otherwise only the five words (any case) are taken.
 */
export function readImportance(
  given: number | string | undefined,
  numbers: boolean,
): { importance: Importance } | { problem: string } {
  if (given === undefined) return { importance: DEFAULT_IMPORTANCE };
  if (numbers) {
    return typeof given === 'number' && Number.isInteger(given) && given >= 0 && given <= 9
      ? { importance: importanceWord(given) }
      : { problem: NUMBERS_PROBLEM };
  }
  const word = typeof given === 'string' ? given.trim().toLowerCase() : '';
  return (IMPORTANCE as readonly string[]).includes(word)
    ? { importance: word as Importance }
    : { problem: WORDS_PROBLEM };
}
