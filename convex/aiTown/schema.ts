import { savedGameValidator } from './draughts';
import { familiarityReason } from './salience';
import { boardFields } from './board';
import { boardSeenFields } from './boardNews';
import { noticeFields } from './notices';
import { endedOfferFields } from './trades';
import { editionField } from './edition';
import { v } from 'convex/values';
import { defineTable } from 'convex/server';
import { serializedPlayer } from './player';
import { serializedPlayerDescription } from './playerDescription';
import { serializedAgent } from './agent';
import { serializedAgentDescription } from './agentDescription';
import { placedFields } from './placed';
import { savedPlotValidator } from './soil';
import { soilBlockFields } from './soilBlocks';
import { storedFields } from './stored';
import { counterFields } from './shelves';
import { serializedWorld } from './world';
import { serializedWorldMap } from './worldMap';
import { endedConversationFields } from './conversation';
import { legacyLastWordOutcomeValidator } from './conversationState';
import { conversationId, playerId } from './ids';

export const aiTownTables = {
  // This table has a single document that stores all players, conversations, and agents. This
  // data is small and changes regularly over time.
  // `soil`: nobody reads or writes it, as soil is in `soilBlocks` (town-8lk.18). A deploy checks the worlds that are stored
  // against this schema, and one saved by the release before has it. The release after this one takes it out.
  worlds: defineTable({ ...serializedWorld, soil: v.optional(v.array(savedPlotValidator)) }),

  // What players put into the world without limit, in rows that are written only as something happens to them (asOf.ts):
  // what they built (placed.ts), the goods they keep in it (stored.ts) and have on counters (counters.ts), and the soil they tilled (soilBlocks.ts).
  placed: defineTable({ worldId: v.id('worlds'), ...placedFields }).index('worldId', ['worldId', 'id']),
  stored: defineTable({ worldId: v.id('worlds'), ...storedFields }).index('worldId', ['worldId', 'store']),
  counters: defineTable({ worldId: v.id('worlds'), ...counterFields }).index('worldId', ['worldId', 'id']),
  soilBlocks: defineTable({ worldId: v.id('worlds'), ...soilBlockFields }).index('worldId', ['worldId', 'block']),

  // Worlds can be started or stopped by the developer or paused for inactivity, and this
  // infrequently changing document tracks this world state.
  worldStatus: defineTable({
    worldId: v.id('worlds'),
    isDefault: v.boolean(),
    engineId: v.id('engines'),
    lastViewed: v.number(),
    status: v.union(v.literal('running'), v.literal('stoppedByDeveloper'), v.literal('inactive')),
    edition: editionField,
  }).index('worldId', ['worldId']),

  // While the town is being cleared, to start again (startAgain.ts): a row a table still to clear. `from`: when the
  // last of the rows deleted was made; `before`: only rows made before then go; `job`: the batch that is next. And of
  // the new world, the same in every row: whether a chapter begins in it, and where its ids begin, so that
  // none that a character still remembers is given again.
  clearings: defineTable({
    table: v.string(),
    from: v.optional(v.number()),
    before: v.number(),
    job: v.optional(v.id('_scheduled_functions')),
    chapter: v.boolean(),
    nextId: v.number(),
  }),

  // This table contains the map data for a given world. Since it's a bit larger than the player
  // state and infrequently changes, we store it in a separate table.
  maps: defineTable({
    worldId: v.id('worlds'),
    ...serializedWorldMap,
  }).index('worldId', ['worldId']),

  // Human readable text describing players and agents that's stored in separate tables, just like `maps`.
  playerDescriptions: defineTable({
    worldId: v.id('worlds'),
    ...serializedPlayerDescription,
  }).index('worldId', ['worldId', 'playerId']),
  agentDescriptions: defineTable({
    worldId: v.id('worlds'),
    ...serializedAgentDescription,
  }).index('worldId', ['worldId', 'agentId']),

  //The game engine doesn't want to track players that have left or conversations that are over, since
  // it wants to keep its managed state small. However, we may want to look at old conversations in the
  // UI or from the agent code. So, whenever we delete an entry from within the world's document, we
  // "archive" it within these tables.
  archivedPlayers: defineTable({ worldId: v.id('worlds'), ...serializedPlayer }).index('worldId', [
    'worldId',
    'id',
  ]),
  // Every ended conversation, declined and timed-out invites included, with its ending (town-1oq).
  // Records from before endings were recorded have no reached / endReason; records from the
  // "last word" version have lastWordOutcome instead of afterLeave.
  archivedConversations: defineTable({
    worldId: v.id('worlds'),
    ...endedConversationFields,
    reached: v.optional(endedConversationFields.reached),
    endReason: v.optional(endedConversationFields.endReason),
    lastWordOutcome: v.optional(legacyLastWordOutcomeValidator),
  }).index('worldId', ['worldId', 'id']),
  archivedAgents: defineTable({ worldId: v.id('worlds'), ...serializedAgent }).index('worldId', [
    'worldId',
    'id',
  ]),

  // The agent layer wants to know what the last (completed) conversation was between two players,
  // so this table represents a labelled graph indicating which players have talked to each other.
  participatedTogether: defineTable({
    worldId: v.id('worlds'),
    conversationId,
    player1: playerId,
    player2: playerId,
    ended: v.number(),
  })
    .index('edge', ['worldId', 'player1', 'player2', 'ended'])
    .index('conversation', ['worldId', 'player1', 'conversationId'])
    .index('playerHistory', ['worldId', 'player1', 'ended']),

  // The event log (eventLog.ts, town-s9n). The game's history: every event once, with the players
  // involved and the players told. Append-only; never vacuumed.
  gameEvents: defineTable({
    worldId: v.id('worlds'),
    at: v.number(),
    kind: v.string(),
    players: v.array(v.string()),
    to: v.array(v.string()),
    // The event itself (EventData in eventLog.ts).
    data: v.any(),
  })
    .index('worldId', ['worldId'])
    .index('kind', ['worldId', 'kind']),
  // Each player's own numbered list of the events they were told, trimmed to about the last 500.
  // `player` is the token id of a CLI player (so the list carries on when they rejoin), else the
  // engine player id; `playerId` is the engine id they had when it happened.
  playerEvents: defineTable({
    worldId: v.id('worlds'),
    player: v.string(),
    playerId,
    seq: v.number(),
    event: v.id('gameEvents'),
    // Salience (town-a4x.5), for CLI players: the base score when it was recorded, and its factors.
    score: v.optional(
      v.object({ base: v.number(), intensity: v.number(), relevance: v.number(), proximity: v.number() }),
    ),
    // At delivery: novelty from habituation (town-a4x.6), final = base x novelty, when, and
    // whether it woke a waiting observe.
    novelty: v.optional(v.number()),
    final: v.optional(v.number()),
    deliveredAt: v.optional(v.number()),
    woke: v.optional(v.boolean()),
  }).index('player', ['worldId', 'player', 'seq']),
  // Paused games of draughts (town-7lw.2, draughts.ts): one a pair of characters (`pairOf`), until
  // the two finish it.
  draughtsGames: defineTable({ worldId: v.id('worlds'), pair: v.string(), saved: savedGameValidator }).index('pair', ['worldId', 'pair']),
  // Every offer to trade that has ended, with how (town-3fb.5, trades.ts), for the page.
  trades: defineTable({ worldId: v.id('worlds'), ...endedOfferFields })
    .index('conversation', ['worldId', 'conversationId'])
    .index('from', ['worldId', 'from', 'at'])
    .index('to', ['worldId', 'to', 'at']),
  // What is written up on the board (town-3fb.6, board.ts): one row a world.
  boards: defineTable({ worldId: v.id('worlds'), ...boardFields }).index('worldId', ['worldId']),
  // What characters put up on the board, one each, written by the player API (notices.ts, town-8lk.40).
  notices: defineTable({ worldId: v.id('worlds'), ...noticeFields }).index('character', ['worldId', 'character']).index('tellAt', ['worldId', 'tellAt']),
  // What of the board each character has read, and been told of in passing (boardSaved.ts, town-7wv).
  boardSeen: defineTable({ worldId: v.id('worlds'), ...boardSeenFields }).index('character', ['worldId', 'character']),
  // Each player's memory of what they were told (town-a4x.6): one row per stimulus (kind and
  // source), with its last content, its novelty after the last delivery, and when.
  habituation: defineTable({
    player: v.string(),
    stimulus: v.string(),
    content: v.string(),
    novelty: v.number(),
    at: v.number(),
  }).index('stimulus', ['player', 'stimulus']),
  // How well a CLI character knows someone (town-a4x.5), by the other's name (memoryKey): the
  // reasons, each a memory or a past conversation with its weight and the character's time in
  // town when it was kept or last recalled.
  familiarity: defineTable({
    player: v.string(),
    key: v.string(),
    reasons: v.array(familiarityReason),
  }).index('pair', ['player', 'key']),
  // Each wake of a player observing on contract 0.4 (town-a4x.9), and each one-shot observe that
  // gave up waiting (kind timeout): why, how many events it carried, its size in characters.
  wakeLog: defineTable({
    worldId: v.id('worlds'),
    player: v.string(),
    kind: v.union(v.literal('wake'), v.literal('timeout')),
    at: v.number(),
    reasons: v.array(v.string()),
    events: v.number(),
    size: v.number(),
  }).index('player', ['worldId', 'player', 'kind', 'at']),
  // What went wrong for the engine and what it did about it (town-v4u.11): a call it had to make again, one it gave up,
  // its own restart after failing, and the once-a-minute check finding it dead. The backend keeps only minutes of its own log.
  engineLog: defineTable({
    worldId: v.id('worlds'),
    at: v.number(),
    kind: v.union(v.literal('retried'), v.literal('gaveUp'), v.literal('restarted'), v.literal('foundDead')),
    // Which call, the first line of the error, and how many tries it took or was given.
    what: v.optional(v.string()),
    error: v.optional(v.string()),
    tries: v.optional(v.number()),
    // How many times in a row the engine has started again.
    failures: v.optional(v.number()),
  }).index('worldId', ['worldId', 'at']),
  // The number of each CLI player's last event that could wake them as they then were (town-v4u.13): what a subscribed
  // CLI's check for news follows (news.ts), so that an event held below their shield causes no check.
  newsMarks: defineTable({ worldId: v.id('worlds'), player: v.string(), seq: v.number() }).index('player', ['worldId', 'player']),
  // What each CLI player was doing, when it changed (town-a4x.11: idle fraction).
  activityLog: defineTable({
    worldId: v.id('worlds'),
    player: v.string(),
    at: v.number(),
    activity: v.string(),
  }).index('player', ['worldId', 'player', 'at']),
  // The one listener per player (town-c3a): who holds it, until when (renewed while it runs), and
  // the cursor: the last event delivered.
  listeners: defineTable({
    worldId: v.id('worlds'),
    player: v.string(),
    listener: v.string(),
    follow: v.boolean(),
    since: v.number(),
    expires: v.number(),
    delivered: v.number(),
    // The last event a stream was sent. `delivered` moves only when the stream next asks (so a
    // lost reply is read again); a one-shot or a stream taking over starts after this instead,
    // so it doesn't repeat what the stream was just sent (town-hld.23).
    sent: v.optional(v.number()),
    // When it was sent, and the last of it already pointed out to a one-shot (town-hld.23).
    sentAt: v.optional(v.number()),
    noted: v.optional(v.number()),
    // A stream that steps aside for a one-shot observe instead of stopping (town-hld.1).
    pausable: v.optional(v.boolean()),
    // While a one-shot holds delivery: the stream that stepped aside, and when it last asked for
    // delivery back (so a stream that has gone is not handed delivery).
    paused: v.optional(v.object({ listener: v.string(), since: v.number(), seen: v.number() })),
  }).index('player', ['worldId', 'player']),
};
