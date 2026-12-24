// The chapter (town-3fb.1): 168 town days on the town's clock, for which coins count. A host starts one
// (`testing:startChapter`); it never starts by itself, and with none running the town says nothing of it.
//
// Its days are the town's days, from morning to morning: day 1 is the town day it starts in, or what is
// left of it. Starting takes everyone's coins to 0. Those away are not touched then: their coins are kept
// with the chapter they left in (`characters.chapter`), and count for nothing once another has begun.
// The same mark says what they have been told, so what they missed is told when they next come in; and of
// the one running, its day and the rule, everyone is told each time they come in (town-3fb.7), the first
// time after it began without them in a fuller wording.
//
// The rules here work on plain data, as in buyers.ts, so the engine and the player API decide alike.

import { Infer, v } from 'convex/values';
import { Clock, timeOfDay } from './clock';
import { Town, command } from './command';

/** How many town days a chapter lasts. */
export const CHAPTER_DAYS = 168;

// The chapter running, or the last one, which has `ended`. `id` tells one chapter from another;
// `firstDay`: the town's day (clock.ts, from 1) that is its day 1.
export const chapterValidator = v.object({
  id: v.number(),
  firstDay: v.number(),
  days: v.number(),
  ended: v.optional(v.boolean()),
});
export type Chapter = Infer<typeof chapterValidator>;

// Kept with a character when they leave the town: the chapter then, and whether it had ended.
export const chapterMarkValidator = v.object({ id: v.number(), ended: v.optional(v.boolean()) });
export type ChapterMark = Infer<typeof chapterMarkValidator>;

export const markOf = ({ id, ended }: Chapter): ChapterMark => ({ id, ...(ended ? { ended } : {}) });

/** The day of the chapter running, from 1, and how many it lasts; undefined: none is running. */
export function chapterDay(chapter: Chapter | undefined, clock: Clock | undefined): { day: number; days: number } | undefined {
  if (!chapter || chapter.ended) return undefined;
  return { day: timeOfDay(clock).day - chapter.firstDay + 1, days: chapter.days };
}

/** The coins of someone away: those of an earlier chapter are gone. */
export const coinsAway = (chapter: Chapter | undefined, saved: { coins?: number; chapter?: ChapterMark }) =>
  chapter && saved.chapter?.id !== chapter.id ? 0 : saved.coins ?? 0;

/** Whether someone away has ever been in the town: both are saved as a visit ends. */
export const hasVisited = (saved: { timeInTown?: number; hunger?: unknown }) => saved.timeInTown !== undefined || saved.hunger !== undefined;

/** "12 coins", "1 coin" */
export const coinsText = (coins: number) => `${coins} ${coins === 1 ? 'coin' : 'coins'}`;

/** A character's own standing (town-3fb.7): their coins, and the day of the chapter running, or null. */
export function standingView(coins: number, chapter: Chapter | undefined, clock: Clock | undefined) {
  const today = chapterDay(chapter, clock);
  if (!today) return { coins, chapter: null, text: `Coins: ${coins}.` };
  const last = today.day === today.days;
  return {
    coins,
    chapter: { ...today, ...(last ? { last } : {}) },
    text: `Coins: ${coins}. Day ${today.day} of ${today.days}${last ? ', the last' : ''}.`,
  };
}

// What a player is told of the chapter. `began`: to those in the town as it does; `running`: to who comes
// into the town during it (town-3fb.7), `beganAway` if it began while they were away and this is the first
// time since. `onEntering`: as they come in, not as it happens. `missed`: it
// began and ended while they were away.
export type ChapterTold =
  | { what: 'began'; day: number; days: number }
  | { what: 'running'; day: number; days: number; onEntering: true; beganAway?: true }
  | { what: 'lastDay'; day: number; days: number }
  | { what: 'ended'; coins: number; onEntering?: boolean; missed?: boolean };

export function chapterText(told: ChapterTold): string {
  switch (told.what) {
    case 'began':
      return `A chapter has begun. It lasts ${told.days} days. What counts is the coins you hold when it ends.`;
    case 'running':
      if (told.beganAway) return `A chapter began while you were away. It lasts ${told.days} days, and this is day ${told.day}. What counts is the coins you hold when it ends.`;
      return `A chapter is running: day ${told.day} of ${told.days}. What counts is the coins you hold when it ends.`;
    case 'lastDay':
      return `It is day ${told.day} of ${told.days}: the chapter ends with this day.`;
    case 'ended':
      if (told.missed) return `A chapter began and ended while you were away. You held ${coinsText(told.coins)} at its end.`;
      return `The chapter has ended${told.onEntering ? ' while you were away' : ''}. You held ${coinsText(told.coins)}.`;
  }
}

/**
 * What someone coming into the town is told: the end of a chapter they have not been told of, and the one
 * running, every time (town-3fb.7): in full the first time after it began while they were away, which it did
 * not for someone new, who had never been in the town. `mark`: the chapter as they left (absent: no chapter yet, or a first
 * visit); `coins`: those they left with; `isNew`: their first visit; `unaware`: the CLI they come in with
 * is told nothing of chapters, so they are told of the one running once theirs is (`tellChapter`).
 */
export function chapterNews(
  chapter: Chapter | undefined,
  clock: Clock,
  { mark, coins, isNew, unaware }: { mark?: ChapterMark; coins: number; isNew?: boolean; unaware?: boolean },
): ChapterTold[] {
  if (!chapter) return [];
  const same = mark?.id === chapter.id;
  const running = chapterDay(chapter, clock);
  const theirs = { what: 'ended' as const, coins, onEntering: true };
  const beganAway = !same && !isNew;
  const now: ChapterTold[] = running && !unaware ? [{ what: 'running', ...running, onEntering: true, ...(beganAway ? { beganAway } : {}) }] : [];
  if (same) return running ? now : mark.ended ? [] : [theirs];
  // They were there for an earlier chapter, and left before it ended.
  const earlier = mark && !mark.ended ? [theirs] : [];
  if (running) return [...earlier, ...now];
  return isNew ? [] : [...earlier, { what: 'ended', coins: 0, onEntering: true, missed: true }];
}

/**
 * What someone in the town is told when their CLI turns out to be told of chapters, which theirs was not until
 * now: of the one running, as if they came in. `beganAway`: it began before this visit, after one they had made before.
 */
export function chapterNewsOnKnowing(chapter: Chapter | undefined, clock: Clock, beganAway?: boolean): ChapterTold[] {
  const running = chapterDay(chapter, clock);
  return running ? [{ what: 'running', ...running, onEntering: true, ...(beganAway ? { beganAway } : {}) }] : [];
}

/** Whether the chapter began while someone now in the town was away, by what is kept of their last visit. */
export const beganWhileAway = (
  chapter: Chapter | undefined,
  saved: { chapter?: ChapterMark; visitStartedAt?: number; timeInTown?: number; hunger?: unknown },
) => !!chapter && hasVisited(saved) && saved.chapter?.id !== chapter.id && (saved.visitStartedAt ?? 0) > chapter.id;

// ---------------------------------------------------------------------------
// What moves it on. Each changes the chapter and, starting it, coins; and answers with what happened. Who is
// told, and the board written up, follow from that in happenings.ts (town-gko.3).
// ---------------------------------------------------------------------------

/** The coins of each CLI player in the town, as it happened. */
type Held = Array<{ playerId: string; coins: number }>;
export type ChapterHappened =
  | { what: 'chapterBegan'; day: number; days: number; held: Held }
  | { what: 'chapterLastDay'; day: number; days: number; held: Held }
  | { what: 'chapterEnded'; held: Held };

/** What the chapter is moved on in: the world, and who is in the town. */
type ChapterTown = Pick<Town, 'world' | 'players'>;

const humans = (town: ChapterTown) => [...town.players()].filter((p) => p.human);
const heldBy = (town: ChapterTown): Held => humans(town).map((p) => ({ playerId: p.id, coins: p.coins ?? 0 }));

/** Everyone holds 0 coins from now on, those away included (`coinsAway`). */
function start(town: ChapterTown & Pick<Town, 'now'>): ChapterHappened[] {
  const { clock, chapter } = town.world;
  // Later than the last one's, whatever the engine's clock says.
  const id = Math.max(town.now, (chapter?.id ?? 0) + 1);
  town.world.chapter = { id, firstDay: timeOfDay(clock).day, days: CHAPTER_DAYS };
  for (const p of humans(town)) p.coins = 0;
  return [{ what: 'chapterBegan', day: 1, days: CHAPTER_DAYS, held: heldBy(town) }];
}

function end(town: ChapterTown, chapter: Chapter): ChapterHappened[] {
  town.world.chapter = { ...chapter, ended: true };
  return [{ what: 'chapterEnded', held: heldBy(town) }];
}

/** A morning has come: the chapter's last one, or the one after it, which ends the chapter. */
export function chapterMorning(town: ChapterTown): ChapterHappened[] {
  const { chapter, clock } = town.world;
  const today = chapterDay(chapter, clock);
  if (!chapter || !today) return [];
  if (today.day > today.days) return end(town, chapter);
  return today.day === today.days ? [{ what: 'chapterLastDay', ...today, held: heldBy(town) }] : [];
}

type StartPlan = { ok: true } | { ok: false; reason: 'running' };
type EndPlan = { ok: true; chapter: Chapter } | { ok: false; reason: 'notRunning' };

// A host's (`testing:startChapter`, `testing:endChapter`): no player function sends them.
export const chapterCommands = {
  startChapter: command({
    args: {},
    plan: ({ world }): StartPlan => (chapterDay(world.chapter, world.clock) ? { ok: false, reason: 'running' } : { ok: true }),
    apply: (town) => start(town),
    error: () => 'A chapter is running',
  }),
  endChapter: command({
    args: {},
    plan: ({ world: { chapter, clock } }): EndPlan => (chapter && chapterDay(chapter, clock) ? { ok: true, chapter } : { ok: false, reason: 'notRunning' }),
    apply: (town, _, { chapter }) => end(town, chapter),
    error: () => 'No chapter is running',
  }),
};
