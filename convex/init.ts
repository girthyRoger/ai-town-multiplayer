import { v } from 'convex/values';
import { DatabaseReader, MutationCtx, internalMutation } from './_generated/server';
import { Descriptions } from '../data/characterList';
import { createDefaultWorld } from './defaultWorld';
import { insertInput } from './aiTown/insertInput';
import { Id } from './_generated/dataModel';
import { startEdition } from './startAgain';
import { detectMismatchedLLMProvider } from './util/llm';

// Internal: run by the host with `npx convex run init` (or `npm run predev`).
const init = internalMutation({
  args: {
    numAgents: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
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
      return;
    }
    const toCreate = args.numAgents !== undefined ? args.numAgents : Descriptions.length;
    // Asked for none (as every deploy does), there is nothing to find out: whether any are on their way is told by
    // reading every input the engine has had, which after a day of play is past what one call may read (town-v4u.14).
    if (toCreate <= 0) return;
    const shouldCreate = await shouldCreateAgents(
      ctx.db,
      worldStatus.worldId,
      worldStatus.engineId,
    );
    if (shouldCreate) {
      for (let i = 0; i < toCreate; i++) {
        await insertInput(ctx, worldStatus.worldId, 'createAgent', {
          descriptionIndex: i % Descriptions.length,
        });
      }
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

async function shouldCreateAgents(
  db: DatabaseReader,
  worldId: Id<'worlds'>,
  engineId: Id<'engines'>,
) {
  const world = await db.get(worldId);
  if (!world) {
    throw new Error(`Invalid world ID: ${worldId}`);
  }
  if (world.agents.length > 0) {
    return false;
  }
  const unactionedJoinInputs = await db
    .query('inputs')
    .withIndex('byInputNumber', (q) => q.eq('engineId', engineId))
    .order('asc')
    .filter((q) => q.eq(q.field('name'), 'createAgent'))
    .filter((q) => q.eq(q.field('returnValue'), undefined))
    .first();
  if (unactionedJoinInputs) {
    return false;
  }
  return true;
}
