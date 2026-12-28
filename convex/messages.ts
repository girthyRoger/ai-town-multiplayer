import { v } from 'convex/values';
import { query } from './_generated/server';
import { conversationId, playerId } from './aiTown/ids';
import { End, Offer, offerStory } from './aiTown/trades';

// Public and read-only: spectators can read every conversation. Players send
// messages with the token-authenticated `town:say`.
export const listMessages = query({
  args: {
    worldId: v.id('worlds'),
    conversationId,
  },
  handler: async (ctx, args) => {
    const messages = await ctx.db
      .query('messages')
      .withIndex('conversationId', (q) =>
        q.eq('worldId', args.worldId).eq('conversationId', args.conversationId),
      )
      .collect();
    const out = [];
    for (const message of messages) {
      const playerDescription = await ctx.db
        .query('playerDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', args.worldId).eq('playerId', message.author))
        .first();
      if (!playerDescription) {
        throw new Error(`Invalid author ID: ${message.author}`);
      }
      out.push({ ...message, authorName: playerDescription.name });
    }
    return out;
  },
});

// Offers to trade and how they ended (town-3fb.5), for the character sheets: those of a conversation, or
// with a player those made outside one, the last `TRADES_SHOWN`; oldest first. One still open has no `end`.
const TRADES_SHOWN = 10;
export const listTrades = query({
  args: {
    worldId: v.id('worlds'),
    of: v.union(v.object({ conversationId }), v.object({ playerId, all: v.optional(v.boolean()) })),
  },
  handler: async (ctx, { worldId, of }) => {
    type Row = Omit<Offer, 'left'> & { end?: End };
    const open: Row[] = (await ctx.db.get(worldId))?.offers ?? [];
    let rows: Row[];
    if ('conversationId' in of) {
      const ended = await ctx.db
        .query('trades')
        .withIndex('conversation', (q) => q.eq('worldId', worldId).eq('conversationId', of.conversationId))
        .collect();
      rows = [...ended, ...open.filter((o) => o.conversationId === of.conversationId)];
    } else {
      const shows = (o: { conversationId?: string }) => !!of.all || !o.conversationId;
      rows = open.filter((o) => shows(o) && [o.from, o.to].includes(of.playerId));
      for (const side of ['from', 'to'] as const) {
        const mine = ctx.db
          .query('trades')
          .withIndex(side, (q) => q.eq('worldId', worldId).eq(side as 'from', of.playerId))
          .order('desc');
        const ended = await (of.all ? mine : mine.filter((q) => q.eq(q.field('conversationId'), undefined)))
          .take(TRADES_SHOWN);
        rows.push(...ended);
      }
    }
    rows.sort((a, b) => a.at - b.at);
    if (!('conversationId' in of)) rows = rows.slice(-TRADES_SHOWN);
    const names = new Map<string, string>();
    for (const id of new Set(rows.flatMap((r) => [r.from, r.to]))) {
      const description = await ctx.db
        .query('playerDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('playerId', id))
        .first();
      names.set(id, description?.name ?? 'someone');
    }
    const nameOf = (id: string) => names.get(id)!;
    return rows.map(({ id, from, to, give, want, job, at, conversationId: talk, end }) => ({
      id,
      from: { playerId: from, name: nameOf(from) },
      to: { playerId: to, name: nameOf(to) },
      give,
      want,
      ...(job ? { job } : {}),
      at,
      ...(talk ? { conversationId: talk } : {}),
      ...(end ? { end } : {}),
      text: offerStory({ from, to, give, want, job }, end, nameOf),
    }));
  },
});
