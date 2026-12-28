// The town starts again: it is cleared, and a new one is made. A host asks for it (`testing:startAgain`, town-3fb), or
// it happens by itself, when a server first runs a new edition of the town (aiTown/edition.ts, town-b4k.15).
//
// The old world is gone at once, so that the town answers that it is not set up. The rest goes in the background: a
// table a row in `clearings`, side by side (town-b4k.29), each a batch at a time. The batch that ends the last of them
// makes the new world in the same mutation. So there is no new town while there are rows of the old one, and as long as
// there are, `clearings` says so: whatever stops the batches, `startEdition` sets them going again within a minute.

import { v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id, TableNames } from './_generated/dataModel';
import { MutationCtx, internalMutation } from './_generated/server';
import { USUAL_SCORE } from './aiTown/chapter';
import { EDITION_KEEPS, Keeps, STARTING_AGAIN, TOWN_EDITION, isOldEdition } from './aiTown/edition';
import { insertInput } from './aiTown/insertInput';
import { createDefaultWorld } from './defaultWorld';
import { newCharacter } from './newCharacter';
import { updateTownClocks } from './playerMemory/core';
import { deleteBatch } from './util/deleteBatch';
import { detectMismatchedLLMProvider } from './util/llm';

/** The CLI players in these worlds. */
export const humansOf = (worlds: Array<Doc<'worlds'>>) => worlds.flatMap((w) => w.players).filter((p) => p.human);

/**
 * Starts the town again, whoever is in it. Of the characters, what `keeps` says stays besides who they are. A new
 * chapter begins with the new town if the old one is of an earlier edition.
 */
export async function startTownAgain(ctx: MutationCtx, keeps: Keeps) {
  // As `init` does: better refused now than with everything cleared.
  detectMismatchedLLMProvider();
  const worlds = await ctx.db.query('worlds').collect();
  const statuses = await ctx.db.query('worldStatus').collect();
  const inTown = humansOf(worlds);
  // Everyone leaves: their time in the town stops.
  await updateTownClocks(ctx.db, inTown, [], Date.now());
  // A step under way finds its engine stopped, and saves nothing.
  for (const engine of await ctx.db.query('engines').collect()) {
    await ctx.db.patch(engine._id, { running: false, generationNumber: engine.generationNumber + 1 });
  }
  const characters = await ctx.db.query('characters').collect();
  for (const character of characters) {
    // Someone in the town has the books they came with there, and those they bought since.
    const books = keeps.books ? inTown.find((p) => p.human === character._id)?.books ?? character.books : undefined;
    await ctx.db.replace(character._id, { ...newCharacter(character), ...(books ? { books } : {}) });
  }

  // Asked again while the town is being cleared, this takes over, and what that was to clear and to begin stays so.
  const under = await ctx.db.query('clearings').collect();
  const tables = new Set<TableNames>([
    ...under.map((c) => c.table as TableNames),
    ...(Object.keys(STARTING_AGAIN) as TableNames[]).filter((t) => STARTING_AGAIN[t] === 'cleared' && !keeps.tables.includes(t)),
  ]);
  const next = {
    // Only what is there now: nothing of a new town.
    before: Date.now() + 1,
    chapter: under.some((c) => c.chapter) || statuses.some((s) => s.isDefault && isOldEdition(s)),
    nextId: Math.max(0, ...[...worlds, ...under].map((w) => w.nextId)),
  };
  for (const gone of [...statuses, ...worlds, ...under]) await ctx.db.delete(gone._id);
  for (const table of tables) await clearOn(ctx, await ctx.db.insert('clearings', { table, ...next }));
  return { characters: characters.length, playersTakenOut: inTown.length };
}

/** Schedules the next batch of a table, and notes it. */
async function clearOn(ctx: MutationCtx, clearing: Id<'clearings'>, from?: number) {
  const job = await ctx.scheduler.runAfter(0, internal.startAgain.clearBatch, { clearing });
  await ctx.db.patch(clearing, { job, ...(from === undefined ? {} : { from }) });
}

export const clearBatch = internalMutation({
  args: { clearing: v.id('clearings') },
  handler: async (ctx, args) => {
    const clearing = await ctx.db.get(args.clearing);
    // Done, or taken over.
    if (!clearing) return;
    const last = await deleteBatch(ctx.db, clearing.table as TableNames, clearing);
    if (last !== undefined) return await clearOn(ctx, clearing._id, last);
    await ctx.db.delete(clearing._id);
    if (await ctx.db.query('clearings').first()) return;

    const { worldStatus } = await createDefaultWorld(ctx, clearing.nextId);
    if (clearing.chapter) await insertInput(ctx, worldStatus.worldId, 'startChapter', { score: USUAL_SCORE });
    console.log(`The town is cleared, and there is a new one, of edition ${TOWN_EDITION}${clearing.chapter ? ', with a new chapter' : ''}.`);
  },
});

/**
 * Starts the town again if its world is of an earlier edition, and sees to it that a town being cleared is cleared to
 * the end. Whether it is being cleared: then there is no town, and none is to be made. `init` and the check of every
 * minute (`restartDeadWorlds`) ask first of all, so no host has to.
 */
export async function startEdition(ctx: MutationCtx): Promise<boolean> {
  const clearings = await ctx.db.query('clearings').collect();
  for (const { _id, table, job } of clearings) {
    const state = job && (await ctx.db.system.get(job))?.state.kind;
    if (state === 'pending' || state === 'inProgress') continue;
    console.warn(`Clearing ${table} had stopped (${state ?? 'no job'}): it goes on.`);
    await clearOn(ctx, _id);
  }
  if (clearings.length) return true;

  const old = (await ctx.db.query('worldStatus').collect()).find((s) => s.isDefault && isOldEdition(s));
  if (!old) return false;
  try {
    detectMismatchedLLMProvider();
  } catch (e: any) {
    // Nothing of it is cleared, and it stands still until the host has set this right: no rule of now may run on it (`Game.load`),
    // and players are told that there is no town yet. What the host asks for themselves is refused, with why.
    console.error(`The town stands still until this server's settings are put right: it is of edition ${old.edition ?? 1}, and this server runs ${TOWN_EDITION}, but it is not started again: ${e.message}`);
    return false;
  }
  const { characters, playersTakenOut } = await startTownAgain(ctx, EDITION_KEEPS);
  console.log(
    `The town was of edition ${old.edition ?? 1}, and this server runs ${TOWN_EDITION}: it is being cleared, and a new one with a new chapter follows. ` +
      `${characters} character(s) keep what they remember, whom they know and their books; ${playersTakenOut} were in the town.`,
  );
  return true;
}
