// Player memory (town-w80.1, decisions in town-w80): a CLI character keeps memories in its own
// words (`town remember`) and recalls them (`town recall`). The server never writes or recalls a
// memory on the character's behalf: it stores them, stamps when, where and who, ranks them on
// recall, and says when someone or somewhere the character has memories of comes into view.
//
// Memories fade on the character's own clock (its time in town), the way the built-in characters'
// memories fade on the wall clock (agent/memory.ts, whose ranking this reuses: util/ranking.ts), and are never
// deleted.

import { v } from 'convex/values';
import type { Scheduler } from 'convex/server';
import {
  DatabaseReader,
  DatabaseWriter,
  internalAction,
  internalMutation,
  internalQuery,
} from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import { fetchEmbedding } from '../util/llm';
import { makeRange, normalize } from '../util/ranking';
import { CueKind, memoryKey, townClock } from './core';
import { memoryWeight, noteFamiliar } from '../aiTown/salience';
import { DEFAULT_IMPORTANCE, Importance, importanceStep, importanceWord } from './importance';

/** Longest memory, in characters. */
export const MAX_MEMORY_LENGTH = 1000;
/** Memories one recall returns, unless the agent asks for more (up to MAX_RECALL). */
export const DEFAULT_RECALL = 3;
export const MAX_RECALL = 10;
/** Vector search fetches this many times the memories wanted, to rank them by more than meaning. */
const RECALL_OVERFETCH = 10;
const HOUR = 60 * 60 * 1000;

type Memory = Doc<'playerMemories'>;

// ---------------------------------------------------------------------------
// Keeping
// ---------------------------------------------------------------------------

/** Why a memory can't be kept as given, or null. */
export function checkMemory(text: string): string | null {
  if (!text.trim()) {
    return 'Nothing to remember: give the memory in your own words.';
  }
  if (text.length > MAX_MEMORY_LENGTH) {
    return `A memory can be at most ${MAX_MEMORY_LENGTH} characters (this one is ${text.length}); nothing was kept.`;
  }
  return null;
}

/** A memory as a reason the character knows each person who was there (town-a4x.5). */
async function noteMemory(
  db: DatabaseWriter,
  player: string,
  memory: { _id: Id<'playerMemories'>; people: string[]; importance: number | string },
  clock: number,
) {
  for (const name of memory.people) {
    await noteFamiliar(db, player, name, {
      ref: `memory:${memory._id}`,
      weight: memoryWeight(importanceStep(memory.importance)),
      clock,
    });
  }
}

/** Keep a memory the character chose to keep, filed under the people and place stamped on it. */
export async function keepMemory(
  db: DatabaseWriter,
  scheduler: Scheduler,
  memory: {
    player: string;
    text: string;
    importance?: Importance;
    place?: string;
    // Who was there: everyone in view, shown with the memory.
    people: string[];
    // Who it is about, besides those its text names: the conversation partner. It is filed under
    // these, its place and its mentions; not under everyone in view (town-w80.4).
    partners?: string[];
    // People and places the text names: it is filed under them too.
    mentions?: Array<[CueKind, string]>;
    now: number;
    clock: number;
  },
) {
  const people = [...new Map(memory.people.map((p) => [memoryKey(p), p])).values()];
  const doc = {
    player: memory.player,
    text: memory.text.trim(),
    importance: memory.importance ?? DEFAULT_IMPORTANCE,
    keptAt: memory.now,
    keptClock: memory.clock,
    ...(memory.place ? { place: memory.place } : {}),
    people,
    lastRecalledClock: memory.clock,
    recalls: 0,
  };
  const id = await db.insert('playerMemories', doc);
  const all: Array<[CueKind, string]> = (memory.partners ?? []).map((p) => ['person', p]);
  if (memory.place) all.push(['place', memory.place]);
  all.push(...(memory.mentions ?? []));
  const cues = new Map(
    all.map(([kind, name]) => [`${kind}:${memoryKey(name)}`, [kind, name] as const]),
  );
  for (const [kind, name] of cues.values()) {
    await db.insert('playerMemoryCues', {
      player: memory.player,
      kind,
      key: memoryKey(name),
      memory: id,
    });
  }
  await scheduler.runAfter(0, internal.playerMemory.store.embedMemory, { memory: id });
  // Everyone there now counts towards how well the character knows them (town-a4x.5).
  await noteMemory(db, memory.player, { _id: id, ...doc }, memory.clock);
  return doc;
}

export const memoryText = internalQuery({
  args: { memory: v.id('playerMemories') },
  handler: async (ctx, args) => (await ctx.db.get(args.memory))?.text ?? null,
});

export const storeEmbedding = internalMutation({
  args: { memory: v.id('playerMemories'), embedding: v.array(v.float64()) },
  handler: async (ctx, args) => {
    const memory = await ctx.db.get(args.memory);
    if (memory) {
      await ctx.db.insert('playerMemoryEmbeddings', { player: memory.player, ...args });
    }
  },
});

// The embedding is made just after the memory is kept. If the embedding model can't be reached,
// the memory is still kept and recalled by person, place or text, only not by meaning.
// While the embedding model is down a memory is still kept (and found by words); its embedding
// is tried again after 1, 4, 16, 64 and 256 minutes, so it can be found by meaning later.
const EMBED_RETRIES = 5;
export const embedMemory = internalAction({
  args: { memory: v.id('playerMemories'), attempt: v.optional(v.number()) },
  handler: async (ctx, { memory, attempt = 0 }) => {
    const text = await ctx.runQuery(internal.playerMemory.store.memoryText, { memory });
    if (text === null) return;
    try {
      const { embedding } = await fetchEmbedding(text);
      await ctx.runMutation(internal.playerMemory.store.storeEmbedding, { memory, embedding });
    } catch (e) {
      const retry = attempt < EMBED_RETRIES;
      console.error(
        `No embedding for memory ${memory}${retry ? ', trying again' : ''}: ${(e as Error).message}`,
      );
      if (retry) {
        await ctx.scheduler.runAfter(
          4 ** attempt * 60_000,
          internal.playerMemory.store.embedMemory,
          {
            memory,
            attempt: attempt + 1,
          },
        );
      }
    }
  },
});

// ---------------------------------------------------------------------------
// Familiarity
// ---------------------------------------------------------------------------

/** The names in `names` that `text` mentions (as whole words; case and a leading "the" aside). */
export function mentioned(text: string, names: string[]) {
  const words = ` ${memoryKey(text).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return names.filter((name) => {
    const key = memoryKey(name)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    return key.length > 0 && words.includes(` ${key} `);
  });
}

/**
 * The least relevance (cosine similarity) a memory needs to be recalled by meaning: without it,
 * the nearest memory comes back for any words at all. 0.45 suits the default embedding model
 * (Ollama's mxbai-embed-large: related 0.48-0.67, unrelated 0.31-0.39 in a local run); another
 * model can set MEMORY_MIN_RELEVANCE.
 */
export function minRelevance() {
  const set = Number(process.env.MEMORY_MIN_RELEVANCE);
  return Number.isFinite(set) && process.env.MEMORY_MIN_RELEVANCE ? set : 0.45;
}

/**
 * Where a memory is kept, from the places in view (nearest first): the nearest place that isn't a
 * road, if it is within NEAR_PLACE tiles or no farther than the nearest road; otherwise the nearest
 * place. Roads are long and pass close to most of the town, so the nearest place is often a road
 * the character is only beside (a talk at the oak grove was kept 'at the north road').
 */
export const NEAR_PLACE = 4;
export function memoryPlace(
  places: Array<{ id: string; name: string; distance: number }>,
  roads: Set<string>,
) {
  const [nearest] = places;
  const notRoad = places.find((p) => !roads.has(p.id));
  if (notRoad && notRoad.distance <= Math.max(NEAR_PLACE, nearest.distance)) return notRoad.name;
  return nearest?.name;
}

// ---------------------------------------------------------------------------
// Recalling
// ---------------------------------------------------------------------------

/**
 * Rank memories as the built-in characters do (agent/memory.ts): relevance, importance and
 * recency, each normalised across the candidates, added. Recency decays with the character's time
 * in town since the memory was last recalled (or kept). Ties: the newest first.
 */
export function rankMemories<M extends Memory>(
  memories: M[],
  clock: number,
  relevance?: Map<string, number>,
): M[] {
  const recency = memories.map(
    (m) => 0.99 ** Math.floor(Math.max(0, clock - m.lastRecalledClock) / HOUR),
  );
  const scores = memories.map((m) => relevance?.get(m._id) ?? 0);
  const ranges = {
    relevance: makeRange(scores),
    importance: makeRange(memories.map((m) => importanceStep(m.importance))),
    recency: makeRange(recency),
  };
  return memories
    .map((m, i) => ({
      m,
      score:
        normalize(scores[i], ranges.relevance) +
        normalize(importanceStep(m.importance), ranges.importance) +
        normalize(recency[i], ranges.recency),
    }))
    .sort((a, b) => b.score - a.score || b.m.keptClock - a.m.keptClock || b.m.keptAt - a.m.keptAt)
    .map(({ m }) => m);
}

export const recallMode = v.union(
  v.literal('all'),
  v.literal('person'),
  v.literal('place'),
  v.literal('meaning'),
  v.literal('text'),
);
export type RecallMode = 'all' | 'person' | 'place' | 'meaning' | 'text';

/** The memories a recall looks at, before ranking. */
async function candidates(
  db: DatabaseReader,
  player: string,
  mode: RecallMode,
  key: string | undefined,
  matches: Array<{ _id: Id<'playerMemoryEmbeddings'>; _score: number }>,
) {
  const relevance = new Map<string, number>();
  if (mode === 'person' || mode === 'place') {
    const cues = await db
      .query('playerMemoryCues')
      .withIndex('cue', (q) => q.eq('player', player).eq('kind', mode).eq('key', key!))
      .collect();
    const ids = [...new Set(cues.map((c) => c.memory))];
    const memories = (await Promise.all(ids.map((id) => db.get(id)))).filter(
      (m): m is Memory => !!m,
    );
    return { memories, relevance };
  }
  if (mode === 'meaning') {
    const memories: Memory[] = [];
    for (const match of matches) {
      const embedding = await db.get(match._id);
      const memory = embedding && (await db.get(embedding.memory));
      if (memory && memory.player === player) {
        memories.push(memory);
        relevance.set(memory._id, match._score);
      }
    }
    return { memories, relevance };
  }
  const all = await db
    .query('playerMemories')
    .withIndex('player', (q) => q.eq('player', player))
    .collect();
  if (mode === 'all') {
    return { memories: all, relevance };
  }
  // By text, when meaning can't be used: memories sharing words with the query, the more the better.
  const words = new Set(
    memoryKey(key ?? '')
      .split(/\W+/)
      .filter((w) => w.length > 2),
  );
  for (const m of all) {
    const shared = memoryKey(m.text)
      .split(/\W+/)
      .filter((w) => words.has(w)).length;
    if (shared) relevance.set(m._id, shared);
  }
  return { memories: all.filter((m) => relevance.has(m._id)), relevance };
}

/** Recall: rank the candidates, mark the ones returned as recalled (which keeps them fresh). */
export async function recallMemories(
  db: DatabaseWriter,
  args: {
    player: string;
    mode: RecallMode;
    key?: string;
    matches?: Array<{ _id: Id<'playerMemoryEmbeddings'>; _score: number }>;
    limit: number;
    inTown: boolean;
    now: number;
  },
) {
  const clock = await townClock(db, args.player, args.inTown, args.now);
  const { memories, relevance } = await candidates(
    db,
    args.player,
    args.mode,
    args.key,
    args.matches ?? [],
  );
  const recalled = rankMemories(
    memories,
    clock,
    args.mode === 'meaning' || args.mode === 'text' ? relevance : undefined,
  ).slice(0, args.limit);
  for (const m of recalled) {
    await db.patch(m._id, { lastRecalledClock: clock, recalls: m.recalls + 1 });
    // Recalling refreshes how well the character knows the people in it (town-a4x.5).
    await noteMemory(db, args.player, m, clock);
  }
  return recalled.map((m) => ({
    text: m.text,
    importance: importanceWord(m.importance),
    keptAt: m.keptAt,
    // How long ago in the character's time in town.
    inTownAgoMs: Math.max(0, clock - m.keptClock),
    place: m.place ?? null,
    people: m.people,
  }));
}

export const recall = internalMutation({
  args: {
    player: v.string(),
    mode: recallMode,
    key: v.optional(v.string()),
    matches: v.optional(
      v.array(v.object({ _id: v.id('playerMemoryEmbeddings'), _score: v.number() })),
    ),
    limit: v.number(),
    inTown: v.boolean(),
  },
  handler: async (ctx, args) => recallMemories(ctx.db, { ...args, now: Date.now() }),
});

export { RECALL_OVERFETCH };

// ---------------------------------------------------------------------------
// Migration (town-w80.6): memories kept with importance 0-9 get its word (0-1 trivial, 2-3 minor,
// 4-5 notable, 6-7 important, 8-9 vital). Deploy runs it after every deploy; once nothing is left
// to change it only reads. A batch at a time, each scheduling the next.
// ---------------------------------------------------------------------------

const MIGRATE_BATCH = 200;
export const migrateImportanceWords = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args): Promise<number> => {
    const { page, isDone, continueCursor } = await ctx.db
      .query('playerMemories')
      .paginate({ cursor: args.cursor ?? null, numItems: MIGRATE_BATCH });
    let changed = 0;
    for (const memory of page) {
      if (typeof memory.importance === 'number') {
        await ctx.db.patch(memory._id, { importance: importanceWord(memory.importance) });
        changed++;
      }
    }
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.playerMemory.store.migrateImportanceWords, {
        cursor: continueCursor,
      });
    }
    return changed;
  },
});

/**
 * Familiarity from the memories kept before it existed (town-a4x.5): each memory a reason the
 * character knows each person who was there, as of when it was last recalled. Safe to run again
 * (a memory replaces its own reason). Run once after deploying:
 * npx convex run playerMemory/store:backfillFamiliarity
 */
export const backfillFamiliarity = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args): Promise<number> => {
    const { page, isDone, continueCursor } = await ctx.db
      .query('playerMemories')
      .paginate({ cursor: args.cursor ?? null, numItems: MIGRATE_BATCH });
    for (const memory of page) {
      await noteMemory(ctx.db, memory.player, memory, memory.lastRecalledClock);
    }
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.playerMemory.store.backfillFamiliarity, {
        cursor: continueCursor,
      });
    }
    return page.length;
  },
});
