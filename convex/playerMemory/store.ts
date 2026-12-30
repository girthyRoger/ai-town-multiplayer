// Player memory (town-w80.1, decisions in town-w80): a CLI character keeps memories in its own
// words (`town remember`) and recalls them (`town recall`). The server never writes or recalls a
// memory on the character's behalf: it stores them, stamps when, where and who, ranks them on
// recall, and says when someone or somewhere the character has memories of comes into view.
//
// Memories fade on the character's own clock (its time in town), the way the built-in characters'
// memories fade on the wall clock (agent/memory.ts, whose ranking this reuses: util/ranking.ts), and are never
// deleted. Asleep, the character can fold fading ones into a new memory (town-w80.3, below).

import { ConvexError, v } from 'convex/values';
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
import { CueKind, MIN_FOLD, fadingMemories, memoryKey, openCommitments, townClock } from './core';
import { doneOf } from '../aiTown/planSteps';
import { planOf } from '../aiTown/plans';
import { memoryWeight, noteFamiliar } from '../aiTown/salience';
import { DEFAULT_IMPORTANCE, IMPORTANCE, Importance, importanceStep, importanceWord } from './importance';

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
    // An open commitment, with its number; or the number of the one this memory closes (town-w80.2).
    commitment?: number;
    closes?: number;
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
    ...(memory.commitment !== undefined ? { n: memory.commitment, open: true } : {}),
    ...(memory.closes !== undefined ? { closes: memory.closes } : {}),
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
  return { _id: id, ...doc };
}

export const memoryText = internalQuery({
  args: { memory: v.id('playerMemories') },
  handler: async (ctx, args) => (await ctx.db.get(args.memory))?.text ?? null,
});

export const storeEmbedding = internalMutation({
  args: { memory: v.id('playerMemories'), embedding: v.array(v.float64()) },
  handler: async (ctx, args) => {
    const memory = await ctx.db.get(args.memory);
    // A memory folded meanwhile is no longer found by meaning (town-w80.3).
    if (memory && !memory.foldedInto) {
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
  // Only open commitments (`town recall --open`, town-w80.2).
  onlyOpen = false,
) {
  const found = await candidatesOf(db, player, mode, key, matches);
  return onlyOpen ? { ...found, memories: found.memories.filter((m) => m.open) } : found;
}

async function candidatesOf(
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
      (m): m is Memory => !!m && !m.foldedInto,
    );
    return { memories, relevance };
  }
  if (mode === 'meaning') {
    const memories: Memory[] = [];
    for (const match of matches) {
      const embedding = await db.get(match._id);
      const memory = embedding && (await db.get(embedding.memory));
      if (memory && memory.player === player && !memory.foldedInto) {
        memories.push(memory);
        relevance.set(memory._id, match._score);
      }
    }
    return { memories, relevance };
  }
  // A memory folded into a newer one no longer comes up: that one stands in for it (town-w80.3).
  const all = (
    await db
      .query('playerMemories')
      .withIndex('player', (q) => q.eq('player', player))
      .collect()
  ).filter((m) => !m.foldedInto);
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
    open?: boolean;
  },
) {
  const clock = await townClock(db, args.player, args.inTown, args.now);
  const { memories, relevance } = await candidates(
    db,
    args.player,
    args.mode,
    args.key,
    args.matches ?? [],
    args.open,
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
  return await Promise.all(recalled.map((m) => shownWhole(db, m, clock)));
}

/**
 * A recalled memory with what makes it a commitment (town-w80.2): open, with its number; or
 * closed, with the words of the memory that closed it. And on a memory that closed one, which.
 */
async function shownWhole(db: DatabaseReader, m: Memory, clock: number) {
  const closing = m.closedBy ? await db.get(m.closedBy) : null;
  const plan = m.open !== undefined && m.n !== undefined ? await planOf(db, m.player, m.n) : null;
  return {
    ...shown(m, clock),
    ...(m.open !== undefined && m.n !== undefined
      ? {
          commitment: m.open
            ? { n: m.n, open: true as const }
            : { n: m.n, open: false as const, closedWith: closing?.text ?? '' },
          ...(plan?.steps.length ? { steps: doneOf(plan.steps) } : {}),
        }
      : {}),
    ...(m.closes !== undefined ? { closes: m.closes } : {}),
  };
}

/** A memory as its character is shown it. `from`: how many older memories it was folded from. */
const shown = (m: Memory, clock: number) => ({
  text: m.text,
  importance: importanceWord(m.importance),
  keptAt: m.keptAt,
  // How long ago in the character's time in town.
  inTownAgoMs: Math.max(0, clock - m.keptClock),
  place: m.place ?? null,
  people: m.people,
  ...(m.from ? { from: m.from.length } : {}),
});

// ---------------------------------------------------------------------------
// Consolidation in the sleep cycle (town-w80.3): asleep, the character can go over its fading
// memories (`town dream`) and fold some into one new memory in its own words. The server offers
// the material and never chooses or writes: it lists what is fading, and on a fold it keeps the
// new memory, files it where the folded ones were filed, and leaves those out of recall from then
// on. Nothing is deleted or reworded.
// ---------------------------------------------------------------------------

/** Fading memories listed at a time, and the most one fold takes. */
export const MAX_FADING = 10;

/**
 * The fading memories, the longest unrecalled first, each with the number the character folds it
 * by (given here, the first time it is listed, and kept). Listing them is not recalling them:
 * they go on fading.
 */
export async function listFading(db: DatabaseWriter, player: string, clock: number) {
  const { all, fading } = await fadingMemories(db, player, clock);
  let last = Math.max(0, ...all.map((m) => m.n ?? 0));
  const listed = fading.slice(0, MAX_FADING);
  for (const m of listed) {
    if (m.n === undefined) {
      m.n = ++last;
      await db.patch(m._id, { n: m.n });
    }
  }
  return {
    fading: fading.length,
    memories: listed.map((m) => ({ n: m.n!, ...shown(m, clock), recalls: m.recalls })),
  };
}

/**
 * Fold fading memories, by their numbers, into one new memory in the character's words. It is
 * filed under the people and places they were filed under and those its text names, and is as
 * important as the most important of them unless the character says otherwise.
 */
export async function foldMemories(
  db: DatabaseWriter,
  scheduler: Scheduler,
  fold: {
    player: string;
    text: string;
    importance?: Importance;
    from: number[];
    mentions?: Array<[CueKind, string]>;
    now: number;
    clock: number;
  },
) {
  const numbers = [...new Set(fold.from)];
  if (numbers.length < MIN_FOLD) {
    throw new ConvexError(
      `A dream folds at least ${MIN_FOLD} of your fading memories into one: give their numbers; nothing was kept.`,
    );
  }
  if (numbers.length > MAX_FADING) {
    throw new ConvexError(
      `A dream folds at most ${MAX_FADING} memories into one (you gave ${numbers.length}); nothing was kept.`,
    );
  }
  const { fading } = await fadingMemories(db, fold.player, fold.clock);
  const sources = numbers.map((n) => fading.find((m) => m.n === n));
  const unknown = numbers.filter((_, i) => !sources[i]);
  // An open commitment is never folded (town-w80.2): its character closes it first. It is not
  // among the fading memories, so its number is told apart here.
  const { all } = unknown.length ? await memoriesOf(db, fold.player) : { all: [] };
  const stillOpen = unknown.filter((n) => all.some((m) => m.open && m.n === n));
  if (stillOpen.length) {
    throw new ConvexError(
      stillOpen.length > 1
        ? `${stillOpen.join(', ')} are open commitments, not fading memories. Close them first; nothing was kept.`
        : `${stillOpen[0]} is an open commitment, not a fading memory. Close it first; nothing was kept.`,
    );
  }
  if (unknown.length) {
    throw new ConvexError(
      `${unknown.join(', ')} ${unknown.length > 1 ? 'are' : 'is'} not among your fading memories; nothing was kept.`,
    );
  }
  const folded = sources as Memory[];
  // Who it is about: the people the folded memories were filed under, by the names stamped on
  // them, and the people its own text names.
  const cues = (
    await db
      .query('playerMemoryCues')
      .withIndex('cue', (q) => q.eq('player', fold.player))
      .collect()
  ).filter((c) => folded.some((m) => m._id === c.memory));
  const about = new Set(cues.filter((c) => c.kind === 'person').map((c) => c.key));
  const people = folded.flatMap((m) => m.people).filter((p) => about.has(memoryKey(p)));
  people.push(...(fold.mentions ?? []).filter(([kind]) => kind === 'person').map(([, name]) => name));
  const steps = folded.map((m) => importanceStep(m.importance));
  const kept = await keepMemory(db, scheduler, {
    player: fold.player,
    text: fold.text,
    importance: fold.importance ?? IMPORTANCE[Math.max(...steps)],
    people,
    mentions: fold.mentions,
    now: fold.now,
    clock: fold.clock,
  });
  await db.patch(kept._id, { from: folded.map((m) => m._id) });
  // Filed where they were filed: their entries under people and places become the new memory's.
  const filed = new Set((fold.mentions ?? []).map(([kind, name]) => `${kind}:${memoryKey(name)}`));
  for (const cue of cues) {
    const at = `${cue.kind}:${cue.key}`;
    if (filed.has(at)) {
      await db.delete(cue._id);
    } else {
      filed.add(at);
      await db.patch(cue._id, { memory: kept._id });
    }
  }
  for (const m of folded) {
    await db.patch(m._id, { foldedInto: kept._id });
    // No longer found by meaning either; its text stays.
    const embeddings = await db
      .query('playerMemoryEmbeddings')
      .withIndex('memory', (q) => q.eq('memory', m._id))
      .collect();
    for (const e of embeddings) await db.delete(e._id);
  }
  return {
    text: kept.text,
    importance: importanceWord(kept.importance),
    keptAt: kept.keptAt,
    people: kept.people,
    from: folded.length,
  };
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
    open: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => ({
    memories: await recallMemories(ctx.db, { ...args, now: Date.now() }),
    // With only open commitments asked for: how many are open in all.
    ...(args.open ? { total: (await openCommitments(ctx.db, args.player)).open } : {}),
  }),
});

// ---------------------------------------------------------------------------
// Commitments (town-w80.2): what the character is working on or has said it will do. One is a
// memory with an open mark and a number, kept with `town commit`; it stays open, however long,
// until the character closes it with `town close`, in its own words, which are kept as a new
// memory. Only open and closed: what came of it is whatever those words say. The server never
// opens one, sets a target for one, tracks it or closes it.
// ---------------------------------------------------------------------------

type Stamp = {
  player: string;
  text: string;
  importance?: Importance;
  place?: string;
  people: string[];
  partners?: string[];
  mentions?: Array<[CueKind, string]>;
  now: number;
  clock: number;
};

/** The character's memories, and those of them that are commitments, open or closed. */
async function memoriesOf(db: DatabaseReader, player: string) {
  const all = await db
    .query('playerMemories')
    .withIndex('player', (q) => q.eq('player', player))
    .collect();
  return { all, commitments: all.filter((m) => m.open !== undefined) };
}

function findCommitment(commitments: Memory[], n: number, closedToo = false): Memory {
  const commitment = commitments.find((m) => m.n === n);
  if (!commitment) {
    throw new ConvexError(`You have no commitment ${n}${closedToo ? '' : '; nothing was kept'}.`);
  }
  if (!commitment.open && !closedToo) {
    throw new ConvexError(`Commitment ${n} is already closed; nothing was kept.`);
  }
  return commitment;
}
/** One of the character's open commitments, by its number; or one that is closed too. */
export const commitmentOf = async (db: DatabaseReader, player: string, n: number, closedToo = false) =>
  findCommitment((await memoriesOf(db, player)).commitments, n, closedToo);

/**
 * Keep an open commitment, with the next number of the character's: one run of numbers for its
 * commitments and its fading memories (listFading), so a number never means two of them.
 */
export async function openCommitment(db: DatabaseWriter, scheduler: Scheduler, memory: Stamp) {
  const { all, commitments } = await memoriesOf(db, memory.player);
  const n = Math.max(0, ...all.map((m) => m.n ?? 0)) + 1;
  const kept = await keepMemory(db, scheduler, { ...memory, commitment: n });
  return { ...kept, n, open: commitments.filter((m) => m.open).length + 1 };
}

/**
 * Close one of the character's open commitments, by its number: the words are kept as a new
 * memory, filed where the commitment was filed as well, and the commitment is marked closed. Its
 * own text never changes.
 */
export async function closeCommitment(
  db: DatabaseWriter,
  scheduler: Scheduler,
  closing: Stamp & { n: number },
) {
  const { commitments: mine } = await memoriesOf(db, closing.player);
  const commitment = findCommitment(mine, closing.n);
  // Who and where the commitment is about: how it ended is found under them too.
  const filed = (
    await db
      .query('playerMemoryCues')
      .withIndex('cue', (q) => q.eq('player', closing.player))
      .collect()
  ).filter((c) => c.memory === commitment._id);
  const { n, ...stamp } = closing;
  const kept = await keepMemory(db, scheduler, {
    ...stamp,
    mentions: [
      ...(closing.mentions ?? []),
      ...filed.map((c) => [c.kind, c.key] as [CueKind, string]),
    ],
    closes: n,
  });
  await db.patch(commitment._id, { open: false, closedBy: kept._id, closedAt: closing.now });
  return {
    ...kept,
    n,
    commitment: commitment.text,
    open: mine.filter((m) => m.open).length - 1,
  };
}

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
