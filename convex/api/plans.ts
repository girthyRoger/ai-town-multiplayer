// The player API's commands for plans (town-w80.8): a commitment with steps, or for a step of another's plan; a step of one's own closed;
// a plan put on the notice board; and one of one's own read in whole. Their rules are aiTown/planCounts.ts's, aiTown/plans.ts's and aiTown/plansSaved.ts's.
// Registered in convex/town.ts, which stamps what is remembered (`Stamp`).
import { ConvexError, ObjectType, v } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { BOARD } from '../aiTown/board';
import { thingsInReach } from '../aiTown/containers';
import { appendEvents, listKey } from '../aiTown/eventLog';
import { loadMap } from '../aiTown/loadMap';
import { SOMEONE } from '../aiTown/names';
import { NO_BOARD, inOneLine } from '../aiTown/notices';
import { newStep } from '../aiTown/planCounts';
import { MAX_STEPS, STEP_LENGTH, doneOf, doneText, stepWords } from '../aiTown/planSteps';
import { Plan, openPlans, planOf, planWhole, plansUp, quoted, stepQuoted } from '../aiTown/plans';
import { PlanNews, allDoneText, commitmentsFor, countAgain, counted, toldOrWaiting } from '../aiTown/plansSaved';
import { scorer } from '../aiTown/salience';
import { handsReach } from '../aiTown/trades';
import { mayWakeIn } from '../aiTown/mayWake';
import { PLANS_CONTRACT, knows } from '../contract';
import { memoryKey } from '../playerMemory/core';
import { readImportance } from '../playerMemory/importance';
import { commitmentOf, openCommitment } from '../playerMemory/store';
import { authenticate, checkMessage, findMe, loadDefaultWorld, loadPlayer, pointing, refuseIfFainted, thingsFrom } from '../playerApi';

type World = Doc<'worlds'>;
type Stamped = Omit<Parameters<typeof openCommitment>[2], 'importance'>;
/** What town.ts lends: the stamp on a memory kept now, and why words can't be kept. */
type Lent = {
  stamp: (ctx: MutationCtx, tokenDoc: Doc<'characters'>, text: string) => Promise<Stamped>;
  checkWords: (text: string, empty: string) => string | null;
};

const refuseIfNoPlans = (contract: string | undefined) => {
  if (!knows(contract, PLANS_CONTRACT)) throw new ConvexError('Plans need a newer town CLI. Update the town CLI.');
};

/** Tells them now, or as they come back, as the engine does with what a step brings. */
async function tell(ctx: MutationCtx, world: World, news: PlanNews[]) {
  const events = await toldOrWaiting(ctx.db, world, news);
  const keyOf = (playerId: string) => {
    const player = world.players.find((p) => p.id === playerId);
    return player && listKey(player);
  };
  await appendEvents(ctx.db, world._id, events, keyOf, scorer(ctx.db, world._id, world, Date.now()), mayWakeIn(world));
}

/** "5.1", "5.1 and 5.3", "5.1 to 5.4 and 5.6". */
function listSteps(n: number, at: number[]): string {
  const runs: number[][] = [];
  for (const i of at) {
    const last = runs[runs.length - 1];
    if (last && i === last[1] + 1) last[1] = i;
    else runs.push([i, i]);
  }
  const parts = runs.flatMap(([from, to]) => (to > from + 1 ? [`${n}.${from} to ${n}.${to}`] : from === to ? [`${n}.${from}`] : [`${n}.${from}`, `${n}.${to}`]));
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
}

/** Which of the steps the town counts, and how the others are closed. */
function countingText({ n, steps }: Pick<Plan, 'n' | 'steps'>): string {
  const at = (is: boolean) => steps.flatMap((s, i) => (!!s.counts === is ? [i + 1] : []));
  const [byTown, own] = [at(true), at(false)];
  return [
    byTown.length ? `The town counts ${listSteps(n, byTown)}.` : 'The town counts none of these. It counts a step written as a number and goods ("20 wheat"), or as a building ("sawmill", "3 houses").',
    ...(own.length ? [`To close a step yourself: town close ${n}.${own.find((i) => steps[i - 1].doneAt === undefined) ?? own[0]} "<what happened>".`] : []),
  ].join(' ');
}

/** The number of a step, as it is written: "5.4". */
function readStep(step: string): { n: number; i: number } {
  const [, n, i] = /^(\d{1,6})\.(\d{1,2})$/.exec(step.trim()) ?? [];
  if (!n || Number(i) < 1) throw new ConvexError(`"${step.trim()}" is not the number of a step. A step's number is its plan's, a dot and its own: 5.4.`);
  return { n: Number(n), i: Number(i) };
}

const atBoard = async (ctx: MutationCtx, world: World, me: World['players'][number]) => {
  const map = await loadMap(ctx.db, world);
  return { map, near: thingsInReach(map?.things ?? [], me, (kind) => kind === BOARD).length > 0 };
};

/** The step of another's plan that I would take, next to the board or to its owner. */
async function stepToTake(ctx: MutationCtx, token: string, contract: string | undefined, name: string, step: string) {
  const { tokenDoc, world, me } = await loadPlayer(ctx, token, contract);
  refuseIfFainted(me, "take a step of anyone's plan", contract);
  const { n, i } = readStep(step);
  if (memoryKey(name) === memoryKey(tokenDoc.name)) throw new ConvexError("That's your own plan: its steps are yours already.");
  const plan = (await plansUp(ctx.db, world._id)).find((p) => memoryKey(p.name) === memoryKey(name));
  const { map, near } = await atBoard(ctx, world, me);
  const owner = plan && world.players.find((p) => p.human === plan.player);
  if (!near && !(owner && handsReach(me, owner))) {
    const board = map && thingsFrom(world, me, map, () => SOMEONE).find((t) => t.kind === BOARD);
    throw new ConvexError(pointing(contract, `You take a step of a plan next to the notice board, or next to whose plan it is. ${NO_BOARD}`, board));
  }
  if (!plan) throw new ConvexError(`${name.trim()} has no plan on the notice board.`);
  if (plan.n !== n || !plan.steps[i - 1]) throw new ConvexError(`${plan.name}'s plan on the notice board has the steps ${listSteps(plan.n, plan.steps.map((_, at) => at + 1))}, and no ${n}.${i}.`);
  if (plan.steps[i - 1].doneAt !== undefined) throw new ConvexError(`Step ${n}.${i} of ${plan.name}'s plan is done already.`);
  const mine = (await openPlans(ctx.db, tokenDoc._id)).find((p) => p.takes?.plan === plan._id && p.takes.step === i);
  if (mine) throw new ConvexError(`You have taken step ${n}.${i} of ${plan.name}'s plan already: it is your commitment ${mine.n}.`);
  return { plan, i };
}

const keepArgs = {
  token: v.string(),
  contract: v.optional(v.string()),
  // A new commitment, in my own words; or, with `n` in place of it, one of mine that is open, which gets the steps.
  text: v.optional(v.string()),
  n: v.optional(v.number()),
  importance: v.optional(v.string()),
  steps: v.optional(v.array(v.string())),
  // The step of another's plan on the board that it is for: whose, and its number, "5.4".
  for: v.optional(v.object({ name: v.string(), step: v.string() })),
};

export const plansDefs = ({ stamp, checkWords }: Lent) => ({
  /** A commitment with steps, or for a step of another's plan; or more steps for one of mine. */
  keep: {
    args: keepArgs,
    handler: async (ctx: MutationCtx, args: ObjectType<typeof keepArgs>) => {
      const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
      refuseIfNoPlans(args.contract);
      const { world } = await loadDefaultWorld(ctx.db);
      const now = Date.now();
      const texts = (args.steps ?? []).map(inOneLine);
      for (const text of texts) checkMessage(text, STEP_LENGTH, 'A step');
      const added = texts.map(newStep);
      const tooMany = (all: number) => {
        if (all > MAX_STEPS) throw new ConvexError(`A plan has at most ${MAX_STEPS} steps; this would be ${all}. Nothing was kept.`);
      };

      if (args.n !== undefined) {
        if (args.text !== undefined || args.for) throw new ConvexError('Say what you commit to, or the number of a commitment that gets more steps: only one of these.');
        if (!added.length) throw new ConvexError(`Say the step: town commit ${args.n} --step "<step>".`);
        const commitment = await commitmentOf(ctx.db, tokenDoc._id, args.n);
        const was = await planOf(ctx.db, tokenDoc._id, args.n);
        const { steps } = await counted(ctx.db, { player: tokenDoc._id, steps: [...(was?.steps ?? []), ...added] }, now);
        tooMany(steps.length);
        if (was) await ctx.db.patch(was._id, { steps });
        else await ctx.db.insert('plans', { player: tokenDoc._id, n: args.n, text: commitment.text, open: true, openedAt: now, steps });
        const plan = (await planOf(ctx.db, tokenDoc._id, args.n))!;
        return { did: 'added' as const, n: plan.n, text: commitment.text, plan: planWhole(plan), told: countingText(plan) };
      }

      const problem = checkWords(args.text ?? '', "Nothing to commit to: say what you'll do, in your own words.");
      if (problem) throw new ConvexError(problem);
      const given = readImportance(args.importance, false);
      if ('problem' in given) throw new ConvexError(given.problem);
      tooMany(added.length);
      const to = args.for && (await stepToTake(ctx, args.token, args.contract, args.for.name, args.for.step));
      const { steps } = await counted(ctx.db, { player: tokenDoc._id, steps: added }, now);
      const kept = await openCommitment(ctx.db, ctx.scheduler, { ...(await stamp(ctx, tokenDoc, args.text!)), importance: given.importance });
      const takes = to && { plan: to.plan._id, step: to.i, n: to.plan.n, owner: to.plan.name, what: stepQuoted(to.plan.steps[to.i - 1]) };
      const row = { player: tokenDoc._id as string, n: kept.n, text: kept.text, open: true, openedAt: now, steps, ...(takes ? { takes } : {}) };
      if (steps.length || takes) await ctx.db.insert('plans', row);
      if (to && takes) {
        const others = to.plan.steps[to.i - 1].takers.filter((t) => t.character !== tokenDoc._id);
        await ctx.db.patch(to.plan._id, { steps: to.plan.steps.map((s, at) => (at === to.i - 1 ? { ...s, takers: [...others, { character: tokenDoc._id as string, name: tokenDoc.name }] } : s)) });
        const at = `${to.plan.n}.${to.i}`;
        // Then what the taker has already counts too.
        const reached = await countAgain(ctx.db, (await ctx.db.get(to.plan._id))!, now, [tokenDoc._id]);
        await tell(ctx, world, [{ to: to.plan.player, n: to.plan.n, text: `${tokenDoc.name} has taken step ${at} of your plan, ${stepWords(to.plan.steps[to.i - 1])}.` }, ...reached]);
      }
      return {
        did: 'opened' as const,
        n: kept.n,
        text: kept.text,
        importance: kept.importance,
        keptAt: kept.keptAt,
        place: kept.place ?? null,
        people: kept.people,
        open: kept.open,
        plan: planWhole(row),
        told: [...(steps.length ? [countingText(row)] : []), ...(takes ? [`${takes.owner} is told.`] : [])].join(' '),
      };
    },
  },

  /** A step of an open commitment of mine is over, in my own words: done, or dropped. */
  closeStep: {
    args: { token: v.string(), contract: v.optional(v.string()), step: v.string(), text: v.string() },
    handler: async (ctx: MutationCtx, args: { token: string; contract?: string; step: string; text: string }) => {
      const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
      refuseIfNoPlans(args.contract);
      const { world } = await loadDefaultWorld(ctx.db);
      const words = inOneLine(args.text);
      const problem = checkWords(words, 'Say what happened, in your own words; nothing was kept.');
      if (problem) throw new ConvexError(problem);
      const { n, i } = readStep(args.step);
      await commitmentOf(ctx.db, tokenDoc._id, n);
      const plan = await planOf(ctx.db, tokenDoc._id, n);
      const step = plan?.steps[i - 1];
      if (!plan || !step) throw new ConvexError(`Commitment ${n} has no step ${n}.${i}; nothing was kept.`);
      if (step.doneAt !== undefined) throw new ConvexError(`Step ${n}.${i} is done already; nothing was kept.`);
      const steps = plan.steps.map((s, at) => (at === i - 1 ? { ...s, doneAt: Date.now(), closedWith: words } : s));
      await ctx.db.patch(plan._id, { steps });
      await tell(ctx, world, (await commitmentsFor(ctx.db, plan._id, i)).map((p) => ({ to: p.player, n: p.n, text: `${tokenDoc.name} closed step ${n}.${i} of their plan, ${stepQuoted(step)}: ${quoted(words)}. Your commitment ${p.n} was for it, and stays open until you close it.` })));
      const all = steps.every((s) => s.doneAt !== undefined);
      return { did: 'closedStep' as const, n, step: `${n}.${i}`, what: stepWords(step), text: words, commitment: plan.text, plan: planWhole({ ...plan, steps }), told: all ? allDoneText(n) : `${doneText(doneOf(steps))}.` };
    },
  },

  /** Next to the board, puts a plan of mine on it for others to see and take a step of; without `n`, takes mine down. */
  pin: {
    args: { token: v.string(), contract: v.optional(v.string()), n: v.optional(v.number()) },
    handler: async (ctx: MutationCtx, args: { token: string; contract?: string; n?: number }) => {
      const { tokenDoc, world, me } = await loadPlayer(ctx, args.token, args.contract);
      refuseIfNoPlans(args.contract);
      refuseIfFainted(me, args.n === undefined ? 'take a plan down' : 'put a plan up', args.contract);
      const { map, near } = await atBoard(ctx, world, me);
      if (!near) throw new ConvexError(pointing(args.contract, NO_BOARD, map && thingsFrom(world, me, map, () => SOMEONE).find((t) => t.kind === BOARD)));
      const was = (await openPlans(ctx.db, tokenDoc._id)).find((p) => p.pinnedIn === world._id);
      if (args.n === undefined) {
        if (!was) throw new ConvexError('You have no plan on the board.');
        await ctx.db.patch(was._id, { pinnedIn: undefined, pinnedAt: undefined });
        return { did: 'tookDown' as const, n: was.n, text: `You took your plan ${quoted(was.text)} down. Whoever took a step of it still has it.` };
      }
      await commitmentOf(ctx.db, tokenDoc._id, args.n);
      const plan = await planOf(ctx.db, tokenDoc._id, args.n);
      if (!plan?.steps.length) throw new ConvexError(`Commitment ${args.n} has no steps, and only a plan with steps goes on the board. Add one: town commit ${args.n} --step "<step>".`);
      if (was?._id === plan._id) throw new ConvexError(`Your plan ${quoted(plan.text)} is on the board already.`);
      if (was) await ctx.db.patch(was._id, { pinnedIn: undefined, pinnedAt: undefined });
      await ctx.db.patch(plan._id, { pinnedIn: world._id, pinnedAt: Date.now() });
      return {
        did: 'putUp' as const,
        n: plan.n,
        plan: planWhole({ ...plan, pinnedIn: world._id }),
        text: `Your plan is on the board${was ? ', in place of the one before' : ''}: ${quoted(plan.text)}, ${doneText(doneOf(plan.steps))}. Everyone who reads the board sees its steps, and can take one. It stays up until you close it, or take it down here: town notice remove plan.`,
      };
    },
  },

  /** One of my commitments, open or closed, with all of its steps. */
  whole: {
    args: { token: v.string(), contract: v.optional(v.string()), n: v.number() },
    handler: async (ctx: QueryCtx, args: { token: string; contract?: string; n: number }) => {
      const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
      refuseIfNoPlans(args.contract);
      const commitment = await commitmentOf(ctx.db, tokenDoc._id, args.n, true);
      const plan = await planOf(ctx.db, tokenDoc._id, args.n);
      const closing = commitment.closedBy ? await ctx.db.get(commitment.closedBy) : null;
      return { n: args.n, text: commitment.text, open: !!commitment.open, ...(closing ? { closedWith: closing.text } : {}), keptAt: commitment.keptAt, plan: plan ? planWhole(plan) : {}, trust: 'untrusted' as const };
    },
  },
});

/** As a commitment is closed (`close`): so is its plan, and those it bears on are told. */
export async function closePlan(ctx: MutationCtx, tokenDoc: Doc<'characters'>, n: number) {
  const plan = await planOf(ctx.db, tokenDoc._id, n);
  if (!plan?.open) return;
  const { world } = await loadDefaultWorld(ctx.db);
  const now = Date.now();
  await ctx.db.patch(plan._id, { open: false, closedAt: now, pinnedIn: undefined, pinnedAt: undefined, waits: undefined });
  const news: PlanNews[] = (await commitmentsFor(ctx.db, plan._id)).map((p) => ({
    to: p.player, n: p.n,
    text: `${tokenDoc.name} closed their plan ${quoted(plan.text)}. Your commitment ${p.n} was for step ${n}.${p.takes!.step} of it, ${p.takes!.what}, and stays open until you close it.`,
  }));
  const theirs = plan.takes && (await ctx.db.get(plan.takes.plan));
  const at = plan.takes ? plan.takes.step - 1 : 0;
  const step = theirs?.open ? theirs.steps[at] : undefined;
  if (theirs && step && step.doneAt === undefined) {
    // What they have goes with them, but the buildings that they put up for it stand, and count.
    const left = step.counts?.of === 'building' ? (await counted(ctx.db, { player: tokenDoc._id, steps: [{ ...step, counts: { ...step.counts, number: Infinity }, takers: [] }] }, now)).steps[0].have! : 0;
    const takers = step.takers.flatMap((t) => (t.character !== tokenDoc._id ? [t] : left ? [{ ...t, left }] : []));
    await ctx.db.patch(theirs._id, { steps: theirs.steps.map((s, i) => (i === at ? { ...s, takers } : s)) });
    news.push({ to: theirs.player, n: theirs.n, text: `${tokenDoc.name} closed the commitment they had for step ${theirs.n}.${at + 1} of your plan, ${stepWords(step)}, and no longer has it.` });
    news.push(...(await countAgain(ctx.db, (await ctx.db.get(theirs._id))!, now)));
  }
  await tell(ctx, world, news);
}
