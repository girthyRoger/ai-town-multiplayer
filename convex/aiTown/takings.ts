// What someone away was paid (town-r1r.4, town-beo.21): for the use of what is theirs, for nights in their beds, for wares of
// theirs; and what was brought for their orders; and what they had back of what they paid (refunds.ts). As they come back they are told so in one line of each kind, with all of it
// together, by the way of all news (`tellNews` in happenings.ts); the words are in takingsWords.ts. Who is in the town sees it in their coins and at their counter.
import { Infer, v } from 'convex/values';

const takingsFields = {
  for: v.union(v.literal('use'), v.literal('night'), v.literal('sale'), v.literal('order'), v.literal('refund')),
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
