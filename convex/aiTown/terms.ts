// Changing what two have agreed on (town-g8u.24): a job once it is taken, or a debt. One of them asks, and nothing changes until the
// other agrees; but who is owed something can let it go alone. The town passes on what each asks, and neither suggests nor judges it.
//
// What is asked is kept with the job or the debt (`change`), one thing at a time: another, from either of them, takes its place, and so does
// asking to call the job off. It stands until it is answered, or what it is about is over or paid on.
//
// The rules here work on plain data, as in jobs.ts and debts.ts, so the engine and the player API decide in the same way.

import { Infer, v } from 'convex/values';
import { Town, answeredAtOnce, handsOf } from './command';
import type { Debt, DebtChange } from './debt';
import { DebtHappened, DebtSide, chapterToday, isOpen, keep, move } from './debts';
import { amountText } from './debtWords';
import { isUp } from './jobPosts';
import { Job, JobSide, JobTerms, isOpenJob, payValidator } from './job';
import { JobHappened, JobPlan, applyJob, other, planJob, sideOf, termsOf } from './jobs';
import { workText } from './jobWords';

/**
 * What someone asks for: only what is to change. `count`: how much work, or, of a debt, how much is still to be owed, 0 being none; `of`: what they
 * counted it in. `words`: of a job in the hirer's own. `after`: what is to be paid once it is accepted; none of it is nothing.
 */
export const askedValidator = v.object({ count: v.optional(v.number()), of: v.optional(v.string()), words: v.optional(v.string()), by: v.optional(v.number()), after: v.optional(payValidator), access: v.optional(v.boolean()) });
export type Asked = Infer<typeof askedValidator>;

/** Something of a debt: `how` one of its two, `by`, makes it `becomes`. */
type DebtPlan = { ok: true; of: 'debt'; how: DebtChange; debt: Debt; becomes: Debt; by: DebtSide };
type AskRefusal =
  // Of the number: there is nothing of theirs by it; it is up on the board; the job or the debt is over; or the other has left the town for good.
  | { reason: 'none' | 'up' | 'closed' | 'unpaid' }
  | { reason: 'gone'; with: string }
  // It is so already; or is asked for already, by them or by the other.
  | { reason: 'same' | 'again' }
  | { reason: 'theirs'; with: string }
  // Its day has passed since.
  | { reason: 'past'; day: number }
  // It is no such job, or a debt.
  | { reason: 'counted' | 'own' | 'kind'; job: Job }
  | { reason: 'callOff' | 'notOfDebt' }
  | { reason: 'debtKind' | 'more'; debt: Debt }
  // As they answer: they are the one who asked; or nobody did.
  | { reason: 'yours'; with: string }
  | { reason: 'notAsked' };
export type TermsPlan = { ok: true; of: 'job'; plan: JobPlan & { ok: true } } | DebtPlan | ({ ok: false } & AskRefusal);

const debtSide = (debt: Debt, character: string | undefined): DebtSide | undefined => (debt.owes.character === character ? 'owes' : debt.owed.character === character ? 'owed' : undefined);
const facing = (side: DebtSide): DebtSide => (side === 'owes' ? 'owed' : 'owes');

type Found = { job: Job; by: JobSide } | { debt: Debt; side: DebtSide } | { reason: 'none' | 'up' | 'closed' | 'unpaid' };
/** The job or the debt of theirs by a number: of a job that is accepted, what is owed for it. */
function found({ jobs, debts, posts }: Town['world'], character: string | undefined, number: number): Found {
  const job = jobs.find((j) => j.number === number);
  const by = job && sideOf(job, character);
  if (job && by && isOpenJob(job)) return { job, by };
  const debt = debts.find((d) => d.number === number);
  const side = debt && debtSide(debt, character);
  if (debt && side) return isOpen(debt) ? { debt, side } : { reason: debt.state === 'unpaid' ? 'unpaid' : 'closed' };
  if (by) return { reason: 'closed' };
  return { reason: posts.some((p) => p.number === number && isUp(p) && p.hirer.character === character) ? 'up' : 'none' };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const no = (why: AskRefusal): TermsPlan => ({ ok: false, ...why });

/** What asking for a change of one would do. */
export function planChange(world: Town['world'], character: string | undefined, number: number, asked: Asked): TermsPlan {
  const it = found(world, character, number);
  if ('reason' in it) return no(it);
  const today = chapterToday(world)?.day ?? 0;
  if (asked.by !== undefined && asked.by < today) return no({ reason: 'past', day: asked.by });
  return 'job' in it ? changeJob(it, asked) : changeDebt(it, asked);
}

function changeJob({ job, by }: { job: Job; by: JobSide }, { count, of, words, by: day, after, access }: Asked): TermsPlan {
  const { work } = job;
  const them = job[other(by)];
  if (count === 0) return no({ reason: 'callOff' });
  if (words !== undefined && work.doing !== 'own') return no({ reason: 'counted', job });
  if (count !== undefined && work.doing === 'own') return no({ reason: 'own', job });
  // Sowing is counted in cells, and may be said by its crop.
  if (of !== undefined && work.doing !== 'own' && !(of === 'cells' && work.doing !== 'harvesting') && !(work.doing !== 'watering' && of === work.crop)) return no({ reason: 'kind', job });
  if (them.gone) return no({ reason: 'gone', with: them.name });
  const now = termsOf(job);
  const { after: paid, ...rest } = now;
  const pays = after ?? paid;
  const terms: JobTerms = {
    ...rest,
    work: work.doing === 'own' ? { ...work, words: words ?? work.words } : { ...work, count: count ?? work.count },
    by: day ?? now.by,
    access: access ?? now.access,
    ...(pays?.count ? { after: { what: pays.what, count: pays.count } } : {}),
  };
  if (same(terms, now)) return no({ reason: 'same' });
  if (job.change && same(terms, job.change.terms)) return no(job.change.from === by ? { reason: 'again' } : { reason: 'theirs', with: them.name });
  const { askedOff: _, ...kept } = job;
  return { ok: true, of: 'job', plan: { ok: true, job, how: 'changeAsked', becomes: { ...kept, change: { from: by, terms } }, by } };
}

function changeDebt({ debt, side }: { debt: Debt; side: DebtSide }, { count, of, words, by: day, after, access }: Asked): TermsPlan {
  if (words !== undefined || after || access !== undefined) return no({ reason: 'notOfDebt' });
  if (of !== undefined && of !== debt.what) return no({ reason: 'debtKind', debt });
  const left = count ?? debt.left;
  if (left > debt.left) return no({ reason: 'more', debt });
  const { change, ...rest } = debt;
  if (left === 0 && side === 'owed') return { ok: true, of: 'debt', how: 'letGo', debt, becomes: rest, by: side };
  const them = debt[facing(side)];
  if (them.gone) return no({ reason: 'gone', with: them.name });
  const by = day ?? debt.by;
  const to = { left, ...(by === undefined || !left ? {} : { by }) };
  if (left === debt.left && by === debt.by) return no({ reason: 'same' });
  if (change && change.left === to.left && change.by === to.by) return no(change.from === side ? { reason: 'again' } : { reason: 'theirs', with: them.name });
  return { ok: true, of: 'debt', how: 'changeAsked', debt, becomes: { ...rest, change: { from: side, ...to } }, by: side };
}

export const answerValidator = v.union(v.literal('agree'), v.literal('keep'));
export type Answer = Infer<typeof answerValidator>;

/** What answering a change that is asked for would do: to agree to it, or to leave things as they are, which is also how the one who asked takes it back. A job that one asks to call off is answered so too. */
export function planAnswer(world: Town['world'], character: string | undefined, number: number, answer: Answer): TermsPlan {
  const it = found(world, character, number);
  if ('reason' in it) return no(it);
  const today = chapterToday(world)?.day ?? 0;
  if ('job' in it) {
    const { job, by } = it;
    const { change, askedOff, ...rest } = job;
    const from = change?.from ?? askedOff;
    if (!from) return no({ reason: 'notAsked' });
    if (answer === 'agree' && from === by) return no({ reason: 'yours', with: job[other(by)].name });
    if (answer === 'keep' || !change) {
      const plan = planJob(world, character, number, answer === 'keep' ? 'keep' : 'callOff');
      return plan.ok ? { ok: true, of: 'job', plan } : no({ reason: 'notAsked' });
    }
    const { terms } = change;
    if (terms.by !== job.by && terms.by < today) return no({ reason: 'past', day: terms.by });
    const { after: _, ready, ...stays } = rest;
    // Of what the town counts it is the count that says so, once that has changed; and what the worker said was done was the work as it was.
    const isReady = same(terms.work, job.work) ? ready : terms.work.doing !== 'own' && job.done >= terms.work.count;
    return { ok: true, of: 'job', plan: { ok: true, job, how: 'changed', becomes: { ...stays, ...terms, ...(isReady ? { ready: true } : {}) }, by } };
  }
  const { debt, side } = it;
  const { change, ...rest } = debt;
  if (!change) return no({ reason: 'notAsked' });
  if (answer === 'keep') return { ok: true, of: 'debt', how: change.from === side ? 'changeWithdrawn' : 'changeKept', debt, becomes: rest, by: side };
  if (change.from === side) return no({ reason: 'yours', with: debt[facing(side)].name });
  const { left, by } = change;
  if (left === 0) return { ok: true, of: 'debt', how: 'letGo', debt, becomes: rest, by: side };
  if (by !== undefined && by !== debt.by && by < today) return no({ reason: 'past', day: by });
  // What was paid stays paid: only what is still owed is less.
  const becomes: Debt = { ...rest, left, count: debt.count - (debt.left - left), ...(by === undefined ? {} : { by }), ...(debt.by === undefined && by !== undefined ? { forJob: true } : {}) };
  return { ok: true, of: 'debt', how: 'changed', debt, becomes, by: side };
}

/** Does it. */
export function applyTerms(world: Town['world'], plan: TermsPlan & { ok: true }): Array<JobHappened | DebtHappened> {
  if (plan.of === 'job') return applyJob(world, plan.plan);
  const { how, debt: was, becomes, by } = plan;
  keep(world, becomes);
  const today = chapterToday(world)?.day ?? 0;
  const moved = how === 'letGo' ? move(world, becomes, 'letGo') : how === 'changed' && becomes.state === 'overdue' && becomes.by! >= today ? move(world, becomes, 'outstanding') : undefined;
  return [{ what: 'debtChange', how, debt: moved?.debt ?? becomes, was, by }, ...(moved ? [moved] : [])];
}

/** The numbers of what the other asks a character to change, or to call off; and of what they ask for themselves. */
export function openChanges({ jobs, debts }: Pick<Town['world'], 'jobs' | 'debts'>, character: string | undefined): { toAnswer: number[]; mine: number[] } {
  const all = [
    ...jobs.filter(isOpenJob).map((j) => ({ number: j.number, by: sideOf(j, character), from: j.change?.from ?? j.askedOff })),
    ...debts.filter(isOpen).map((d) => ({ number: d.number, by: debtSide(d, character), from: d.change?.from })),
  ].filter(({ by, from }) => by && from);
  const numbers = (mine: boolean) => all.filter(({ by, from }) => (by === from) === mine).map(({ number }) => number);
  return { toAnswer: numbers(false), mine: numbers(true) };
}

// ---------------------------------------------------------------------------
// Words of a refusal, and the commands
// ---------------------------------------------------------------------------

/** Why not. */
export function termsRefusal(why: AskRefusal, number: number): string {
  switch (why.reason) {
    case 'none':
      return `You have no job or debt ${number}.`;
    case 'up':
      return `Job ${number} is on the board, and nobody has taken it. Take it down and put up another: town hire cancel ${number}.`;
    case 'closed':
      return `Nothing is left to change on ${number}: it is over.`;
    case 'unpaid':
      return `Debt ${number} is unpaid at the chapter's end. Nothing can be changed on it.`;
    case 'gone':
      return `${why.with} has left the town for good, so nobody can agree to change ${number}.`;
    case 'same':
      return `That is how ${number} is already.`;
    case 'again':
      return `You have asked for that already. To take it back: town keep ${number}.`;
    case 'theirs':
      return `That is what ${why.with} asks for already. To agree: town agree ${number}.`;
    case 'past':
      return `Day ${why.day} has passed, so it can't be by then. Ask for another day: town change ${number} by day <day>.`;
    case 'counted':
      return `Job ${number} is to ${workText(why.job.work)}. How much can change, but not what the work is.`;
    case 'own':
      return `Job ${number} is in your own words, or theirs: ${workText(why.job.work)}. To change it, say the new words in quotes.`;
    case 'kind':
      return `Job ${number} is to ${workText(why.job.work)}. How much can change, but not what the work is.`;
    case 'callOff':
      return `A job can't be changed to nothing. To call it off: town job call off ${number}.`;
    case 'notOfDebt':
      return `Of what is owed on ${number}, only how much and by which day can change.`;
    case 'debtKind':
      return `What is still owed on ${number} is ${amountText(why.debt.what, why.debt.left)}. How much can change, but not what it is paid in.`;
    case 'more':
      return `What is still owed on ${number} is ${amountText(why.debt.what, why.debt.left)}. It can be made less, but not more.`;
    case 'yours':
      return `You asked for that yourself: ${why.with} has to agree. To take it back: town keep ${number}.`;
    case 'notAsked':
      return `Nobody asks to change anything on ${number}.`;
  }
}

const ofChapter = { playerId: v.string(), chapter: v.number(), number: v.number() };
/** Who asks or answers; refused if they can't, or if the chapter it was about is over. */
const planned = (town: Town, { playerId, chapter }: { playerId: string; chapter: number }, plan: (character: string) => TermsPlan) => {
  const hands = handsOf(town, playerId);
  if (!hands.ok) return hands;
  const { chapterNow } = town.world;
  return chapterNow.state === 'none' || chapterNow.id !== chapter ? no({ reason: 'none' }) : plan(hands.who.human!);
};
export const termsCommands = {
  // `chapter`: whose job or debt it is, by its id.
  changeTerms: answeredAtOnce({
    args: { ...ofChapter, asked: askedValidator },
    plan: (town, args) => planned(town, args, (character) => planChange(town.world, character, args.number, args.asked)),
    apply: ({ world }, _, plan) => applyTerms(world, plan),
    refusal: ({ number }, plan) => termsRefusal(plan as AskRefusal, number),
  }),
  answerTerms: answeredAtOnce({
    args: { ...ofChapter, answer: answerValidator },
    plan: (town, args) => planned(town, args, (character) => planAnswer(town.world, character, args.number, args.answer)),
    apply: ({ world }, _, plan) => applyTerms(world, plan),
    refusal: ({ number }, plan) => termsRefusal(plan as AskRefusal, number),
  }),
};
