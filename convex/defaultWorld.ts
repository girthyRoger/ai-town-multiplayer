import { internal } from './_generated/api';
import type { MutationCtx } from './_generated/server';
import { TOWN_EDITION } from './aiTown/edition';
import { createEngine } from './aiTown/main';
import { ENGINE_ACTION_DURATION } from './constants';
import { defaultWorldMap } from './map';

/**
 * Makes the default world, of this edition and with nobody in it, and starts its engine. There must be none.
 * `nextId`: where the numbers of its players and conversations begin.
 */
export async function createDefaultWorld(ctx: MutationCtx, nextId = 0) {
  const engineId = await createEngine(ctx);
  const engine = (await ctx.db.get(engineId))!;
  const worldId = await ctx.db.insert('worlds', { nextId, agents: [], conversations: [], players: [] });
  const worldStatusId = await ctx.db.insert('worldStatus', {
    engineId,
    isDefault: true,
    lastViewed: Date.now(),
    status: 'running',
    worldId,
    edition: TOWN_EDITION,
  });
  await ctx.db.insert('maps', { worldId, ...defaultWorldMap() });
  await ctx.scheduler.runAfter(0, internal.aiTown.main.runStep, {
    worldId,
    generationNumber: engine.generationNumber,
    maxDuration: ENGINE_ACTION_DURATION,
  });
  return { worldStatus: (await ctx.db.get(worldStatusId))!, engine };
}
