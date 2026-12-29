import { ConvexError, v } from 'convex/values';
import { MutationCtx, internalMutation } from './_generated/server';
import { createDefaultWorld } from './defaultWorld';
import { startEdition } from './startAgain';
import { detectMismatchedLLMProvider } from './util/llm';

// Internal: run by the host with `npx convex run init` (or `npm run predev`). It makes the town if there is none.
//
// The town has no built-in characters, and is to have none (decided 29 Dec 2026, town-v4u.14): everyone in it is a
// player. Upstream's init also added its own, and to learn whether they were already on their way it read every input
// the engine had had, which after a day of play was more than one call may read, and failed the deploy. `numAgents` is
// still taken, as every deploy and the docs pass 0; any other number is refused.
const init = internalMutation({
  args: {
    numAgents: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    if (args.numAgents) throw new ConvexError('This town has no built-in characters: run init with {"numAgents":0}, or with nothing.');
    detectMismatchedLLMProvider();
    // The town is being cleared: a world made now would stand among the rows of the old one.
    if (await startEdition(ctx)) {
      console.log('The town is being cleared, and a new one follows by itself: `npx convex run testing:startedAgain` says when.');
      return;
    }
    const { worldStatus, engine } = await getOrCreateDefaultWorld(ctx);
    if (worldStatus.status !== 'running') {
      console.warn(
        `Engine ${engine._id} is not active! Run "npx convex run testing:resume" to restart it.`,
      );
    }
  },
});
export default init;

async function getOrCreateDefaultWorld(ctx: MutationCtx) {
  const worldStatus = await ctx.db
    .query('worldStatus')
    .filter((q) => q.eq(q.field('isDefault'), true))
    .unique();
  if (worldStatus) {
    const engine = (await ctx.db.get(worldStatus.engineId))!;
    return { worldStatus, engine };
  }

  return await createDefaultWorld(ctx);
}
