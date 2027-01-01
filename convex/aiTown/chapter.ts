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
// What counts in it is its `score` (town-3fb.17): the coins held as it ends, or the good days had by then, which it is
// started with and keeps. Of good days the time in good spirits is kept (`goodTime`, with a player and, away, with
// their character), for the host's log and report: no character is told of it. Who has it is, or left, in a chapter won by them; nobody else does.
//
// The rules here work on plain data, as in buyers.ts, so the engine and the player API decide alike.

import { Infer, v } from 'convex/values';
import { Clock, DAY_MS, timeOfDay } from './clock';
import { wellNourished } from './body';
import { Town, command } from './command';
import { permissionsOver } from './permissions';
import { DebtHappened, dayComes, leftUnpaid } from './debts';
import { PostHappened, postsEnded, postsPassed } from './jobPosts';
import { JobHappened, leftUnfinished } from './jobs';
import { forgetPaid } from './kept';
import type { MoodWord } from './mood';
import { Practice, newPractice } from './practice';
import { noRefunds } from './paidFor';
import { endOrders } from './shelves';
import { OfferHappened, datedOver } from './trades';

/** How many town days a chapter lasts. */
export const CHAPTER_DAYS = 168;

export const scoreValidator = v.union(v.literal('coins'), v.literal('goodDays'));
/** What counts in a chapter: the coins held at its end, or the good days had by then. */
export type Score = Infer<typeof scoreValidator>;
/** The score of a chapter that is started with none named (town-3fb.19). */
export const USUAL_SCORE: Score = 'goodDays';

type State = 'none' | 'running' | 'ended';
/** `score`: absent for coins, as in chapters from before there was another. `nutrition`: what people eat counts in it, and not only how much (nutrients.ts); absent in chapters that were begun before there was that, which go on without it to their end. */
type Run = { id: number; firstDay: number; days: number; score?: 'goodDays'; nutrition?: true };
export type Running = Run & { state: 'running' };
/**
 * The town's chapter: none yet, the one running, or the last one, which has ended (town-gko.4). `id` tells one
 * chapter from another; `firstDay`: the town's day (clock.ts, from 1) that is its day 1.
 */
export type Chapter = { state: 'none' } | Running | (Run & { state: 'ended' });
export const NO_CHAPTER: Chapter = { state: 'none' };

// As it is stored in the world: absent for none, and with `ended` once it has. Read by `loadChapter` alone.
export const chapterValidator = v.object({
  id: v.number(),
  firstDay: v.number(),
  days: v.number(),
  score: v.optional(v.literal('goodDays')),
  nutrition: v.optional(v.literal(true)),
  ended: v.optional(v.boolean()),
});
export type StoredChapter = Infer<typeof chapterValidator>;

export function loadChapter(stored: StoredChapter | undefined): Chapter {
  if (!stored) return NO_CHAPTER;
  const { id, firstDay, days, score, nutrition, ended } = stored;
  return { state: ended ? 'ended' : 'running', id, firstDay, days, ...(score ? { score } : {}), ...(nutrition ? { nutrition } : {}) };
}

export function storedChapter(chapter: Chapter): StoredChapter | undefined {
  if (chapter.state === 'none') return undefined;
  const { state, id, firstDay, days, score, nutrition } = chapter;
  return { id, firstDay, days, ...(score ? { score } : {}), ...(nutrition ? { nutrition } : {}), ...(state === 'ended' ? { ended: true } : {}) };
}

/** What tells one chapter from another, and the time before the first from them all: coins are of one of these. */
export const chapterId = (chapter: Chapter) => (chapter.state === 'none' ? 0 : chapter.id);

/** Whether good days are what counts in it, or did in the last one. */
export const byGoodDays = (chapter: Chapter) => chapter.state !== 'none' && chapter.score === 'goodDays';

/** Whether what people eat counts now (nutrients.ts): from the start of a chapter that has it, until another starts. */
export const hasNutrition = (chapter: Chapter) => chapter.state !== 'none' && !!chapter.nutrition;

/** What time in each mood is worth, in good time (town-3fb.17): a day content is one good day, and a day happy two. */
const GOOD_SHARE: Partial<Record<MoodWord, number>> = { content: 1, happy: 2 };
/** The good time that `dt` of game time in the town in this mood gives, while a chapter won by it runs. */
export const goodTimeIn = (chapter: Chapter, mood: MoodWord, dt: number) => (chapter.state === 'running' && byGoodDays(chapter) ? dt * (GOOD_SHARE[mood] ?? 0) : 0);
/** The good days in it that are told: whole ones, a hair's breadth short of one for the rounding of many small steps being one too. */
export const goodDaysOf = (goodTime = 0) => Math.floor((goodTime + 0.01) / DAY_MS);

/** The town's chapter as someone left the town: which it was, and whether it had ended. */
export type ChapterMark = { state: 'none' } | { state: 'running' | 'ended'; id: number };

// As it is kept with their character, and sent back as they come in: absent when there had been none, or they
// have never left. Read by `loadMark` alone.
export const chapterMarkValidator = v.object({ id: v.number(), ended: v.optional(v.boolean()) });
export type StoredMark = Infer<typeof chapterMarkValidator>;

export const loadMark = (stored: StoredMark | undefined): ChapterMark => (stored ? { state: stored.ended ? 'ended' : 'running', id: stored.id } : { state: 'none' });

/** What to keep with someone who leaves now. */
export const markOf = (chapter: Chapter): StoredMark | undefined =>
  chapter.state === 'none' ? undefined : { id: chapter.id, ...(chapter.state === 'ended' ? { ended: true } : {}) };

/** Whether a chapter is the one someone left in. */
const leftIn = (mark: ChapterMark, chapter: Chapter) => mark.state !== 'none' && chapter.state !== 'none' && mark.id === chapter.id;

/** What today is of the chapter running: its day, from 1, and how many it lasts. */
export const dayOf = ({ firstDay, days }: Running, clock: Clock | undefined) => ({ day: timeOfDay(clock).day - firstDay + 1, days });

/** What a day of the town is called: by the chapter whose day it is, as players are told it, or else, before one or after it, as the town's. */
export const dayCalled = (chapter: Chapter, day: number) =>
  chapter.state !== 'none' && day >= chapter.firstDay && day < chapter.firstDay + chapter.days ? `day ${day - chapter.firstDay + 1}` : `town day ${day}`;

/** The same of a saved world, for the page: undefined when none is running. */
export function chapterDay(stored: StoredChapter | undefined, clock: Clock | undefined): { day: number; days: number } | undefined {
  const chapter = loadChapter(stored);
  return chapter.state === 'running' ? dayOf(chapter, clock) : undefined;
}

/** The coins of someone away: those of an earlier chapter are gone. */
export const coinsAway = (chapter: Chapter, saved: { coins?: number; chapter?: StoredMark }) =>
  chapter.state !== 'none' && !leftIn(loadMark(saved.chapter), chapter) ? 0 : saved.coins ?? 0;

/** The good time of someone away, or who comes in: none of an earlier chapter; undefined, if it is not what counts. */
export const goodTimeAway = (chapter: Chapter, saved: { goodTime?: number; chapter?: StoredMark }) =>
  !byGoodDays(chapter) ? undefined : leftIn(loadMark(saved.chapter), chapter) ? saved.goodTime ?? 0 : 0;

/** Likewise their trade, and the work it comes of (practice.ts): there are trades in a chapter won by good days alone. */
export const practiceAway = (chapter: Chapter, saved: { practice?: Practice; chapter?: StoredMark }) =>
  byGoodDays(chapter) && leftIn(loadMark(saved.chapter), chapter) ? saved.practice : undefined;

/** Whether someone was in the town in a chapter, by what is kept of them. */
export const wasIn = (chapter: Chapter, saved: { chapter?: StoredMark }) => leftIn(loadMark(saved.chapter), chapter);

/** Whether someone away has ever been in the town: both are saved as a visit ends. */
export const hasVisited = (saved: { timeInTown?: number; hunger?: unknown }) => saved.timeInTown !== undefined || saved.hunger !== undefined;

/** "12 coins", "1 coin" */
export const coinsText = (coins: number) => `${coins} ${coins === 1 ? 'coin' : 'coins'}`;

/** A character's own standing (town-3fb.7): their coins, and the day of the chapter running, or null. */
export function standingView({ coins = 0 }: { coins?: number }, chapter: Chapter, clock: Clock | undefined) {
  if (chapter.state !== 'running') return { coins, chapter: null, text: `Coins: ${coins}.` };
  const today = dayOf(chapter, clock);
  const last = today.day === today.days;
  const day = `Day ${today.day} of ${today.days}${last ? ', the last' : ''}.`;
  return {
    coins,
    chapter: { ...today, ...(last ? { last } : {}) },
    text: `Coins: ${coins}. ${day}`,
  };
}

// What a player is told of the chapter. `began`: to those in the town as it does; `running`: to who comes
// into the town during it (town-3fb.7), `beganAway` if it began while they were away and this is the first
// time since. `onEntering`: as they come in, not as it happens. `missed`: it
// began and ended while they were away. `score`: what counts, if not coins; `goodDays`: of one in which they did.
type Counts = { score?: 'goodDays' };
export type ChapterTold =
  | ({ what: 'began'; day: number; days: number } & Counts)
  | ({ what: 'running'; day: number; days: number; onEntering: true; beganAway?: true } & Counts)
  | { what: 'lastDay'; day: number; days: number }
  | { what: 'ended'; coins: number; goodDays?: number; onEntering?: boolean; missed?: boolean };

/** The rule, where coins are what counts. Good days are counted, and told to nobody (town-eno.42). */
export const countsText = ({ score }: Counts) => (score === 'goodDays' ? '' : 'What counts is the coins you hold when it ends.');
const withRule = (text: string, counts: Counts) => [text, countsText(counts)].filter(Boolean).join(' ');

export function chapterText(told: ChapterTold): string {
  switch (told.what) {
    case 'began':
      return withRule(`A chapter has begun. It lasts ${told.days} days.`, told);
    case 'running':
      if (told.beganAway) return withRule(`A chapter began while you were away. It lasts ${told.days} days, and this is day ${told.day}.`, told);
      return withRule(`A chapter is running: day ${told.day} of ${told.days}.`, told);
    case 'lastDay':
      return `It is day ${told.day} of ${told.days}: the chapter ends with this day.`;
    case 'ended': {
      const held = told.goodDays === undefined ? ` You held ${coinsText(told.coins)}` : '';
      if (told.missed) return `A chapter began and ended while you were away.${held && `${held} at its end.`}`;
      return `The chapter has ended${told.onEntering ? ' while you were away' : ''}.${held && `${held}.`}`;
    }
  }
}

const countsIn = ({ score }: Running): Counts => (score ? { score } : {});

/**
 * What someone coming into the town is told: the end of a chapter they have not been told of, and the one
 * running, every time (town-3fb.7): in full the first time after it began while they were away, which it did
 * not for someone new, who had never been in the town. `mark`: the chapter as they left (none also on a first visit); `coins` and `goodTime`: those they left with; `isNew`: their first visit; `unaware`: the CLI they come in with
 * is told nothing of chapters, so they are told of the one running once theirs is (`tellChapter`).
 */
export function chapterNews(
  chapter: Chapter,
  clock: Clock,
  { mark, coins, goodTime, isNew, unaware }: { mark: ChapterMark; coins: number; goodTime?: number; isNew?: boolean; unaware?: boolean },
): ChapterTold[] {
  if (chapter.state === 'none') return [];
  const same = leftIn(mark, chapter);
  const theirs = { what: 'ended' as const, coins, ...(goodTime === undefined ? {} : { goodDays: goodDaysOf(goodTime) }), onEntering: true };
  // They were there for one, this or an earlier one, and left before it ended.
  const leftRunning = mark.state === 'running' ? [theirs] : [];
  if (chapter.state === 'running') {
    const beganAway = !same && !isNew;
    const now: ChapterTold[] = unaware ? [] : [{ what: 'running', ...dayOf(chapter, clock), ...countsIn(chapter), onEntering: true, ...(beganAway ? { beganAway } : {}) }];
    return same ? now : [...leftRunning, ...now];
  }
  if (same) return leftRunning;
  return isNew ? [] : [...leftRunning, { what: 'ended', coins: 0, ...(byGoodDays(chapter) ? { goodDays: 0 } : {}), onEntering: true, missed: true }];
}

/**
 * What someone in the town is told when their CLI turns out to be told of chapters, which theirs was not until
 * now: of the one running, as if they came in. `beganAway`: it began before this visit, after one they had made before.
 */
export function chapterNewsOnKnowing(chapter: Chapter, clock: Clock, beganAway?: boolean): ChapterTold[] {
  return chapter.state === 'running' ? [{ what: 'running', ...dayOf(chapter, clock), ...countsIn(chapter), onEntering: true, ...(beganAway ? { beganAway } : {}) }] : [];
}

/** Whether the chapter began while someone now in the town was away, by what is kept of their last visit. */
export const beganWhileAway = (
  chapter: Chapter,
  saved: { chapter?: StoredMark; visitStartedAt?: number; timeInTown?: number; hunger?: unknown },
) => chapter.state !== 'none' && hasVisited(saved) && !wasIn(chapter, saved) && (saved.visitStartedAt ?? 0) > chapter.id;

// ---------------------------------------------------------------------------
// What moves it on. Each changes the chapter and, starting it, coins; and answers with what happened. Who is
// told, and the board written up, follow from that in happenings.ts (town-gko.3).
// ---------------------------------------------------------------------------

/** The coins of each CLI player in the town, as it happened, and their good time, if that counts. */
type Held = Array<{ playerId: string; coins: number; goodTime?: number }>;
export type ChapterHappened =
  | { what: 'chapterBegan'; day: number; days: number; score?: 'goodDays'; held: Held }
  | { what: 'chapterLastDay'; day: number; days: number; held: Held }
  | { what: 'chapterEnded'; held: Held };

/** What the chapter is moved on in: the world, and who is in the town. */
type ChapterTown = Pick<Town, 'world' | 'players'>;

const humans = (town: ChapterTown) => [...town.players()].filter((p) => p.human);
const heldBy = (town: ChapterTown): Held => humans(town).map((p) => ({ playerId: p.id, coins: p.coins ?? 0, ...(p.goodTime === undefined ? {} : { goodTime: p.goodTime }) }));

// Every legal move, by what the chapter is now. A day passing is none, and nor is the town starting over
// (`startDay` with `first`), which makes a new town of it, with no chapter.
const MOVES: Record<State, readonly State[]> = { none: ['running'], running: ['ended'], ended: ['running'] };
/** Whether the chapter can become `to`; if not, `reason` is what it is now. */
export const planMove = (chapter: Chapter, to: State): { ok: true } | { ok: false; reason: State } =>
  MOVES[chapter.state].includes(to) ? { ok: true } : { ok: false, reason: chapter.state };

function move(town: ChapterTown, to: Chapter) {
  const plan = planMove(town.world.chapterNow, to.state);
  if (!plan.ok) throw new Error(`The chapter can't become ${to.state}: ${plan.reason}`);
  town.world.chapterNow = to;
}

/** Nobody has had a good day in it yet, nor a trade, and all begin it well nourished. Everyone holds 0 coins from now on, those away included (`coinsAway`) and what is set aside for orders, nobody owes anything or is allowed what is another's, and what was paid before is neither given back nor told of. */
function start(town: ChapterTown & Pick<Town, 'now'>, counts: Score, winter?: number): ChapterHappened[] {
  const { clock, chapterNow: last } = town.world;
  // Later than the last one's, whatever the engine's clock says.
  const id = Math.max(town.now, last.state === 'none' ? 1 : last.id + 1);
  const score = counts === 'goodDays' ? { score: counts } : {};
  move(town, { state: 'running', id, firstDay: timeOfDay(clock).day, days: CHAPTER_DAYS, ...score, nutrition: true });
  for (const p of humans(town)) {
    p.coins = 0;
    if (p.body) p.body = wellNourished(p.body);
    if (counts === 'goodDays') {
      p.goodTime = 0;
      p.practice = newPractice(timeOfDay(clock).day);
    } else {
      delete p.goodTime;
      delete p.practice;
    }
  }
  town.world.debts = [];
  town.world.jobs = [];
  town.world.posts = [];
  permissionsOver(town.world);
  endOrders(town.world.counters);
  noRefunds(town.world);
  forgetPaid(town.world.kept);
  // A winter is announced, or set, for one chapter.
  delete town.world.winter;
  delete town.world.winterSet;
  if (winter !== undefined) town.world.winterSet = winter;
  return [{ what: 'chapterBegan', day: 1, days: CHAPTER_DAYS, ...score, held: heldBy(town) }];
}

function end(town: ChapterTown): Array<ChapterHappened | OfferHappened | DebtHappened | JobHappened | PostHappened> {
  // With none, there is nothing to end, and `move` refuses it.
  move(town, { ...town.world.chapterNow, state: 'ended' } as Chapter);
  permissionsOver(town.world);
  return [{ what: 'chapterEnded', held: heldBy(town) }, ...leftUnfinished(town.world), ...postsEnded(town.world), ...leftUnpaid(town.world), ...datedOver(town)];
}

/**
 * Another day is coming, `clock` being the town's clock as it will be: the chapter's last one, or one after it,
 * which ends the chapter. `World.moveClock` calls it before the clock moves, so there is no day past the last. A debt whose
 * day has passed is overdue (town-g8u.4); but as the chapter ends it is unpaid at its end, and was not overdue first.
 */
export function chapterMorning(town: ChapterTown, clock: Clock): Array<ChapterHappened | OfferHappened | DebtHappened | JobHappened | PostHappened> {
  const { chapterNow: chapter } = town.world;
  if (chapter.state !== 'running') return [];
  const coming = dayOf(chapter, clock);
  if (coming.day > coming.days) return end(town);
  return [...(coming.day === coming.days ? [{ what: 'chapterLastDay' as const, ...coming, held: heldBy(town) }] : []), ...dayComes(town.world, coming.day), ...postsPassed(town.world, coming.day)];
}

/** Makes today a day of the chapter running, for trials; false, if it can't be. */
export function makeToday({ world }: ChapterTown, day: number): boolean {
  const { chapterNow: chapter, clock } = world;
  if (chapter.state !== 'running' || !(day >= 1 && day <= chapter.days)) return false;
  world.chapterNow = { ...chapter, firstDay: timeOfDay(clock).day - day + 1 };
  return true;
}

// A host's (`testing:startChapter`, `testing:endChapter`): no player function sends them.
export const chapterCommands = {
  // `score`: absent, as in one queued by a release before there was another than coins, it is those.
  startChapter: command({
    // `winter`: the day of a hard winter that the town is told of on the merchant's first visit (`World.moveClock`).
    args: { score: v.optional(scoreValidator), winter: v.optional(v.number()) },
    plan: ({ world }) => planMove(world.chapterNow, 'running'),
    apply: (town, { score = 'coins', winter }) => start(town, score, winter),
    error: () => 'A chapter is running',
  }),
  endChapter: command({
    args: {},
    plan: ({ world }) => planMove(world.chapterNow, 'ended'),
    apply: (town) => end(town),
    error: () => 'No chapter is running',
  }),
};
