import type { FeelingView } from '../convex/aiTown/mood.ts';

/**
 * A feeling as a spectator reads it. The server words feelings for the player who has them; on the
 * page they are someone else's: "Malnourished: lowers their mood a lot, while they are starving."
 */
export function feelingAboutThem({ cause, effect, lasts }: FeelingView): string {
  const text = `${cause.charAt(0).toUpperCase()}${cause.slice(1)}: ${effect}, ${lasts}.`;
  return text.replace(/\byour\b/g, 'their').replace(/\byou are\b/g, 'they are');
}
