// What a job is, as it is stored, and what its two are told of it (town-g8u.22). What makes one and moves it on is in jobs.ts, and
// how it is said in jobWords.ts.
//
// A job is of the chapter it was taken in, and its day is a day of that chapter. Its number is of one series with the debts',
// and what is owed for it once it is accepted is the debt of that number.
//
// This imports nothing of the town but its data: others here need it as they load, whichever of them comes first.

import { Infer, v } from 'convex/values';
import { partyValidator } from './debt';

/** What is to be done: work on the hirer's fields that the town counts, so many cells sown or watered, or so many of a crop reaped; or anything else, in the hirer's own words. */
export const jobWorkValidator = v.union(
  v.object({ doing: v.union(v.literal('planting'), v.literal('harvesting')), crop: v.string(), count: v.number() }),
  v.object({ doing: v.literal('watering'), count: v.number() }),
  v.object({ doing: v.literal('own'), words: v.string() }),
);
export type JobWork = Infer<typeof jobWorkValidator>;
export type CountedDoing = Exclude<JobWork['doing'], 'own'>;

const payFields = { what: v.string(), count: v.number() };
export const payValidator = v.object(payFields);
export type Pay = Infer<typeof payValidator>;

// `by`: the day of the chapter it is to be done by. `access`: whether the worker may work the hirer's fields until it is over. `after`:
// what is owed once it is accepted; absent: nothing. What is paid as it is taken is on the offer's own side (trades.ts).
const termsFields = { work: jobWorkValidator, by: v.number(), access: v.boolean(), after: v.optional(payValidator) };
export const jobTermsValidator = v.object(termsFields);
export type JobTerms = Infer<typeof jobTermsValidator>;

const sideValidator = v.union(v.literal('hirer'), v.literal('worker'));
export type JobSide = Infer<typeof sideValidator>;

/** The last three are final; the moves between them are in jobs.ts. */
const jobStateValidator = v.union(v.literal('taken'), v.literal('accepted'), v.literal('calledOff'), v.literal('unfinished'));
export type JobState = Infer<typeof jobStateValidator>;

export const jobValidator = v.object({
  number: v.number(),
  hirer: partyValidator,
  worker: partyValidator,
  ...termsFields,
  // What was paid as it was taken.
  now: v.optional(payValidator),
  // The day it was taken, and the offer it came from.
  made: v.number(),
  offer: v.string(),
  // Of what the town counts, how much the worker has done since.
  done: v.number(),
  started: v.optional(v.boolean()),
  // The count was reached, or the worker said that it is done.
  ready: v.optional(v.boolean()),
  // Who asks to call it off, once it is started.
  askedOff: v.optional(sideValidator),
  // What one of them asks to change the terms to (terms.ts), until the other answers: all of them, as they would be. Never beside `askedOff`: each takes the place of the other.
  change: v.optional(v.object({ from: sideValidator, terms: jobTermsValidator })),
  state: jobStateValidator,
});
export type Job = Infer<typeof jobValidator>;

// One on the board for anyone to take (jobPosts.ts). `made`: the day it was put up. `purse`: the coins that its hirer left the town with, while
// they are away. `short`: they have been told that they did not have what is to be paid now, as someone wanted to take it.
export const jobPostValidator = v.object({
  number: v.number(),
  hirer: partyValidator,
  ...termsFields,
  now: v.optional(payValidator),
  made: v.number(),
  purse: v.optional(v.number()),
  short: v.optional(v.boolean()),
  // Up, or why it no longer is.
  state: v.union(v.literal('up'), v.literal('taken'), v.literal('cancelled'), v.literal('dayPassed'), v.literal('chapterEnded')),
});
export type JobPost = Infer<typeof jobPostValidator>;
/** One as a reader of the board is told of it. */
export type BoardPost = Pick<JobPost, 'number' | 'work' | 'by' | 'access' | 'now' | 'after'> & { hirer: string; mine?: true };

// One as the board has it: by name. `owes`: what is still owed for it, once it is accepted; `by`: the day that the two have agreed on for that, if they have.
export const boardJobValidator = v.object({
  number: v.number(),
  hirer: v.string(),
  worker: v.string(),
  work: jobWorkValidator,
  by: v.number(),
  done: v.number(),
  started: v.optional(v.boolean()),
  ready: v.optional(v.boolean()),
  overdue: v.optional(v.boolean()),
  state: jobStateValidator,
  owes: v.optional(v.object({ ...payFields, by: v.optional(v.number()), overdue: v.optional(v.boolean()) })),
});
export type BoardJob = Infer<typeof boardJobValidator>;

const jobHowValidator = v.union(
  v.literal('taken'),
  v.literal('started'),
  // The count is reached; the worker says that it is done.
  v.literal('reached'),
  v.literal('done'),
  v.literal('accepted'),
  // One asks to call it off; the other agrees, or does not; or who asked no longer does. `calledOff`: by one alone.
  v.literal('askedOff'),
  v.literal('agreedOff'),
  v.literal('kept'),
  v.literal('withdrawn'),
  v.literal('calledOff'),
  // The same of a change to its terms (terms.ts); `changed`: the other has agreed.
  v.literal('changeAsked'),
  v.literal('changed'),
  v.literal('changeKept'),
  v.literal('changeWithdrawn'),
  // The chapter ended before it was accepted.
  v.literal('unfinished'),
  // Of one on the board that nobody has taken: someone wanted to, and its hirer does not have what is to be paid now; or it came down.
  v.literal('short'),
  v.literal('dayPassed'),
  v.literal('chapterEnded'),
);
/** What has become of a job. */
export type JobHow = Infer<typeof jobHowValidator>;

/** As one of its two is told of it (the event `job`); `mine`: they are the hirer. `with`: the other's name, if there is one. `owes`: what is owed for it from now on.
 * Of a change to its terms, `was`: them before it, and `terms`: what they would be, or are now; `instead`: it takes the place of what the one told had asked for; `ready`: it is ready to accept by it. */
export const jobToldValidator = v.object({
  news: v.literal('job'),
  how: jobHowValidator,
  number: v.number(),
  with: v.optional(v.string()),
  mine: v.boolean(),
  work: jobWorkValidator,
  by: v.number(),
  done: v.number(),
  access: v.optional(v.boolean()),
  paid: v.optional(payValidator),
  owes: v.optional(payValidator),
  was: v.optional(jobTermsValidator),
  terms: v.optional(jobTermsValidator),
  instead: v.optional(v.boolean()),
  ready: v.optional(v.boolean()),
});
export type JobTold = Infer<typeof jobToldValidator>;

export const isOpenJob = (job: Pick<Job, 'state'>) => job.state === 'taken';
