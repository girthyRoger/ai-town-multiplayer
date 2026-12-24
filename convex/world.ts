import { v } from 'convex/values';
import { MutationCtx, internalMutation, mutation, query } from './_generated/server';
import { Doc } from './_generated/dataModel';
import { ENGINE_ACTION_DURATION, IDLE_WORLD_TIMEOUT, WORLD_HEARTBEAT_INTERVAL } from './constants';
import { playerId } from './aiTown/ids';
import { heldNow, standings, withWaiting } from './aiTown/board';
import { coinsWaiting } from './aiTown/kept';
import { shown } from './aiTown/stacks';
import { chapterDay, loadChapter } from './aiTown/chapter';
import { kickEngine, startEngine, stopEngine } from './aiTown/main';

export const defaultWorldStatus = query({
  handler: async (ctx) => {
    const worldStatus = await ctx.db
      .query('worldStatus')
      .filter((q) => q.eq(q.field('isDefault'), true))
      .first();
    return worldStatus;
  },
});

export const heartbeatWorld = mutation({
  args: {
    worldId: v.id('worlds'),
  },
  handler: async (ctx, args) => {
    const worldStatus = await ctx.db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .first();
    if (!worldStatus) {
      throw new Error(`Invalid world ID: ${args.worldId}`);
    }
    await keepWorldAlive(ctx, worldStatus);
  },
});

// Record that someone is looking at (or playing in) a world so it isn't stopped
// for inactivity, and restart it if it was already stopped for inactivity.
export async function keepWorldAlive(ctx: MutationCtx, worldStatus: Doc<'worldStatus'>) {
  const now = Date.now();

  // Skip the update (and then potentially make the transaction readonly)
  // if it's been viewed sufficiently recently..
  if (!worldStatus.lastViewed || worldStatus.lastViewed < now - WORLD_HEARTBEAT_INTERVAL / 2) {
    await ctx.db.patch(worldStatus._id, {
      lastViewed: Math.max(worldStatus.lastViewed ?? now, now),
    });
  }

  // Restart inactive worlds, but leave worlds explicitly stopped by the developer alone.
  if (worldStatus.status === 'stoppedByDeveloper') {
    console.debug(`World ${worldStatus._id} is stopped by developer, not restarting.`);
  }
  if (worldStatus.status === 'inactive') {
    console.log(`Restarting inactive world ${worldStatus._id}...`);
    await ctx.db.patch(worldStatus._id, { status: 'running' });
    await startEngine(ctx, worldStatus.worldId);
  }
}

export const stopInactiveWorlds = internalMutation({
  handler: async (ctx) => {
    const cutoff = Date.now() - IDLE_WORLD_TIMEOUT;
    const worlds = await ctx.db.query('worldStatus').collect();
    for (const worldStatus of worlds) {
      if (cutoff < worldStatus.lastViewed || worldStatus.status !== 'running') {
        continue;
      }
      console.log(`Stopping inactive world ${worldStatus._id}`);
      await ctx.db.patch(worldStatus._id, { status: 'inactive' });
      await stopEngine(ctx, worldStatus.worldId);
    }
  },
});

export const restartDeadWorlds = internalMutation({
  handler: async (ctx) => {
    const now = Date.now();

    // Restart an engine if it hasn't run for 2x its action duration.
    const engineTimeout = now - ENGINE_ACTION_DURATION * 2;
    const worlds = await ctx.db.query('worldStatus').collect();
    for (const worldStatus of worlds) {
      if (worldStatus.status !== 'running') {
        continue;
      }
      const engine = await ctx.db.get(worldStatus.engineId);
      if (!engine) {
        throw new Error(`Invalid engine ID: ${worldStatus.engineId}`);
      }
      if (engine.currentTime && engine.currentTime < engineTimeout) {
        console.warn(`Restarting dead engine ${engine._id}...`);
        await kickEngine(ctx, worldStatus.worldId);
      }
    }
  },
});

export const worldState = query({
  args: {
    worldId: v.id('worlds'),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) {
      throw new Error(`Invalid world ID: ${args.worldId}`);
    }
    const worldStatus = await ctx.db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', world._id))
      .unique();
    if (!worldStatus) {
      throw new Error(`Invalid world status ID: ${world._id}`);
    }
    const engine = await ctx.db.get(worldStatus.engineId);
    if (!engine) {
      throw new Error(`Invalid engine ID: ${worldStatus.engineId}`);
    }
    // What each character has in their store (town-3fb.4), in the town or not, by name.
    const stores = await Promise.all(
      (world.stores ?? []).map(async ({ store, character, items }) => {
        const id = ctx.db.normalizeId('characters', character);
        const name = (id && (await ctx.db.get(id))?.name) ?? null;
        return { store, name, playerId: world.players.find((p) => p.human === character)?.id ?? null, items: items.map(shown) };
      }),
    );
    const chapter = loadChapter(world.chapter);
    // Who put down what is for the town's own log only (town-3fb.10).
    const { putBy: _, debts: __, kept, ...shownWorld } = world;
    return {
      world: shownWorld,
      engine,
      stores: stores.filter((s) => s.items.length > 0),
      // Who has how many coins now, not as of the board's last writing (town-3fb.6).
      standings: standings(withWaiting(await ctx.db.query('characters').collect(), coinsWaiting(kept ?? [])), heldNow(world.players), chapter, chapter.state !== 'running'),
      // The chapter running: its day and how many it lasts (town-3fb.1); null: none is.
      chapter: chapterDay(world.chapter, world.clock) ?? null,
    };
  },
});

export const gameDescriptions = query({
  args: {
    worldId: v.id('worlds'),
  },
  handler: async (ctx, args) => {
    const playerDescriptions = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .collect();
    const agentDescriptions = await ctx.db
      .query('agentDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .collect();
    const worldMap = await ctx.db
      .query('maps')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .first();
    if (!worldMap) {
      throw new Error(`No map for world: ${args.worldId}`);
    }
    return { worldMap, playerDescriptions, agentDescriptions };
  },
});

export const previousConversation = query({
  args: {
    worldId: v.id('worlds'),
    playerId,
  },
  handler: async (ctx, args) => {
    // Walk the player's history in descending order, looking for a nonempty
    // conversation.
    const members = ctx.db
      .query('participatedTogether')
      .withIndex('playerHistory', (q) => q.eq('worldId', args.worldId).eq('player1', args.playerId))
      .order('desc');

    for await (const member of members) {
      const conversation = await ctx.db
        .query('archivedConversations')
        .withIndex('worldId', (q) => q.eq('worldId', args.worldId).eq('id', member.conversationId))
        .unique();
      if (!conversation) {
        throw new Error(`Invalid conversation ID: ${member.conversationId}`);
      }
      // Nothing said, but something offered (town-3fb.5): that is shown too.
      const traded = await ctx.db
        .query('trades')
        .withIndex('conversation', (q) => q.eq('worldId', args.worldId).eq('conversationId', conversation.id))
        .first();
      if (conversation.numMessages > 0 || traded) {
        return conversation;
      }
    }
    return null;
  },
});
