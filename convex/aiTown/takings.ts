// What someone was paid (town-r1r.4, town-beo.21): for the use of what is theirs, for nights in their beds and lean-tos, for wares of
// theirs; and what was brought for their orders; and what they had back of what they paid (refunds.ts). Who was away is told so as they come back, in one line of each kind, with all of it
// together, by the way of all news (`tellNews` in happenings.ts); who is in the town with what they are told next, likewise (`tellRows` in eventLog.ts). The words are in takingsWords.ts.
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
/** Something was paid for, or brought, for whose it is. */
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
