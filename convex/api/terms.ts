// What a player's CLI asks of changing what two have agreed on (town-g8u.24): `change` and `answerChange`. Definitions alone: town.ts
// registers them. Each runs the plan of the very command it sends (aiTown/terms.ts), on the town as the commands sent before leave it.
import { ConvexError, ObjectType, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { chapterToday } from '../aiTown/debts';
import { debtChangeText } from '../aiTown/debtWords';
import { payValidator } from '../aiTown/job';
import { jobDidText } from '../aiTown/jobWords';
import { Answer, Asked, TermsPlan, answerValidator, applyTerms, openChanges, termsCommands, termsRefusal } from '../aiTown/terms';
import { knowsStack } from '../aiTown/stacks';
import { readDay, readSide } from '../aiTown/trades';
import { TERMS_CONTRACT, knows } from '../contract';
import { carryState, loadPlayer, refuseIfFainted, sendInput, withHands } from '../playerApi';
import { keepWorldAlive } from '../world';
import { ownWords } from './offers';

const token = { token: v.string(), contract: v.optional(v.string()) };

/** Who asks, and the town as the commands sent before this one leave it. */
async function atTerms(ctx: MutationCtx, args: { token: string; contract?: string }) {
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  if (!knows(args.contract, TERMS_CONTRACT)) throw new ConvexError('Changing what was agreed needs a newer town CLI. Update the town CLI.');
  refuseIfFainted(me, 'do that', args.contract);
  const { town } = await carryState(ctx.db, worldStatus.engineId, world);
  const { chapterNow } = town.world;
  return { ctx, contract: args.contract, worldStatus, me, town, chapter: chapterNow.state === 'none' ? 0 : chapterNow.id };
}
type AtTerms = Awaited<ReturnType<typeof atTerms>>;

/** Does it to what I was answered it is, and says so. */
function did({ me, town }: AtTerms, number: number, plan: TermsPlan & { ok: true }) {
  applyTerms(town.world, plan);
  if (plan.of === 'job') {
    const { how, job, becomes, by } = plan.plan;
    const other = becomes[by === 'hirer' ? 'worker' : 'hirer'].name;
    return { did: how, number, of: 'job' as const, with: other, text: jobDidText(how, becomes, other, undefined, job) };
  }
  const { how, debt, becomes, by } = plan;
  const mine = debt.owes.character === me.human;
  const other = debt[by === 'owes' ? 'owed' : 'owes'].name;
  return { did: how, number, of: 'debt' as const, with: other, text: debtChangeText(how, becomes, debt, mine, other) };
}

/** A number of something, 0 being none of it, by the kind the town knows it as. */
function countOf({ what, count }: { what: string; count: number }, contract: string | undefined) {
  if (!Number.isInteger(count) || count < 0) throw new ConvexError(`Say how many ${what.trim()}, as a whole number.`);
  if (/^cells?$/i.test(what.trim())) return { what: 'cells', count };
  const side = readSide([{ what, count: count || 1 }], undefined, (kind) => knowsStack(contract, kind));
  if ('problem' in side) throw new ConvexError(side.problem);
  return { what: side[0].what, count };
}

// Ask to change a job of mine that is taken, or a debt, by its number; or, as the one it is owed to, let a debt go. Only what is given is to change:
// `to`, how much work, or how much is still to be owed, none being nothing; `words`, of a job in the hirer's own; the day, as in `hire`; `after`, what
// is paid once it is accepted, 0 being nothing; and `access`. It takes no time, and either of the two may be anywhere. The other is told, and answers.
const changeArgs = {
  ...token,
  number: v.number(),
  to: v.optional(v.object({ what: v.optional(v.string()), count: v.number() })),
  words: v.optional(v.string()),
  by: v.optional(v.number()),
  in: v.optional(v.number()),
  after: v.optional(payValidator),
  access: v.optional(v.boolean()),
};
export const changeDef = {
  args: changeArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof changeArgs>) => {
    const at = await atTerms(ctx, args);
    const { me, town, contract, chapter } = at;
    const { number, to, words, after, access } = args;
    const dated = args.by !== undefined || args.in !== undefined;
    if (!to && words === undefined && !dated && !after && access === undefined) throw new ConvexError('Say what is to change.');
    const amount = to && (to.what === undefined ? { count: countOf({ what: 'cells', count: to.count }, contract).count } : countOf({ ...to, what: to.what }, contract));
    const day = dated ? readDay({ what: '', count: 0, by: args.by, in: args.in }, chapterToday(town.world)) : undefined;
    if (typeof day === 'object') throw new ConvexError(day.problem);
    const pay = after && countOf(after, contract);
    if (pay?.what === 'cells') throw new ConvexError('Cells are no pay.');
    const asked: Asked = {
      ...(amount ? { count: amount.count, ...('what' in amount && amount.count ? { of: amount.what } : {}) } : {}),
      ...(words === undefined ? {} : { words: ownWords(words) }),
      ...(day === undefined ? {} : { by: day }),
      ...(pay ? { after: pay } : {}),
      ...(access === undefined ? {} : { access }),
    };
    const input = { playerId: me.id, chapter, number, asked, answered: { character: me.human! } };
    const plan = withHands(termsCommands.changeTerms.plan(town, input));
    if (!plan.ok) throw new ConvexError(termsRefusal(plan, number));
    await keepWorldAlive(ctx, at.worldStatus);
    await sendInput(ctx, at.worldStatus, 'changeTerms', input);
    return did(at, number, plan);
  },
};

/** The one meant: the number given, or the only one that this can answer. */
function meant({ me, town }: AtTerms, given: number | undefined, answer: Answer): number {
  if (given !== undefined) return given;
  const { toAnswer, mine } = openChanges(town.world, me.human);
  const fit = answer === 'agree' ? toAnswer : [...toAnswer, ...mine];
  if (fit.length === 1) return fit[0];
  throw new ConvexError(fit.length ? `More than one fits. Say which: ${fit.map((n) => `town ${answer} ${n}`).join(', ')}.` : 'Nobody asks you to change anything.');
}

// Answer what the other asks to change, or to call off: `agree`, or `keep` things as they are, which is also how I take back what I asked. By its number, which can be left out when only one waits.
const answerArgs = { ...token, answer: answerValidator, number: v.optional(v.number()) };
export const answerChangeDef = {
  args: answerArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof answerArgs>) => {
    const at = await atTerms(ctx, args);
    const number = meant(at, args.number, args.answer);
    const input = { playerId: at.me.id, chapter: at.chapter, number, answer: args.answer, answered: { character: at.me.human! } };
    const plan = withHands(termsCommands.answerTerms.plan(at.town, input));
    if (!plan.ok) throw new ConvexError(termsRefusal(plan, number));
    await keepWorldAlive(ctx, at.worldStatus);
    await sendInput(ctx, at.worldStatus, 'answerTerms', input);
    return did(at, number, plan);
  },
};
