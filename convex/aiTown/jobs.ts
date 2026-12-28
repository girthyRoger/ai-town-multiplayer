// Jobs (town-g8u.22): one character hires another for so much work by a day of the chapter, for so much now and so much after.
// The town writes down what they agreed, counts the work on the hirer's fields, and tells each what the other says of it. It works
// out no share, makes nobody pay, and after its day a job is only told as overdue.
//
// One is offered, taken, declined and over as a trade is, by the rules in trades.ts: an offer with a `job` on it, whose maker's side is
// what is paid as it is taken. It is taken, then, by its worker, who starts it, by the first cell of what the town counts or by
// saying so; and it is over once its hirer accepts it, or it is called off, or the chapter ends. What is owed for it from then on
// is a debt (debts.ts), of the job's own number, by no day unless the two agree on one. How they change what they agreed is in terms.ts.
//
// They are kept in the world, by character, so a job stands while either of the two is away; the next chapter starts with none.
// The rules here work on plain data, as in debts.ts, so the engine and the player API decide in the same way.

import { v } from 'convex/values';
import { Town, answeredAtOnce, handsOf } from './command';
import type { DebtHappened } from './debts';
import { chapterToday } from './debts';
import type { Debt } from './debt';
import { amountText } from './debtWords';
import { isOpenJob } from './job';
import type { BoardJob, CountedDoing, Job, JobHow, JobSide, JobState, JobTerms, JobTold } from './job';
import { jobText } from './jobWords';
import type { Offer } from './trades';

export const JOB_WORDS = 120;

type Working = Pick<Town['world'], 'jobs' | 'debts'>;
/** The next number of the chapter: debts, jobs, and those put up on the board, are numbered in one series. */
export const nextNumber = ({ jobs, debts, posts }: Pick<Town['world'], 'jobs' | 'debts' | 'posts'>) => Math.max(0, ...[...jobs, ...debts, ...posts].map((x) => x.number)) + 1;

/** Something has become of a job, `job` as it is now; `by`: which of its two did it, if either; `was`: as it was before they did. */
export type JobHappened = { what: 'job'; how: JobHow; job: Job; by?: JobSide; was?: Job };

export const other = (side: JobSide): JobSide => (side === 'hirer' ? 'worker' : 'hirer');
const keep = (world: Working, job: Job) => void (world.jobs = world.jobs.map((j) => (j.number === job.number ? job : j)));

/** An offer of a job is taken: it is written down. */
export function writeJob(town: Pick<Town, 'world' | 'playerOf' | 'nameOf'>, { id, from, to, give, job }: Offer): JobHappened[] {
  if (!job) return [];
  const { world } = town;
  const party = (playerId: string) => ({ character: town.playerOf(playerId)!.human!, name: town.nameOf(playerId) });
  const [paid] = give;
  const written: Job = { number: nextNumber(world), hirer: party(from), worker: party(to), ...job, ...(paid ? { now: { what: paid.what, count: paid.count } } : {}), made: chapterToday(world)!.day, offer: id, done: 0, state: 'taken' };
  world.jobs = [...world.jobs, written];
  return [{ what: 'job', how: 'taken', job: written, by: 'worker' }];
}

/** Someone did some of the work that the town counts, on a field of `owner`: it counts for the first job of theirs that asks for it and is not done yet. */
export function countWork(world: Working, { worker, owner, doing, crop, count }: { worker?: string; owner?: string; doing: CountedDoing; crop?: string; count: number }): JobHappened[] {
  const job = world.jobs.find(({ state, worker: w, hirer, work, done }) => state === 'taken' && w.character === worker && hirer.character === owner && work.doing === doing && done < work.count && (work.doing === 'watering' || work.crop === crop));
  if (!job || job.work.doing === 'own') return [];
  const done = job.done + count;
  const reached = done >= job.work.count;
  const now: Job = { ...job, done, started: true, ...(reached ? { ready: true } : {}) };
  keep(world, now);
  return [...(job.started ? [] : [{ what: 'job' as const, how: 'started' as const, job: now, by: 'worker' as const }]), ...(reached && !job.ready ? [{ what: 'job' as const, how: 'reached' as const, job: now }] : [])];
}

/** The chapter has ended: what is not accepted by then is not finished. */
export const leftUnfinished = (world: Working): JobHappened[] =>
  world.jobs.filter(isOpenJob).map((job) => {
    const { change: _, ...rest } = job;
    const now: Job = { ...rest, state: 'unfinished' };
    keep(world, now);
    return { what: 'job', how: 'unfinished', job: now };
  });

/** What is still owed for a job once it is accepted; undefined: nothing. */
const stillOwed = (debts: Debt[], { number }: Job): BoardJob['owes'] => {
  const debt = debts.find((d) => d.number === number);
  if (!debt?.left || debt.state === 'letGo') return undefined;
  const { what, left, by, state } = debt;
  return { what, count: left, ...(by === undefined ? {} : { by }), ...(state === 'overdue' ? { overdue: true } : {}) };
};

/** What one of its two is told of what has become of a job. */
export function jobTold({ how, job, was }: Pick<JobHappened, 'how' | 'job' | 'was'>, side: JobSide): JobTold {
  const { number, work, by, done, access, now, after } = job;
  return {
    news: 'job', how, number, with: job[other(side)].name, mine: side === 'hirer', work, by, done,
    ...(how === 'taken' && access ? { access } : {}),
    ...(how === 'taken' && now ? { paid: now } : {}),
    ...(how === 'accepted' && after ? { owes: after } : {}),
    ...(how === 'changeAsked' && job.change ? { was: termsOf(job), terms: job.change.terms } : {}),
    ...(how === 'changed' && was ? { was: termsOf(was), terms: termsOf(job), ...(job.ready && !was.ready ? { ready: true } : {}) } : {}),
    ...((how === 'changeAsked' || how === 'askedOff') && was && (was.askedOff ?? was.change?.from) === side ? { instead: true } : {}),
  };
}
/** What its two have agreed on, and can change (terms.ts). */
export const termsOf = ({ work, by, access, after }: JobTerms): JobTerms => ({ work, by, access, ...(after ? { after } : {}) });
/** Which of the two is told of it: not who did it, who has been answered. */
export const toldOf = ({ how, by }: JobHappened): JobSide[] => (how === 'taken' ? [] : by ? [other(by)] : ['hirer', 'worker']);

export const sideOf = (job: Job, character: string | undefined): JobSide | undefined => (job.hirer.character === character ? 'hirer' : job.worker.character === character ? 'worker' : undefined);

// ---------------------------------------------------------------------------
// What the two do about one
// ---------------------------------------------------------------------------

export const jobDoValidator = v.union(v.literal('started'), v.literal('done'), v.literal('accept'), v.literal('callOff'), v.literal('keep'));
export type JobDo = 'started' | 'done' | 'accept' | 'callOff' | 'keep';

/** Why not. `role`: only the other of the two can. `counted`: it starts by itself. `again`: they have said so already. */
export type JobRefusal =
  | { reason: 'noJob' }
  | { reason: 'closed'; job: Job; owes?: { what: string; count: number } }
  | { reason: 'role' | 'counted' | 'again' | 'notAsked'; job: Job };
export type JobPlan = { ok: true; job: Job; how: JobHow; becomes: Job; by: JobSide } | ({ ok: false } & JobRefusal);

/** What one of the two doing so would make of a job. */
export function planJob(world: Working, character: string | undefined, number: number, what: JobDo): JobPlan {
  const job = world.jobs.find((j) => j.number === number);
  const by = job && sideOf(job, character);
  if (!job || !by) return { ok: false, reason: 'noJob' };
  if (!isOpenJob(job)) return { ok: false, reason: 'closed', job, owes: stillOwed(world.debts, job) };
  const cant = (reason: 'role' | 'counted' | 'again' | 'notAsked'): JobPlan => ({ ok: false, reason, job });
  const { askedOff: asked, change, ...rest } = job;
  const can = (how: JobHow, becomes: Job): JobPlan => ({ ok: true, job, how, becomes, by });
  switch (what) {
    case 'started':
      if (by !== 'worker') return cant('role');
      if (job.work.doing !== 'own') return cant('counted');
      return job.started ? cant('again') : can('started', { ...job, started: true });
    case 'done':
      if (by !== 'worker') return cant('role');
      return job.ready ? cant('again') : can('done', { ...job, started: true, ready: true });
    case 'accept':
      return by === 'hirer' ? can('accepted', { ...rest, state: 'accepted' }) : cant('role');
    case 'callOff':
      // Before it is started either may, and after that both have to; but nobody waits for one whose character is gone.
      if (!job.started || job[other(by)].gone) return can('calledOff', { ...rest, state: 'calledOff' });
      if (asked === by) return cant('again');
      return asked ? can('agreedOff', { ...rest, state: 'calledOff' }) : can('askedOff', { ...rest, askedOff: by });
    case 'keep':
      if (change) return can(change.from === by ? 'changeWithdrawn' : 'changeKept', rest);
      return asked ? can(asked === by ? 'withdrawn' : 'kept', rest) : cant('notAsked');
  }
}

/** Does it. Accepted, what was to be paid after is owed from now on, by no day. */
export function applyJob(world: Town['world'], { how, job: was, becomes, by }: JobPlan & { ok: true }): Array<JobHappened | DebtHappened> {
  keep(world, becomes);
  const { number, hirer, worker, after, offer } = becomes;
  if (how !== 'accepted' || !after) return [{ what: 'job', how, job: becomes, by, was }];
  const debt: Debt = { number, owes: hirer, owed: worker, ...after, left: after.count, made: chapterToday(world)!.day, offer, state: 'outstanding' };
  world.debts = [...world.debts, debt];
  return [{ what: 'job', how, job: becomes, by }, { what: 'debtMade', debt }];
}

/** Which of someone's jobs each can be done to now, as told in `look`: `keep` only of one that is asked to be called off, as a change is answered by its own commands (terms.ts). */
export const jobActions = (world: Working, character: string | undefined, { number, change }: Job): JobDo[] =>
  (['started', 'done', 'accept', 'callOff', 'keep'] as const).filter((what) => !(what === 'keep' && change) && planJob(world, character, number, what).ok);

/** A character's jobs of this chapter, for themselves: those open, or left unfinished as it ended; `all`: every one. The soonest day first. */
export function jobsView(world: Pick<Town['world'], 'jobs' | 'debts' | 'chapterNow' | 'clock'>, character: string | undefined, all = false) {
  const today = chapterToday(world);
  const shown: Record<JobState, boolean> = { taken: true, unfinished: true, accepted: all, calledOff: all };
  return world.jobs
    .filter((job) => shown[job.state] && sideOf(job, character))
    .sort((a, b) => Number(isOpenJob(b)) - Number(isOpenJob(a)) || a.by - b.by || a.number - b.number)
    .map((job) => {
      const mine = job.hirer.character === character;
      const { number, work, by, access, now, after, done, started, ready, change, state } = job;
      const owes = state === 'accepted' ? stillOwed(world.debts, job) : undefined;
      return {
        number, mine, with: { name: job[mine ? 'worker' : 'hirer'].name }, work, by, access, done, state,
        ...(now ? { now } : {}), ...(after ? { after } : {}), ...(started ? { started } : {}), ...(ready ? { ready } : {}), ...(owes ? { owes } : {}),
        ...(isOpenJob(job) && today && job.by < today.day ? { overdue: true } : {}),
        ...(change ? { change: { mine: (change.from === 'hirer') === mine, ...change.terms } } : {}),
        text: jobText(job, mine, today?.day, owes),
        actions: jobActions(world, character, job),
      };
    });
}

/** The chapter's jobs as the board has them, but for those called off: first those open, the soonest day first, then what is owed for, then the rest. */
export function jobsUp(world: Pick<Town['world'], 'jobs' | 'debts' | 'chapterNow' | 'clock'>): BoardJob[] {
  const { jobs, debts } = world;
  const today = chapterToday(world);
  const rank = (job: Job) => (job.state !== 'accepted' ? 0 : stillOwed(debts, job) ? 1 : 2);
  return jobs
    .filter((job) => job.state !== 'calledOff')
    .sort((a, b) => rank(a) - rank(b) || a.by - b.by || a.number - b.number)
    .map((job) => {
      const { number, hirer, worker, work, by, done, started, ready, state } = job;
      const owes = state === 'accepted' ? stillOwed(debts, job) : undefined;
      return { number, hirer: hirer.name, worker: worker.name, work, by, done, ...(started ? { started } : {}), ...(ready ? { ready } : {}), ...(isOpenJob(job) && today && by < today.day ? { overdue: true } : {}), state, ...(owes ? { owes } : {}) };
    });
}

// ---------------------------------------------------------------------------
// Words of a refusal, and the command
// ---------------------------------------------------------------------------

const ROLE: Record<JobDo, (name: string, number: number) => string> = {
  started: (name, n) => `Only ${name} can say that they have started on job ${n}.`,
  done: (name, n) => `Only ${name} can say job ${n} is done. You can accept it at any time.`,
  accept: (name, n) => `Only ${name} can accept job ${n}.`,
  callOff: (name, n) => `Only ${name} can call off job ${n}.`,
  keep: (name, n) => `Only ${name} can answer for job ${n}.`,
};
const FIRST_CELL: Record<CountedDoing, string> = { harvesting: 'harvest', planting: 'plant', watering: 'water' };
/** Why not, to `character`. */
export function jobRefusal(plan: JobRefusal, number: number, what: JobDo, character: string | undefined): string {
  if (plan.reason === 'noJob') return `You have no job ${number}.`;
  const { job } = plan;
  const name = job[other(sideOf(job, character) ?? 'hirer')].name;
  switch (plan.reason) {
    case 'closed': {
      if (job.state === 'calledOff') return `Job ${number} is called off already.`;
      if (job.state === 'unfinished') return `Job ${number} ended with the chapter, not finished.`;
      const owed = plan.owes ? ` ${job.hirer.character === character ? `You still owe ${name}` : `${name} still owes you`} ${amountText(plan.owes.what, plan.owes.count)}.` : '';
      return `Job ${number} is already accepted.${owed}`;
    }
    case 'role':
      return ROLE[what](name, number);
    case 'counted':
      return `The town counts this one: it starts with the first cell you ${FIRST_CELL[job.work.doing as CountedDoing]}.`;
    case 'again':
      return what === 'callOff' ? `You have asked to call off job ${number} already. ${name} has not agreed yet.` : what === 'done' ? `${job.work.doing !== 'own' && job.done >= job.work.count ? `Job ${number} is done already` : `You have said already that job ${number} is done`}. ${name} has not accepted it yet.` : `You have started on job ${number} already.`;
    case 'notAsked':
      return `Nobody asks to call off or change job ${number}.`;
  }
}

export const jobCommands = {
  // `chapter`: whose job it is, by its id.
  doJob: answeredAtOnce({
    args: { playerId: v.string(), chapter: v.number(), job: v.number(), what: jobDoValidator },
    plan: (town, { playerId, chapter, job, what }): JobPlan | Extract<ReturnType<typeof handsOf>, { ok: false }> => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const { chapterNow } = town.world;
      return chapterNow.state === 'none' || chapterNow.id !== chapter ? { ok: false, reason: 'noJob' } : planJob(town.world, hands.who.human, job, what);
    },
    apply: ({ world }, _, plan) => applyJob(world, plan),
    refusal: ({ playerId, job, what }, plan, town) => jobRefusal(plan as JobRefusal, job, what, town.playerOf(playerId)?.human),
  }),
};
