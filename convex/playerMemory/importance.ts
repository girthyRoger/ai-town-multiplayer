// How important a player memory is (town-w80.6): one of five words, least to most, chosen by the
// character's agent when it keeps the memory (player contract 0.3; before it, 0-9).

import { v } from 'convex/values';

export const IMPORTANCE = ['trivial', 'minor', 'notable', 'important', 'vital'] as const;
export type Importance = (typeof IMPORTANCE)[number];

/** Importance when the agent gives none. */
export const DEFAULT_IMPORTANCE: Importance = 'notable';

export const importanceValidator = v.union(
  v.literal('trivial'),
  v.literal('minor'),
  v.literal('notable'),
  v.literal('important'),
  v.literal('vital'),
);

/** Its step, 0 (trivial) to 4 (vital), for ranking. */
export const importanceStep = (importance: Importance) => IMPORTANCE.indexOf(importance);

const WORDS_PROBLEM = `Importance must be one of ${IMPORTANCE.join(', ')} (least to most important); nothing was kept.`;

/** What the agent gave, as a word (any case), or why it can't be kept (a number included). */
export function readImportance(
  given: string | number | undefined,
): { importance: Importance } | { problem: string } {
  if (given === undefined) return { importance: DEFAULT_IMPORTANCE };
  const word = typeof given === 'string' ? given.trim().toLowerCase() : '';
  return (IMPORTANCE as readonly string[]).includes(word)
    ? { importance: word as Importance }
    : { problem: WORDS_PROBLEM };
}
