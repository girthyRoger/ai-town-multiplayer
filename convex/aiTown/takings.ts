// What someone away was paid (town-r1r.4, town-beo.21): for the use of what is theirs, for nights in their beds, for wares of
// theirs; and what was brought for their orders. As they come back they are told so in one line of each kind, with all of it
// together, by the way of all news (`tellNews` in happenings.ts). Who is in the town sees it in their coins and at their counter.
import { Infer, v } from 'convex/values';
import type { Town } from './command';
import { payTo, playerFor } from './debts';
import { told } from './stacks';

const takingsFields = {
  for: v.union(v.literal('use'), v.literal('night'), v.literal('sale'), v.literal('order')),
  // Of an order: that whoever brought the goods was paid, out of what was set aside.
  coins: v.number(),
  // What was sold, or brought.
  goods: v.optional(v.array(v.object({ kind: v.string(), count: v.number() }))),
};
export const takingsToldValidator = v.object({ news: v.literal('takings'), ...takingsFields });
export type TakingsTold = Infer<typeof takingsToldValidator>;
export type Takings = Omit<TakingsTold, 'news'>;
/** Something was paid for, or brought, while whose it is was away. */
export type TookIn = { what: 'tookIn'; character: string; takings: Takings };

type Dealing = Pick<Town, 'world' | 'players'>;
/** What they are to be told of it; nothing while they are in the town. */
export const tookIn = (town: Dealing, character: string, takings: Takings): TookIn[] =>
  playerFor(town, character) ? [] : [{ what: 'tookIn', character, takings }];
/** An owner is paid, in the town or away. */
export function payOwner(town: Dealing, character: string, takings: Takings): TookIn[] {
  payTo(town, character, takings.coins);
  return tookIn(town, character, takings);
}

/** Two of a kind as one. */
export function withTakings(before: TakingsTold | undefined, { goods = [], ...more }: Takings): TakingsTold {
  const all = [...(before?.goods ?? [])];
  for (const { kind, count } of goods) {
    const at = all.findIndex((g) => g.kind === kind);
    if (at < 0) all.push({ kind, count });
    else all[at] = { kind, count: all[at].count + count };
  }
  return { news: 'takings', ...more, coins: more.coins + (before?.coins ?? 0), ...(all.length ? { goods: all } : {}) };
}

const WORDS: Record<Takings['for'], (coins: string, goods: string) => string> = {
  use: (coins) => `others paid you ${coins} for the use of what is yours.`,
  night: (coins) => `others paid you ${coins} for nights in your beds.`,
  sale: (coins, goods) => `you sold ${goods} for ${coins}.`,
  order: (coins, goods) => `others brought ${goods} that you asked for, and were paid ${coins} of those you had set aside. The goods wait at your counter.`,
};
export const takingsText = ({ for: what, coins, goods = [] }: Takings) =>
  `While you were away, ${WORDS[what](told({ kind: 'coins', count: coins }), goods.map((g) => told(g)).join(', '))}`;
