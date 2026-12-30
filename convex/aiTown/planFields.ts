// What is kept of plans (town-w80.8; plans.ts). By itself, as the schema loads it.
import { Infer, v } from 'convex/values';

const takerValidator = v.object({ character: v.string(), name: v.string() });
const stepValidator = v.object({
  text: v.string(),
  // When it was done (wall clock): its character closed it, with these words.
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
