// What a player's CLI asks of jobs on the board (town-g8u.23): `hire` with `anyone`, and `job` with `take` and a number, of api/offers.ts.
// Each runs the plan of the very command it sends (aiTown/jobPosts.ts), on the town as the commands sent before leave it.
import { ConvexError } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { chapterToday } from '../aiTown/debts';
import { amountText } from '../aiTown/debtWords';
import type { JobTerms, Pay } from '../aiTown/job';
import { jobOfferText, jobToldText, workText } from '../aiTown/jobWords';
import { applyPost, applyTake, cancelRefusal, isUp, jobPostCommands, myPosts, postRefusal, takeRefusal } from '../aiTown/jobPosts';
import { jobTold } from '../aiTown/jobs';
import { playerName } from '../aiTown/names';
import { knowsStack, shown, told } from '../aiTown/stacks';
import { storesOf } from '../aiTown/stores';
import { CarryState, WorldPlayer, carryState, loadPlayer, loadPlayerInfo, meAfter, sendInput, withHands } from '../playerApi';
import { keepWorldAlive } from '../world';

/** Who asks, and the town as the commands sent before this one leave it, with where things are. */
export async function atPosts(ctx: MutationCtx, args: { token: string; contract?: string }) {
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  const info = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
  const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
  const { chapterNow } = carry.town.world;
  const town = { ...carry.town, things: carry.town.things, map: carry.town.map, nameOf: (id: string) => playerName(info, id) };
  return { ctx, contract: args.contract, worldStatus, me, carry, town, mine: meAfter(carry, me, 'hire anyone', args.contract), chapter: chapterNow.state === 'none' ? 0 : chapterNow.id };
}
type AtPosts = Awaited<ReturnType<typeof atPosts>>;
const answered = (me: WorldPlayer) => ({ character: me.human! });

/** Puts a job up on the board for anyone. */
export async function postJob({ ctx, worldStatus, me, carry, town, mine, chapter }: AtPosts, job: JobTerms, now: Pay | undefined) {
  await carry.readStores(storesOf(town.world.placed, mine));
  const input = { playerId: me.id, chapter, job, ...(now ? { now } : {}), answered: answered(me) };
  const plan = withHands(jobPostCommands.postJob.plan(town, input));
  if (!plan.ok) throw new ConvexError(postRefusal(plan));
  await keepWorldAlive(ctx, worldStatus);
  await sendInput(ctx, worldStatus, 'postJob', input);
  const { number } = applyPost(town, me.id, input, plan).post;
  const terms = jobOfferText(job, now, chapterToday(town.world)?.day);
  return {
    did: 'posted' as const,
    job: number,
    work: job.work,
    by: job.by,
    access: job.access,
    text: `You put up on the board, for anyone to take, ${terms}. It is job ${number}.${job.access ? ' Whoever takes it may work your fields until it is over.' : ''} To take it down: town hire cancel ${number}.`,
  };
}

/** Takes one of mine down: the number given, or the only one I have up. */
export async function cancelPost({ ctx, worldStatus, me, town, chapter }: AtPosts, given: number | undefined) {
  const up = myPosts(town.world, me.human);
  if (given === undefined && up.length > 1) throw new ConvexError(`You have more than one job on the board. Say which: ${up.map((p) => `town hire cancel ${p.number}`).join(', ')}.`);
  const number = given ?? up[0]?.number;
  if (number === undefined) throw new ConvexError('You have no job offer out, and no job on the board.');
  const input = { playerId: me.id, chapter, job: number, answered: answered(me) };
  const plan = withHands(jobPostCommands.cancelPost.plan(town, input));
  if (!plan.ok) throw new ConvexError(cancelRefusal(plan, number));
  await keepWorldAlive(ctx, worldStatus);
  await sendInput(ctx, worldStatus, 'cancelPost', input);
  return { did: 'cancelled' as const, job: number, text: `You took job ${number} (${workText(plan.post.work)}) off the board.` };
}

/** Takes one that anyone can take. */
export async function takePost({ ctx, contract, worldStatus, me, carry, town, mine, chapter }: AtPosts, number: number) {
  const post = town.world.posts.find((p) => p.number === number);
  if (post) for (const who of [mine, { human: post.hirer.character }]) await carry.readStores(storesOf(town.world.placed, who));
  const input = { playerId: me.id, chapter, job: number };
  const plan = withHands(jobPostCommands.takePost.plan(town, input));
  if (!plan.ok) throw new ConvexError(takeRefusal(plan, number));
  const { hirer, now, after } = plan.post;
  if ([now, after].some((pay) => pay && !knowsStack(contract, pay.what))) throw new ConvexError('What that job pays needs a newer town CLI. Update the town CLI.');
  await keepWorldAlive(ctx, worldStatus);
  const short = 'short' in plan;
  await sendInput(ctx, worldStatus, 'takePost', { ...input, done: !short, answered: answered(me) });
  if (short) {
    return { did: 'notTaken' as const, job: number, with: hirer.name, text: `Job ${number} is not yours: ${hirer.name} doesn't have what is to be paid now. It stays on the board, and ${hirer.name} is told.` };
  }
  const [taken] = applyTake(town, me.id, plan);
  const stored = plan.after.to.intoStore;
  return {
    did: 'took' as const,
    job: number,
    with: hirer.name,
    got: now ? [{ ...now, when: 'now' as const }] : [],
    coins: mine.coins ?? 0,
    holding: mine.carrying ? shown(mine.carrying, contract) : null,
    ...(stored ? { stored } : {}),
    text: [
      taken.what === 'job' && jobToldText(jobTold(taken, 'worker')),
      plan.stale && now && `The ${amountText(now.what, now.count)} ${now.count === 1 ? 'is' : 'are'} no longer fresh.`,
      stored && `${told(stored)} went into your store.`,
    ].filter(Boolean).join(' '),
  };
}

/** Whether one of that number is up, whoever's. */
export const postUp = ({ town }: Pick<CarryState, 'town'>, number: number) => town.world.posts.some((p) => p.number === number && isUp(p));
