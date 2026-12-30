// What is kept of plans (town-w80.8; plans.ts), and of what counts towards their steps (planCounts.ts). By itself, as the
// schema loads it.
import { Infer, v } from 'convex/values';

const countsValidator = v.object({ of: v.union(v.literal('goods'), v.literal('building')), what: v.string(), number: v.number() });
export type Counts = Infer<typeof countsValidator>;

// `left`: they have closed their own commitment for it, and this many buildings that they had for it then still count.
const takerValidator = v.object({ character: v.string(), name: v.string(), left: v.optional(v.number()) });
const stepValidator = v.object({
  text: v.string(),
  // What the town counts of it, and how much there was of that when it was last counted. Absent: it is told by its words alone.
  counts: v.optional(countsValidator),
  have: v.optional(v.number()),
  // When it was done (wall clock): it reached its number, or was closed with these words. It stays so.
  doneAt: v.optional(v.number()),
  closedWith: v.optional(v.string()),
  // Who has taken it, of a plan on the board.
  takers: v.array(takerValidator),
});
export type Step = Infer<typeof stepValidator>;

/** The table `plans` (plans.ts). */
export const planFields = {
  // The character's id, and the number and words of the commitment.
  player: v.string(),
  n: v.number(),
  text: v.string(),
  open: v.boolean(),
  // Wall clock.
  openedAt: v.number(),
  closedAt: v.optional(v.number()),
  steps: v.array(stepValidator),
  // The step of another's plan that this commitment is for: which plan, which of its steps (from 1), whose it is and what it said.
  takes: v.optional(v.object({ plan: v.id('plans'), step: v.number(), n: v.number(), owner: v.string(), what: v.string() })),
  // It is on the notice board of this world, since then (wall clock).
  pinnedIn: v.optional(v.id('worlds')),
  pinnedAt: v.optional(v.number()),
  // What its character is to be told as they come back.
  waits: v.optional(v.array(v.string())),
};
const planValidator = v.object(planFields);
export type PlanFields = Infer<typeof planValidator>;

const some = v.array(v.object({ kind: v.string(), count: v.number() }));
/**
 * What counts for one character, as the engine last saved it: the goods in their arms, on their belt and in their chests, and
 * those brought to their building sites, with the furniture placed in their buildings; and their buildings that stand.
 */
export const holdingFields = { character: v.string(), goods: some, buildings: some };
const holdingValidator = v.object(holdingFields);
export type Holding = Infer<typeof holdingValidator>;
