import { v } from 'convex/values';
import { DatabaseReader, MutationCtx, internalMutation, mutation, query } from './_generated/server';
import { Doc } from './_generated/dataModel';
import { ENGINE_ACTION_DURATION, IDLE_WORLD_TIMEOUT, WORLD_HEARTBEAT_INTERVAL } from './constants';
import { playerId } from './aiTown/ids';
import { boardNow, heldNow, standings, withWaiting, writtenUp } from './aiTown/board';
import type { EventData } from './aiTown/eventLog';
import { isOpen } from './aiTown/debts';
import { timeOfDay } from './aiTown/clock';
import { merchantShown } from './aiTown/merchant';
import { coinsWaiting } from './aiTown/kept';
import { rowsNow } from './aiTown/asOf';
import { Carrying, Shown, shown } from './aiTown/stacks';
import type { Store } from './aiTown/stores';
import { chapterDay, loadChapter } from './aiTown/chapter';
import { kickEngine, startEngine, stopEngine } from './aiTown/main';
import { isCold } from './aiTown/cold';
import { loadCounters, loadPlaced, loadSoil, loadStored } from './aiTown/rows';
import { isOldEdition } from './aiTown/edition';
import { startEdition } from './startAgain';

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
    if (await startEdition(ctx)) return;
    const now = Date.now();

    // Restart an engine if it hasn't run for 2x its action duration.
    const engineTimeout = now - ENGINE_ACTION_DURATION * 2;
    const worlds = await ctx.db.query('worldStatus').collect();
    for (const worldStatus of worlds) {
      // One of an earlier edition would not run (`Game.load`): it waits to be cleared.
      if (worldStatus.status !== 'running' || isOldEdition(worldStatus)) {
        continue;
      }
      const engine = await ctx.db.get(worldStatus.engineId);
      if (!engine) {
        throw new Error(`Invalid engine ID: ${worldStatus.engineId}`);
      }
      if (engine.currentTime && engine.currentTime < engineTimeout) {
        console.warn(`Restarting dead engine ${engine._id}...`);
        await ctx.db.insert('engineLog', { worldId: worldStatus.worldId, at: now, kind: 'foundDead', what: `not run since ${new Date(engine.currentTime).toISOString()}` });
        await kickEngine(ctx, worldStatus.worldId);
      }
    }
  },
});

/** What each character has in some stores, by name, for the page: in the town or not. */
const storesShown = async (db: DatabaseReader, world: Doc<'worlds'>, stores: Store[]) => {
  const all = await Promise.all(
    stores.map(async ({ store, character, items }) => {
      const id = db.normalizeId('characters', character);
      const saved = id && (await db.get(id));
      // `look`: for the face of one who is away.
      return { store, name: saved?.name ?? null, look: saved?.character ?? null, playerId: world.players.find((p) => p.human === character)?.id ?? null, items: alikeAsOne(items.map(onPage)) };
    }),
  );
  return all.filter((s) => s.items.length > 0);
};

type OnPage = Omit<Shown, 'wear'> & { wear?: number };
/** Goods as the page is sent them. `wear`: of a tool or furniture, in whole percent, for the bar that says how much of it is left (town-p59.10). */
function onPage(item: Carrying): OnPage {
  const { wear: _, ...looks } = shown(item);
  const wear = Math.floor(item.wear ?? 0);
  return { ...looks, ...(wear ? { wear } : {}) };
}
/** Those that look the same as one entry: tools, of which there can be more than a reply has room for one by one. */
function alikeAsOne(items: OnPage[]): OnPage[] {
  const all = new Map<string, OnPage>();
  for (const { count, ...looks } of items) {
    const key = JSON.stringify(looks);
    all.set(key, { ...looks, count: count + (all.get(key)?.count ?? 0) });
  }
  return [...all.values()];
}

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
    const chapter = loadChapter(world.chapter);
    // Of a hard winter only that it is on (cold.ts), for the temperatures; what is to come, and who died, is on the board.
    // Who put down what is for the town's own log only (town-3fb.10); who has paid a day's fee, for them alone (town-0jt.3).
    const { putBy: _, debts: __, rents: _rents, allowed: _allowed, jobs: _jobs, posts: _posts, winterSet: _winterSet, winter, kept, merchant, ...rest } = world;
    // What each saw a moment ago is for them alone (town-9uw), and so are the books they have bought (town-0jt.2).
    const shownWorld = { ...rest, ...(merchant ? { merchant: merchantShown(merchant) } : {}), ...(winter && isCold(winter) ? { winter: { day: winter.day, people: winter.people, begun: true } } : {}), players: world.players.map(({ lately: ___, books: _books, ...p }) => p) };
    return {
      world: shownWorld,
      engine,
      // What each character has in their store (town-3fb.4).
      stores: await storesShown(ctx.db, world, world.stores ?? []),
      // Who has how many coins now, not as of the board's last writing (town-3fb.6).
      standings: standings(withWaiting(await ctx.db.query('characters').collect(), coinsWaiting(kept ?? [])), heldNow(world.players), chapter, chapter.state !== 'running'),
      // The chapter running: its day and how many it lasts (town-3fb.1); null: none is.
      chapter: chapterDay(world.chapter, world.clock) ?? null,
    };
  },
});

// The most sales of one day the page is sent, the latest: the stand buys 80 things a day at most.
const SALES_SHOWN = 80;

// What the page's panels show of the town's trading (town-3fb.9, town-3fb.11), asked for only while one is open:
// the board as it is written up, the debts on which something is owed, and what was sold today, the latest first.
export const market = query({
  args: { worldId: v.id('worlds') },
  handler: async (ctx, { worldId }) => {
    const world = await ctx.db.get(worldId);
    if (!world) throw new Error(`Invalid world ID: ${worldId}`);
    const on = await boardNow(ctx.db, world);
    const inTown = (character: string) => world.players.find((p) => p.human === character)?.id ?? null;
    const { day } = timeOfDay(world.clock);
    const rows = await ctx.db
      .query('gameEvents')
      .withIndex('kind', (q) => q.eq('worldId', worldId).eq('kind', 'sold'))
      .order('desc')
      .take(SALES_SHOWN);
    // Each character's sales of a kind to a buyer as one.
    const sales = new Map<string, { buyer: string; name: string; what: string; count: number; coins: number }>();
    for (const { data } of rows as Array<{ data: Extract<EventData, { kind: 'sold' }> & { day: number } }>) {
      if (data.day !== day) continue;
      const { buyer, character, what, count, coins } = data;
      const key = [buyer, character, what].join('|');
      const id = ctx.db.normalizeId('characters', character);
      const name = sales.get(key)?.name ?? (id && (await ctx.db.get(id))?.name) ?? 'someone';
      const before = sales.get(key);
      sales.set(key, { buyer, name, what, count: count + (before?.count ?? 0), coins: coins + (before?.coins ?? 0) });
    }
    return {
      board: writtenUp(on),
      // What characters put up on the board, the latest first (town-8lk.40).
      notices: on.notices,
      debts: (world.debts ?? [])
        .filter((d) => isOpen(d) || d.state === 'unpaid')
        .sort((a, b) => (a.by ?? 1e9) - (b.by ?? 1e9) || a.number - b.number)
        .map(({ number, owes, owed, what, left, by, state }) => ({
          number,
          owes: { name: owes.name, playerId: inTown(owes.character) },
          owed: { name: owed.name, playerId: inTown(owed.character) },
          what,
          left,
          by,
          state,
        })),
      sales: [...sales.values()],
    };
  },
});

// What is saved beside the world document: what players put down, and the soil they tilled. Each row says how it stood as
// of a moment (aiTown/asOf.ts), and the page passes the time since: so all this is sent again only as something happens to it.
// Two queries, each of which reads its table alone, so that neither is sent again as the other's changes.
export const placedNow = query({
  args: { worldId: v.id('worlds') },
  handler: async (ctx, { worldId }) =>
    // Who will sleep where tonight is for the two that it is about; that a bed is let, anyone may see.
    (await loadPlaced(ctx.db, { _id: worldId })).map(({ guest, formerly: _, ...row }) => ({ ...row, ...(guest ? { letUntil: guest.until } : {}) })),
});
export const soilNow = query({
  args: { worldId: v.id('worlds') },
  handler: async (ctx, { worldId }) => loadSoil(ctx.db, { _id: worldId }),
});
// What is for sale and wanted at counters, by whom and at what price (town-beo.21), likewise. What waits at one is told only to whose it is.
export const countersNow = query({
  args: { worldId: v.id('worlds') },
  handler: async (ctx, { worldId }) =>
    (await loadCounters(ctx.db, { _id: worldId })).filter((s) => s.wares.length || s.orders.length).map(({ counter, who, wares, orders, asOf }) => ({ counter, name: who.name, wares, orders, asOf })),
});

// What is in one store that a player put up, a chest in a house (town-mzt.2), for the page's panel of it: asked for only while
// that is open. Watchers may see it, as they see what is in the town's chest: in the same shape, as of the clock that is saved.
export const storedIn = query({
  args: { worldId: v.id('worlds'), store: v.string() },
  handler: async (ctx, { worldId, store }) => {
    const world = await ctx.db.get(worldId);
    if (!world) throw new Error(`Invalid world ID: ${worldId}`);
    const { stores } = rowsNow({ stored: await loadStored(ctx.db, world, store) }, world.clock);
    return storesShown(ctx.db, world, stores);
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
