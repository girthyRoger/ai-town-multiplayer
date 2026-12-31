import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { agentTables } from './agent/schema';
import { aiTownTables } from './aiTown/schema';
import { conversationId, playerId } from './aiTown/ids';
import { engineTables } from './engine/schema';
import { playerMemoryTables } from './playerMemory/schema';
import { hungerValidator } from './aiTown/hunger';
import { socialValidator } from './aiTown/social';
import { energyValidator } from './aiTown/energy';
import { bodyValidator } from './aiTown/body';
import { meterValidator } from './aiTown/needs';
import { goneValidator } from './aiTown/winter';
import { moodValidator } from './aiTown/mood';
import { chapterMarkValidator } from './aiTown/chapter';
import { practiceValidator } from './aiTown/practice';
import { carryingValidator } from './aiTown/stacks';

export default defineSchema({
  music: defineTable({
    storageId: v.string(),
    type: v.union(v.literal('background'), v.literal('player')),
    // The Replicate prediction this track came from, so webhook replays are ignored.
    predictionId: v.optional(v.string()),
  }).index('predictionId', ['predictionId']),

  // Player sign-in (convex/auth.ts, bead town-3e9). Only hashes of codes and tokens are stored.

  // Who may play: email addresses the host approved on the host page (hosts, from the HOST_EMAILS
  // environment variable, may always play). Lower-case.
  approvedEmails: defineTable({
    email: v.string(),
    addedBy: v.string(),
  }).index('email', ['email']),

  // A CLI player's character, owned by one email. A world player's engine `tokenIdentifier` (the
  // public `human` field) is this document's _id. `character` is the look (f1..f8).
  characters: defineTable({
    owner: v.string(),
    name: v.string(),
    persona: v.optional(v.string()),
    character: v.optional(v.string()),
    lastPlayed: v.optional(v.number()),
    // The player's hunger as they left the town, restored when they come back (town-3xm.1).
    hunger: v.optional(hungerValidator),
    // And their social need (town-a4x.1).
    social: v.optional(socialValidator),
    // And their energy (town-4rn.2).
    energy: v.optional(energyValidator),
    // And what their body suffered from (aiTown/body.ts). `health`: of a character who has not been in the town since there are bodies.
    body: v.optional(bodyValidator),
    health: v.optional(meterValidator),
    // And how warm they were, if a hard winter was on (cold.ts).
    warmth: v.optional(meterValidator),
    // They died in one, and can't come back in that chapter (winter.ts).
    gone: v.optional(goneValidator),
    // And their mood (town-eno.1).
    mood: v.optional(moodValidator),
    // And their coins (town-3fb.2); absent: none yet.
    coins: v.optional(v.number()),
    // And the books they have bought (town-0jt.2), by their names in BOOKS; absent: none.
    books: v.optional(v.array(v.string())),
    // And the tools on their belt (town-p59); absent: none.
    belt: v.optional(v.array(carryingValidator)),
    // The game time in good spirits they had in that chapter (town-3fb.17); absent: good days did not count in it.
    goodTime: v.optional(v.number()),
    // Their trade in it, and the work it comes of (town-3fb.21); absent: there were none.
    practice: v.optional(practiceValidator),
    // The chapter they last left the town in (town-3fb.1): the one those coins are of, and what they
    // have been told of it. Absent: there was none.
    chapter: v.optional(chapterMarkValidator),
    // The player contract this character's CLI last spoke (join, listen): the engine can't see a
    // CLI's contract, and some rules depend on it (town-a4x.8: a group with an older CLI stays two).
    contract: v.optional(v.string()),
    // For `town character` (town-3xm.1), all wall time in ms: when the player first joined the
    // town (absent before the first join: the character's creation time stands in), the time
    // spent in the town on visits that have ended, and when the current visit started.
    startedAt: v.optional(v.number()),
    timeInTown: v.optional(v.number()),
    visitStartedAt: v.optional(v.number()),
  })
    .index('name', ['name'])
    .index('owner', ['owner']),

  // A signed-in CLI: one character each. The access token authenticates player calls until
  // accessExpires; the refresh token renews it, is replaced on every use, and lapses at
  // refreshExpires (30 days after the last renewal).
  sessions: defineTable({
    characterId: v.id('characters'),
    accessHash: v.string(),
    accessExpires: v.number(),
    refreshHash: v.string(),
    refreshExpires: v.number(),
  })
    .index('accessHash', ['accessHash'])
    .index('refreshHash', ['refreshHash'])
    .index('characterId', ['characterId']),

  // Refresh tokens already replaced. One presented again means a copy is in use: the session ends.
  retiredRefreshTokens: defineTable({
    hash: v.string(),
    sessionId: v.id('sessions'),
    retiredAt: v.number(),
  })
    .index('hash', ['hash'])
    .index('sessionId', ['sessionId']),

  // A `town login` waiting for its human: the CLI holds the device code, the human types the user
  // code on the sign-in page.
  pairings: defineTable({
    deviceHash: v.string(),
    userCode: v.string(),
    expires: v.number(),
    status: v.union(v.literal('pending'), v.literal('approved'), v.literal('denied')),
    characterId: v.optional(v.id('characters')),
    approvedBy: v.optional(v.string()),
    lastPoll: v.optional(v.number()),
  })
    .index('deviceHash', ['deviceHash'])
    .index('userCode', ['userCode'])
    .index('expires', ['expires']),

  // Wrong user codes entered on the sign-in page, per person, so codes cannot be guessed.
  codeAttempts: defineTable({
    email: v.string(),
    windowStart: v.number(),
    count: v.number(),
  }).index('email', ['email']),

  // What hosts did on the host page.
  hostLog: defineTable({
    host: v.string(),
    action: v.string(),
    detail: v.string(),
  }),

  // The key that signs the sign-in and host pages' form tokens (made once, by the first page view).
  formKeys: defineTable({ key: v.string() }),

  // Whether Cloudflare Access's list of approved emails matches approvedEmails (convex/auth.ts).
  accessListSync: defineTable({
    ok: v.boolean(),
    at: v.number(),
    error: v.optional(v.string()),
  }),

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
