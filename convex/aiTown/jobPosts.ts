// Jobs on the board (town-g8u.23): a hirer puts one up for anyone, and the first to take it, next to the board, has it, whether the
// hirer is there or not. From then on it is a job as any other (jobs.ts), of the number it had on the board.
//
// Nothing is set aside for one. What is paid as it is taken leaves the hirer then, wherever they are: their coins, their arms, belt
// and stores, or, of someone away, their coins and stores. If they do not have it, the job is not taken, and stays up.
//
// Those of the chapter are all kept, up or not, so that a number that somebody read on the board never comes to mean another job.
// The rules here work on plain data, as in jobs.ts, so the engine and the player API decide in the same way.
import { v } from 'convex/values';
import type { Actor } from './actor';
import { Swap, applySwap, countHeld, partsOf, planSwap } from './belongings';
import { Town, answeredAtOnce, handsOf } from './command';
import { amountText } from './debtWords';
import { chapterToday, playerFor } from './debts';
import { jobTermsValidator, payValidator } from './job';
import type { BoardPost, Job, JobPost, JobTold, Pay } from './job';
import { postText } from './jobWords';
import { JobHappened, nextNumber } from './jobs';
import { atBoard, keepCoins } from './kept';
import { freshness, isStackKind } from './stacks';
import { storesOf } from './stores';
import { COINS } from './trades';

/** So many jobs that nobody has taken yet can one character have up. */
export const POSTS_EACH = 3;

/** Something has become of a job on the board, `post` as it is now. `short`: `by` wanted to take it, and its hirer does not have what is to be paid now. */
export type PostHappened =
  | { what: 'jobPost'; how: 'posted'; post: JobPost }
  | { what: 'jobPost'; how: 'cancelled'; post: JobPost }
  | { what: 'jobPost'; how: 'dayPassed' | 'chapterEnded'; post: JobPost }
  | { what: 'jobPost'; how: 'short'; post: JobPost; by: string }
  | { what: 'jobPost'; how: 'taken'; post: JobPost; job: Job };

type World = Town['world'];
type Posted = Pick<World, 'posts'>;
export const isUp = ({ state }: Pick<JobPost, 'state'>) => state === 'up';
const ofTheirs = ({ posts }: Posted, character: string | undefined) => posts.filter((p) => isUp(p) && p.hirer.character === character);
const keep = (world: Posted, post: JobPost) => void (world.posts = world.posts.map((p) => (p.number === post.number ? post : p)));

/** Takes down those that are up and that `which` says, each for the same reason. */
function takeDown(world: Posted, which: (post: JobPost) => boolean, how: 'dayPassed' | 'chapterEnded'): PostHappened[] {
  return world.posts.filter((p) => isUp(p) && which(p)).map((p) => {
    const post: JobPost = { ...p, state: how };
    keep(world, post);
    return { what: 'jobPost', how, post };
  });
}
/** Day `today` of the chapter comes: those that were to be done by an earlier one come down. */
export const postsPassed = (world: Posted, today: number) => takeDown(world, ({ by }) => by < today, 'dayPassed');
export const postsEnded = (world: Posted) => takeDown(world, () => true, 'chapterEnded');

/** Their hirer leaves the town with so many coins, or is back in it: the engine reaches the coins of those in the town alone, so what someone away can pay is noted. */
export function notePurse(world: Posted, character: string, coins?: number) {
  world.posts = world.posts.map((post) => {
    if (post.hirer.character !== character) return post;
    const { purse: _, ...rest } = post;
    return coins !== undefined && isUp(post) ? { ...rest, purse: coins } : rest;
  });
}

/** What someone is told of what has become of theirs. */
export function postTold(happened: Extract<PostHappened, { how: 'short' | 'dayPassed' | 'chapterEnded' }>): JobTold {
  const { how, post: { number, work, by, now } } = happened;
  return { news: 'job', how, number, ...(happened.how === 'short' ? { with: happened.by } : {}), mine: true, work, by, done: 0, ...(happened.how === 'short' && now ? { paid: now } : {}) };
}

/** As they stand on the board, the soonest day first; `reader`: whose are marked as theirs. */
export const postsOnBoard = (posts: JobPost[], reader?: string): BoardPost[] =>
  posts
    .filter(isUp)
    .sort((a, b) => a.by - b.by || a.number - b.number)
    .map(({ number, hirer, work, by, access, now, after }) => ({ number, hirer: hirer.name, work, by, access, ...(now ? { now } : {}), ...(after ? { after } : {}), ...(hirer.character === reader ? { mine: true as const } : {}) }));

/** Those that a character has up, for themselves. */
export const myPosts = (world: Pick<World, 'posts' | 'chapterNow' | 'clock'>, character: string | undefined) =>
  postsOnBoard(ofTheirs(world, character), character).map(({ mine: _, hirer: __, ...post }) => ({ ...post, text: postText(post, chapterToday(world)?.day), actions: ['hire cancel'] }));

/** How many are up that a character could take. */
export const postsToTake = ({ posts }: Posted, character: string | undefined) => posts.filter((p) => isUp(p) && p.hirer.character !== character).length;

// ---------------------------------------------------------------------------
// Putting one up, taking it down, and taking it
// ---------------------------------------------------------------------------

type Hands = Extract<ReturnType<typeof handsOf>, { ok: false }>;
type NoPay = { ok: false; reason: 'lacks'; pay: Pay };
export type PostPlan = { ok: true; who: Actor } | Hands | NoPay | { ok: false; reason: 'noChapter' | 'noBoard' | 'tooMany' | 'dayPassed' };
export type CancelPlan = { ok: true; post: JobPost } | Hands | { ok: false; reason: 'noPost' } | { ok: false; reason: 'over'; post: JobPost };
export type TakePlan =
  // `after`: what the two have then. `stale`: what the worker gets now is no longer fresh.
  | { ok: true; post: JobPost; worker: Actor; hirer: Payer; after: { from: Swap; to: Swap }; stale: boolean }
  // Its hirer does not have what is to be paid now.
  | { ok: true; post: JobPost; worker: Actor; short: true }
  | Hands
  | { ok: false; reason: 'noBoard' | 'noPost' | 'changed' }
  | { ok: false; reason: 'over' | 'own' | 'noRoom'; post: JobPost };

/** Who pays: someone in the town, or, `away`, what can be reached of theirs. */
type Payer = Pick<Actor, 'human' | 'coins' | 'carrying' | 'belt'> & { away?: true };
function payerOf(town: Town, { hirer: { character }, purse = 0 }: JobPost): Payer {
  const here = playerFor(town, character);
  if (here) return here;
  const { kept, chapterNow } = town.world;
  const waiting = kept.get(character)?.coins;
  const since = waiting && chapterNow.state !== 'none' && waiting.chapter === chapterNow.id ? waiting.count : 0;
  return { human: character, coins: purse + since, away: true };
}
const has = (world: World, who: Payer, { what, count }: Pay) => (what === COINS ? who.coins ?? 0 : countHeld(world, who, what)) >= count;
const inChapter = ({ chapterNow }: World, chapter: number) => chapterNow.state === 'running' && chapterNow.id === chapter;

export function planPost(town: Town, { playerId, chapter, job, now }: { playerId: string; chapter: number; job: { by: number }; now?: Pay }): PostPlan {
  const hands = handsOf(town, playerId);
  if (!hands.ok) return hands;
  const { world, things } = town;
  if (!inChapter(world, chapter)) return { ok: false, reason: 'noChapter' };
  if (!atBoard(things, hands.who)) return { ok: false, reason: 'noBoard' };
  if (job.by < chapterToday(world)!.day) return { ok: false, reason: 'dayPassed' };
  if (ofTheirs(world, hands.who.human).length >= POSTS_EACH) return { ok: false, reason: 'tooMany' };
  return now && !has(world, hands.who, now) ? { ok: false, reason: 'lacks', pay: now } : { ok: true, who: hands.who };
}

export function planCancel(town: Town, { playerId, chapter, job }: { playerId: string; chapter: number; job: number }): CancelPlan {
  const hands = handsOf(town, playerId);
  if (!hands.ok) return hands;
  const post = inChapter(town.world, chapter) && town.world.posts.find((p) => p.number === job && p.hirer.character === hands.who.human);
  if (!post) return { ok: false, reason: 'noPost' };
  return isUp(post) ? { ok: true, post } : { ok: false, reason: 'over', post };
}

/** `done`: whether the player was told that it is theirs; absent: nobody was told yet. */
export function planTake(town: Town, { playerId, chapter, job, done }: { playerId: string; chapter: number; job: number; done?: boolean }): TakePlan {
  const hands = handsOf(town, playerId);
  if (!hands.ok) return hands;
  const { who: worker } = hands;
  const { world, things } = town;
  if (!atBoard(things, worker)) return { ok: false, reason: 'noBoard' };
  const post = inChapter(world, chapter) && world.posts.find((p) => p.number === job);
  if (!post) return { ok: false, reason: 'noPost' };
  if (!isUp(post)) return { ok: false, reason: 'over', post };
  if (post.hirer.character === worker.human) return { ok: false, reason: 'own', post };
  const hirer = payerOf(town, post);
  const { now } = post;
  const paid = !now || has(world, hirer, now);
  // They were answered otherwise, before something changed.
  if (done !== undefined && done !== paid) return { ok: false, reason: 'changed' };
  if (!paid) return { ok: true, post, worker, short: true };
  const goods = now && isStackKind(now.what) ? { kind: now.what, count: now.count } : undefined;
  const parts = goods && partsOf(world, hirer, goods);
  const [from, to] = [planSwap(world, hirer, goods), planSwap(world, worker, undefined, parts)];
  return from && to ? { ok: true, post, worker, hirer, after: { from, to }, stale: !!parts?.some((p) => freshness(p) === 'stale') } : { ok: false, reason: 'noRoom', post };
}

/** Puts one up, with its number. */
export function applyPost(town: Town, playerId: string, { job, now }: { job: Pick<JobPost, 'work' | 'by' | 'access' | 'after'>; now?: Pay }, { who }: PostPlan & { ok: true }) {
  const { world } = town;
  const post: JobPost = { number: nextNumber(world), hirer: { character: who.human!, name: town.nameOf(playerId) }, ...job, ...(now ? { now } : {}), made: chapterToday(world)!.day, state: 'up' };
  world.posts = [...world.posts, post];
  return { what: 'jobPost' as const, how: 'posted' as const, post };
}

export function applyCancel(world: World, { post }: CancelPlan & { ok: true }): PostHappened[] {
  const now: JobPost = { ...post, state: 'cancelled' };
  keep(world, now);
  return [{ what: 'jobPost', how: 'cancelled', post: now }];
}

/** It is theirs, and what is paid now moves; or, if its hirer is short, it stays, and they are told once. */
export function applyTake(town: Town, playerId: string, plan: TakePlan & { ok: true }): Array<PostHappened | JobHappened> {
  const { world } = town;
  const { post, worker } = plan;
  const name = town.nameOf(playerId);
  if ('short' in plan) {
    const now: JobPost = { ...post, short: true };
    keep(world, now);
    return post.short ? [] : [{ what: 'jobPost', how: 'short', post: now, by: name }];
  }
  const { hirer, after } = plan;
  const { number, work, by, access, after: later, now } = post;
  applySwap(world.stores, hirer, after.from);
  applySwap(world.stores, worker, after.to);
  if (now?.what === COINS) {
    worker.coins = (worker.coins ?? 0) + now.count;
    if (hirer.away) keepCoins(world.kept, hirer.human!, (world.chapterNow as { id: number }).id, -now.count);
    else hirer.coins = (hirer.coins ?? 0) - now.count;
  }
  const { purse: _, short: __, ...rest } = post;
  const over: JobPost = { ...rest, state: 'taken' };
  keep(world, over);
  const job: Job = { number, hirer: post.hirer, worker: { character: worker.human!, name }, work, by, access, ...(later ? { after: later } : {}), ...(now ? { now } : {}), made: chapterToday(world)!.day, offer: `board/${number}`, done: 0, state: 'taken' };
  world.jobs = [...world.jobs, job];
  return [{ what: 'job', how: 'taken', job, by: 'worker' }, { what: 'jobPost', how: 'taken', post: over, job }];
}

// ---------------------------------------------------------------------------
// Words of a refusal, and the commands
// ---------------------------------------------------------------------------

const OVER: Record<Exclude<JobPost['state'], 'up'>, string> = { taken: 'has been taken already', cancelled: 'was taken off the board by its hirer', dayPassed: 'is off the board: its day has passed', chapterEnded: 'is off the board: the chapter has ended' };
type Refusal<P> = Exclude<P & { ok: false }, Hands>;
export const NO_BOARD_HERE = "There's no board within reach. Jobs for anyone are put up and taken there: town move board walks to it once it is in view.";
export function postRefusal(plan: Refusal<PostPlan>): string {
  switch (plan.reason) {
    case 'noChapter':
      return 'No chapter is running, so there is no day to hire anyone by.';
    case 'noBoard':
      return NO_BOARD_HERE;
    case 'dayPassed':
      return 'The day it is to be done by has passed.';
    case 'tooMany':
      return `You have ${POSTS_EACH} jobs on the board that nobody has taken yet, which is as many as one can have. town hire cancel <number> takes one down.`;
    case 'lacks':
      return `You don't have ${amountText(plan.pay.what, plan.pay.count)} to pay now.`;
  }
}
export const cancelRefusal = (plan: Refusal<CancelPlan>, number: number) => (plan.reason === 'over' ? `Job ${number} ${plan.post.state === 'cancelled' ? 'is off the board already' : OVER[plan.post.state as keyof typeof OVER]}.` : `You have no job ${number} on the board.`);
export function takeRefusal(plan: Refusal<TakePlan>, number: number): string {
  switch (plan.reason) {
    case 'noBoard':
      return NO_BOARD_HERE;
    case 'noPost':
      return `There is no job ${number} on the board.`;
    case 'over':
      return `Job ${number} ${OVER[plan.post.state as keyof typeof OVER]}.`;
    case 'own':
      return `Job ${number} is your own. town hire cancel ${number} takes it down.`;
    case 'noRoom':
      return `You have no room for ${amountText(plan.post.now!.what, plan.post.now!.count)}, in your arms and your store together.`;
    case 'changed':
      return `What job ${number} pays now could not be handed over as you were told.`;
  }
}

// `chapter`: whose they are, by its id.
const ofPost = { playerId: v.string(), chapter: v.number(), job: v.number() };
const theirStores = ({ world, playerOf }: Town, playerId: string) => storesOf(world.placed, playerOf(playerId) ?? {});
export const jobPostCommands = {
  postJob: answeredAtOnce({
    args: { playerId: v.string(), chapter: v.number(), job: jobTermsValidator, now: v.optional(payValidator) },
    stores: (town, { playerId }) => theirStores(town, playerId),
    plan: planPost,
    apply: (town, { playerId, job, now }, plan) => [applyPost(town, playerId, { job, now }, plan)],
    refusal: (_, plan) => postRefusal(plan),
  }),
  cancelPost: answeredAtOnce({
    args: ofPost,
    plan: planCancel,
    apply: ({ world }, _, plan) => applyCancel(world, plan),
    refusal: ({ job }, plan) => cancelRefusal(plan, job),
  }),
  takePost: answeredAtOnce({
    args: { ...ofPost, done: v.optional(v.boolean()) },
    stores: (town, { playerId, job }) => [...theirStores(town, playerId), ...storesOf(town.world.placed, { human: town.world.posts.find((p) => p.number === job)?.hirer.character })],
    plan: planTake,
    apply: (town, { playerId }, plan) => applyTake(town, playerId, plan),
    refusal: ({ job }, plan) => takeRefusal(plan, job),
  }),
};
