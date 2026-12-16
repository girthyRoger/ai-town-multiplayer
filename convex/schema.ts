import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { agentTables } from './agent/schema';
import { aiTownTables } from './aiTown/schema';
import { conversationId, playerId } from './aiTown/ids';
import { engineTables } from './engine/schema';
import { playerMemoryTables } from './playerMemory/schema';
import { hungerValidator } from './aiTown/hunger';

export default defineSchema({
  music: defineTable({
    storageId: v.string(),
    type: v.union(v.literal('background'), v.literal('player')),
    // The Replicate prediction this track came from, so webhook replays are ignored.
    predictionId: v.optional(v.string()),
  }).index('predictionId', ['predictionId']),

  // Invites for CLI players. Only a hash of each player's secret token is stored;
  // the raw token is shown once to the host by `town:createInvite`. A player's
  // engine `tokenIdentifier` (the public `human` field on world players) is this
  // document's _id, never the token or its hash.
  playerTokens: defineTable({
    tokenHash: v.string(),
    name: v.string(),
    persona: v.optional(v.string()),
    character: v.optional(v.string()),
    // The player's hunger as they left the town, restored when they come back (town-3xm.1).
    hunger: v.optional(hungerValidator),
    // For `town character` (town-3xm.1), all wall time in ms: when the player first joined the
    // town (absent for tokens from before it was kept: their creation time stands in), the time
    // spent in the town on visits that have ended, and when the current visit started.
    startedAt: v.optional(v.number()),
    timeInTown: v.optional(v.number()),
    visitStartedAt: v.optional(v.number()),
  })
    .index('tokenHash', ['tokenHash'])
    .index('name', ['name']),

  messages: defineTable({
    conversationId,
    messageUuid: v.string(),
    author: playerId,
    text: v.string(),
    worldId: v.optional(v.id('worlds')),
  })
    .index('conversationId', ['worldId', 'conversationId'])
    .index('messageUuid', ['conversationId', 'messageUuid']),

  ...agentTables,
  ...aiTownTables,
  ...engineTables,
  ...playerMemoryTables,
});
