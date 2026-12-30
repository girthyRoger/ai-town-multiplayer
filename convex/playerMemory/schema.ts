// Player memory (town-w80.1): what a CLI player's character has chosen to remember, in its own
// words. Keyed by the player's character (the `characters` _id, as the event log keys CLI players),
// so memories follow the character across rejoins and worlds. None of these tables is vacuumed
// (crons.ts): a player's memories are never deleted, only ranked lower as they fade, or left out of
// recall once the character has folded them into a newer one (town-w80.3).

import { defineTable } from 'convex/server';
import { v } from 'convex/values';
import { EMBEDDING_DIMENSION } from '../util/llm';
import { storedImportance } from './importance';
import { holdingFields, planFields } from '../aiTown/planFields';

export const playerMemoryTables = {
  playerMemories: defineTable({
    // The `characters` _id of the character this memory belongs to.
    player: v.string(),
    // In the character's own words, as the agent wrote it.
    text: v.string(),
    // trivial, minor, notable, important or vital, given by the agent; notable when it gave none
    // (town-w80.6). Memories kept before then held 0-9 until migrated (importance.ts).
    importance: storedImportance,
    // When it was kept: wall clock, and the character's time in town (ms) at that moment.
    keptAt: v.number(),
    keptClock: v.number(),
    // Where the character was and who was there, recorded by the server (names as shown then).
    place: v.optional(v.string()),
    people: v.array(v.string()),
    // The character's time in town when it was last recalled (or kept), and how often recalled.
    lastRecalledClock: v.number(),
    recalls: v.number(),
    // Consolidation (town-w80.3). `n`: the number the character knows it by, given when it is
    // first listed as fading. `from`: on a memory the character folded older ones into, those
    // memories. `foldedInto`: on a folded memory, the one that stands in for it; it stays stored
    // but no longer comes up in recall or counts for the familiarity hint.
    n: v.optional(v.number()),
    from: v.optional(v.array(v.id('playerMemories'))),
    foldedInto: v.optional(v.id('playerMemories')),
    // A commitment (town-w80.2): what the character is working on or has said it will do, kept
    // with `town commit`. `open`: set on a commitment alone; true until the character closes it
    // (`town close`), false from then; nothing else closes it. It is closed by its `n`, given as
    // it is kept: the same run of numbers as the fading memories', so one number never means two
    // of a character's memories. `closedBy`, `closedAt`: the memory that closed it, in the
    // character's own words, and when (wall clock). `closes`: on that closing memory, the number
    // it closed. (Not to be confused with the engine's `commitment`, what a player is doing right
    // now: aiTown/commitment.ts.)
    open: v.optional(v.boolean()),
    closedBy: v.optional(v.id('playerMemories')),
    closedAt: v.optional(v.number()),
    closes: v.optional(v.number()),
  })
    .index('player', ['player'])
    // Those of a commitment: the open ones are read at every look.
    .index('open', ['player', 'open']),

  // The steps of commitments, and those for a step of another's plan (town-w80.8, aiTown/plans.ts).
  plans: defineTable(planFields)
    .index('open', ['player', 'open'])
    .index('n', ['player', 'n'])
    .index('takes', ['takes.plan'])
    .index('pinnedIn', ['pinnedIn']),
  // What counts towards a step for each character, as the engine last saved it.
  holdings: defineTable(holdingFields).index('character', ['character']),

  // A memory's embedding, written just after it is kept, for recall by meaning.
  playerMemoryEmbeddings: defineTable({
    player: v.string(),
    memory: v.id('playerMemories'),
    embedding: v.array(v.float64()),
  })
    .index('memory', ['memory'])
    .vectorIndex('embedding', {
      vectorField: 'embedding',
      filterFields: ['player'],
      dimensions: EMBEDDING_DIMENSION,
    }),

  // Which memories a person or place was part of, by normalised name: recall by name, and the
  // familiarity hint ("You have memories of Ana."), are one index read.
  playerMemoryCues: defineTable({
    player: v.string(),
    kind: v.union(v.literal('person'), v.literal('place')),
    key: v.string(),
    memory: v.id('playerMemories'),
  }).index('cue', ['player', 'kind', 'key']),

  // Each CLI character's time in town: `banked` ms from past visits, plus now - `since` while it
  // is in the world. Memories fade on this clock, so time away doesn't count.
  townClocks: defineTable({
    player: v.string(),
    banked: v.number(),
    since: v.optional(v.number()),
  }).index('player', ['player']),
};
