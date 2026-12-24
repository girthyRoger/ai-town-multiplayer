// The parts of player memory that the game engine and the event log use: the characters' time-in-town
// clocks and whether a character has memories of someone or somewhere (the familiarity hint).
//
// The spectator page bundles the engine (aiTown/game.ts) and the event log, so this module imports
// only types: no Convex functions, generated API, scheduler or LLM code, which would put
// server-only code (and its bare `process.env`) in the browser. Everything else is in store.ts.

import type { DatabaseReader, DatabaseWriter } from '../_generated/server';

export type CueKind = 'person' | 'place';

/** A name as memories are filed under it: case and a leading "the" don't matter. */
export function memoryKey(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/\s+/g, ' ');
}

// ---------------------------------------------------------------------------
// The character's clock: time in town
// ---------------------------------------------------------------------------

/**
 * The character's time in town (ms) now. Starts the clock if the character is in the town and it
 * isn't running (a character who joined before clocks existed), and stops it if it is still
 * running though the character has left.
 */
export async function townClock(db: DatabaseWriter, player: string, inTown: boolean, now: number) {
  const clock = await db
    .query('townClocks')
    .withIndex('player', (q) => q.eq('player', player))
    .first();
  if (!clock) {
    if (inTown) {
      await db.insert('townClocks', { player, banked: 0, since: now });
    }
    return 0;
  }
  const running = clock.since !== undefined;
  const elapsed = clock.banked + (running ? Math.max(0, now - clock.since!) : 0);
  if (inTown && !running) {
    await db.patch(clock._id, { since: now });
  } else if (!inTown && running) {
    await db.patch(clock._id, { banked: elapsed, since: undefined });
  }
  return elapsed;
}

/** The character's time in town (ms) now, read only: for queries. */
export async function readTownClock(db: DatabaseReader, player: string, now: number) {
  const clock = await db
    .query('townClocks')
    .withIndex('player', (q) => q.eq('player', player))
    .first();
  if (!clock) return 0;
  return clock.banked + (clock.since !== undefined ? Math.max(0, now - clock.since) : 0);
}

/**
 * Fading memories (town-w80.3): those the character has neither kept nor recalled for this long
 * of its time in town, two of the town's days. They are what it can fold into a newer memory in
 * its sleep.
 */
export const FADING_AFTER = 2 * 60 * 60 * 1000;
/** The fewest memories a fold takes: one alone would only be reworded. */
export const MIN_FOLD = 2;

type Fadable = { lastRecalledClock: number; keptAt: number; foldedInto?: unknown };
export const isFading = (m: Fadable, clock: number) =>
  !m.foldedInto && clock - m.lastRecalledClock >= FADING_AFTER;

/** The character's fading memories, the longest unrecalled first. */
export async function fadingMemories(db: DatabaseReader, player: string, clock: number) {
  const all = await db
    .query('playerMemories')
    .withIndex('player', (q) => q.eq('player', player))
    .collect();
  return {
    all,
    fading: all
      .filter((m) => isFading(m, clock))
      .sort((a, b) => a.lastRecalledClock - b.lastRecalledClock || a.keptAt - b.keptAt),
  };
}

/**
 * How many fading memories a sleeper is told of: a count, never what they are, and nothing when
 * there are too few to fold.
 */
export async function fadingCount(db: DatabaseReader, player: string, clock: number) {
  const { fading } = await fadingMemories(db, player, clock);
  return fading.length >= MIN_FOLD ? fading.length : 0;
}

/** The time-in-town clocks of CLI characters who came into or left the world in one save. */
export async function updateTownClocks(
  db: DatabaseWriter,
  before: Array<{ id: string; human?: string }>,
  after: Array<{ id: string; human?: string }>,
  now: number,
) {
  const humans = (players: typeof before) =>
    new Set(players.map((p) => p.human).filter((h): h is string => !!h));
  const was = humans(before);
  const is = humans(after);
  for (const player of is) {
    if (!was.has(player)) await townClock(db, player, true, now);
  }
  for (const player of was) {
    if (!is.has(player)) await townClock(db, player, false, now);
  }
}

/** Whether the character has any memory of this person or place. */
export async function hasMemoriesOf(
  db: DatabaseReader,
  player: string,
  kind: CueKind,
  name: string,
) {
  const cue = await db
    .query('playerMemoryCues')
    .withIndex('cue', (q) => q.eq('player', player).eq('kind', kind).eq('key', memoryKey(name)))
    .first();
  return !!cue;
}
