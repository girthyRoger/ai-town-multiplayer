// The visiting merchant's goods (town-3fb.18), which nobody in the town can make: what each costs at first, and what is done
// with it. Another is a row here, the goods one in STACK_KINDS (stacks.ts), and its feeling one in FEELINGS (mood.ts).
export const ROCK_CANDY = 'rock candy';
export const LOLLIPOP = 'lollipop';
export const CHOCOLATE = 'chocolate';
export const CANDY_CANE = 'candy cane';
export const POT_OF_TEA = 'pot of tea';
export const WRAPPED_GIFT = 'wrapped gift';

/** How many a pot of tea is for, whoever pours it among them. */
export const TEA_FOR = 4;

export type Treat = {
  /** The first price, in coins. */
  price: number;
  /** One is brought for so many of those who have been in the town. */
  oneFor: number;
  /** What is done with it: eaten by one, poured in a conversation, or given to another. */
  does: 'eat' | 'pour' | 'give';
};
const CANDY: Treat = { price: 10, oneFor: 1, does: 'eat' };
export const TREATS: Record<string, Treat> = {
  [ROCK_CANDY]: CANDY,
  [LOLLIPOP]: CANDY,
  [CHOCOLATE]: CANDY,
  [CANDY_CANE]: CANDY,
  [POT_OF_TEA]: { price: 20, oneFor: TEA_FOR, does: 'pour' },
  [WRAPPED_GIFT]: { price: 30, oneFor: 1, does: 'give' },
};
/** And what is no treat (town-0jt.7), which anyone may buy as much of as they can carry, and always at the same price: until there is somebody in the town who digs it or deals in it. Trial numbers. */
export const STAPLES: Record<string, { price: number; /** How many are brought for each of those who have been in the town. */ each: number }> = { salt: { price: 1, each: 50 } };
export const isStaple = (kind: string) => Object.hasOwn(STAPLES, kind);

export const isTreat = (kind: string) => Object.hasOwn(TREATS, kind);
export const TREAT_KINDS = Object.keys(TREATS);
