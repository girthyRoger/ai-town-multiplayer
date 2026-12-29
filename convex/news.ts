// Whether a player has news, for a CLI that subscribes instead of asking every second (town-v4u.7,
// contract 0.4.32). `town watch` and `town wait` subscribe to `latest` over the sync connection and
// call `town:listen` only when its answer changes, and now and then for what comes with time alone.
//
// Keep this module small. Convex loads a function's whole module, with all it imports, on every
// call, so nothing here imports the town's commands, the engine or the event log (town-v4u.6);
// news.test.ts checks that. It reads only rows that change when the player has news: never the
// world's own row, which is saved about every second.
import { v } from 'convex/values';
import { mutation, query, DatabaseReader } from './_generated/server';
import { keepOrLetGo } from './aiTown/lease';

/** As hashToken in util/playerToken.ts (news.test.ts holds the two together). */
async function hashOf(token: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Whose sign-in this is and the town they play in; null when it is no sign-in, or there is no town. */
async function whose(db: DatabaseReader, token: string) {
  if (token.length === 0 || token.length > 256) return null;
  const hash = await hashOf(token);
  const session = await db
    .query('sessions')
    .withIndex('accessHash', (q) => q.eq('accessHash', hash))
    .first();
  if (!session) return null;
  const status = await db
    .query('worldStatus')
    .filter((q) => q.eq(q.field('isDefault'), true))
    .first();
  if (!status) return null;
  return { player: session.characterId as string, worldId: status.worldId };
}

const leaseOf = (db: DatabaseReader, worldId: any, player: string) =>
  db
    .query('listeners')
    .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', player))
    .first();

// Something that changes whenever `town:listen` could answer this player differently, other than
// by time passing: their last event, what they are doing (it sets what wakes them, and says when
// they come and go), and who holds their listening. It says nothing else: a CLI compares it with
// the one before and reads no meaning into it. Null: not signed in, or no town.
export const latest = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const me = await whose(ctx.db, token);
    if (!me) return null;
    const { worldId, player } = me;
    const event = await ctx.db
      .query('playerEvents')
      .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', player))
      .order('desc')
      .first();
    const activity = await ctx.db
      .query('activityLog')
      .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', player))
      .order('desc')
      .first();
    const mark = await ctx.db
      .query('newsMarks')
      .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', player))
      .first();
    const lease = await leaseOf(ctx.db, worldId, player);
    return {
      world: worldId as string,
      event: event?.seq ?? 0,
      // The last event that could wake them (contract 0.4.33): a CLI that knows of it asks `listen` for this, for what
      // they are doing and for who holds their listening, and not for every event.
      wake: mark?.seq ?? 0,
      activity: activity?.at ?? 0,
      // Not when it runs out: that changes at every renewal.
      listener: lease ? [lease.listener, lease.follow, lease.expires === 0, lease.paused?.listener ?? null] : null,
    };
  },
});

// Keeps a listener's hold while its CLI is subscribed and so seldom calls `town:listen`, which is
// what renews it otherwise: the same renewals as there (eventLog.ts, `listen`), and nothing else.
// A listener that is not this player's, or has let go, is left as it is.
// From contract 0.4.33 it also says what `listen` was otherwise called for with nothing to read (town-v4u.13): `after`,
// the last event the listener has shown; `done`, that it lets go, with `timedOut` when it gave up waiting. It answers
// whether the hold was this listener's to keep or let go; if not, the CLI asks `listen`, which says what became of it.
export const keep = mutation({
  args: {
    token: v.string(),
    listener: v.string(),
    after: v.optional(v.number()),
    afterWorld: v.optional(v.string()),
    done: v.optional(v.boolean()),
    timedOut: v.optional(v.boolean()),
  },
  handler: async (ctx, { token, listener, after, afterWorld, done, timedOut }) => {
    const me = await whose(ctx.db, token);
    if (!me) return null;
    const lease = await leaseOf(ctx.db, me.worldId, me.player);
    // As `listen` has it: an `after` of another world's is none.
    const shown = afterWorld === me.worldId ? after : undefined;
    return await keepOrLetGo(ctx.db, lease, me, { listener, after: shown, done, timedOut }, Date.now());
  },
});

// Whether the engine has taken in every command sent up to now (contract 0.4.33, town-v4u.13). A CLI that has just
// sent one subscribes to this and looks once, when `processed` has reached the `last` it was first told, where it
// used to look every 0.4 s until its command showed. It tells the numbers of two inputs and of the player's last event,
// and nothing of the town.
export const taken = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const me = await whose(ctx.db, token);
    if (!me) return null;
    const status = await ctx.db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', me.worldId))
      .first();
    if (!status) return null;
    const engine = await ctx.db.get(status.engineId);
    const last = await ctx.db
      .query('inputs')
      .withIndex('byInputNumber', (q) => q.eq('engineId', status.engineId))
      .order('desc')
      .first();
    const event = await ctx.db
      .query('playerEvents')
      .withIndex('player', (q) => q.eq('worldId', me.worldId).eq('player', me.player))
      .order('desc')
      .first();
    // Running: a town that is stopped takes nothing in, and the CLI is not to wait for it. `event`: the player's last
    // event, so that a CLI which has shown that one already need not ask whether there are more.
    return { last: last?.number ?? -1, processed: engine?.processedInputNumber ?? -1, running: !!engine?.running, world: me.worldId as string, event: event?.seq ?? 0 };
  },
});
