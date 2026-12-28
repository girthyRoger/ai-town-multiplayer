// Wear (epics town-p59 and town-beo): how much of a tool, or of what players built, is used up, in percent. How fast each
// wears is in its own table. The numbers are told to nobody; the word for it is.

/** Used up: a tool breaks, and what was built can't be used until it is repaired. */
export const WORN_OUT = 100;
/** From here on it is told: a quarter of its life is left. */
export const NEARLY_WORN_OUT = 75;

export type WearWord = 'nearly worn out' | 'worn out';
/** How something is told to have worn; undefined: nothing is said of it. */
export const wearWord = (wear = 0): WearWord | undefined => (wear >= WORN_OUT ? 'worn out' : wear >= NEARLY_WORN_OUT ? 'nearly worn out' : undefined);

/** How the most worn of some goods is told to have worn; undefined: nothing is said of any. */
export const worstWord = (goods: Iterable<{ wear?: number }>) => wearWord(Math.max(0, ...[...goods].map(({ wear = 0 }) => wear)));

/** A thing that is worn out, or the building that it is in, serves nobody until it is repaired (town-beo.5). */
export const wornOutText = (of: 'thing' | 'building', kind: string) =>
  of === 'thing' ? `This ${kind} is worn out: it wants repair.` : `This building is worn out: until it is repaired, from outside, nothing in it can be used.`;

/**
 * Of the materials of what stands, this share is left as it is taken down, rounded down for each kind. All of them are of what is
 * being built, and of what nobody chose to take down (takeDown.ts).
 */
export const SALVAGE = 0.5;
