// What a player's CLI asks of trades (town-3fb.5) and of jobs (town-g8u.22), which are offered and answered alike: `trade`, `hire` and
// `job`. Definitions alone: town.ts registers them. Each runs the plan of the very command it sends (aiTown/trades.ts, jobs.ts), on
// the town as the commands sent before leave it.
import { ConvexError, ObjectType, v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import type { DatabaseReader, MutationCtx } from '../_generated/server';
import type { Actor } from '../aiTown/actor';
import { Keeping, countHeld } from '../aiTown/belongings';
import { beltTold } from '../aiTown/belt';
import { chapterToday, writeDown } from '../aiTown/debts';
import { myPosts } from '../aiTown/jobPosts';
import { JOB_WORDS, JobDo, applyJob, jobCommands, jobTold, jobRefusal, jobsView, writeJob } from '../aiTown/jobs';
import type { JobTerms, JobWork } from '../aiTown/job';
import { jobDidText, jobToldText } from '../aiTown/jobWords';
import { playerName } from '../aiTown/names';
import { inOneLine } from '../aiTown/notices';
import { helpless, outColdText } from '../aiTown/rest';
import { CROPS } from '../aiTown/soil';
import { knowsStack, shown, some, stackKindOf, told } from '../aiTown/stacks';
import { storesOf } from '../aiTown/stores';
import { tooFar } from '../aiTown/telling';
import { isTool } from '../aiTown/tools';
import {
  COINS, End, GivenItem, OFFER_MS, Offer, Side, applyTrade, asOffered, endOf, handsReach, knowsTerms, lacking, offerView, overText, planTrade, readDay, readSide, replacedBy, sideText,
  termsText, tradedText, unknownGoods,
} from '../aiTown/trades';
import { COINS_CONTRACT, DEALS_CONTRACT, JOBS_CONTRACT, POSTS_CONTRACT, TOOLS_CONTRACT, knows } from '../contract';
import { CarryState, WorldPlayer, carryState, checkMessage, loadPlayer, loadPlayerInfo, meAfter, outColdRefusal, playerNamed, refuseIfFainted, sendInput, withHands } from '../playerApi';
import { keepWorldAlive } from '../world';
import { atPosts, cancelPost, postJob, postUp, takePost } from './jobPosts';

const token = { token: v.string(), contract: v.optional(v.string()) };
type Token = { token: string; contract?: string };
type NameOf = (id: string) => string;
/** The two things that can be offered, as said in "You can't ...". */
type Offering = 'trade' | 'hire';
const NEEDS: Record<Offering, { since: string; what: string }> = {
  trade: { since: COINS_CONTRACT, what: 'Trading' },
  hire: { since: JOBS_CONTRACT, what: 'Hiring' },
};

/** Why I can't offer or answer now, whoever with; undefined: I can. */
const cantOffer = (me: WorldPlayer, contract: string | undefined, what: Offering) =>
  knows(contract, NEEDS[what].since) ? outColdRefusal(me, what === 'hire' ? 'hire anyone' : what, contract) : `${NEEDS[what].what} needs a newer town CLI. Update the town CLI.`;

/**
 * Why an offer from me to someone in view is refused whatever is on it: for me, for them, or for where we
 * stand; undefined: it isn't. `trade` and `hire` refuse with it, and `look` has them among a person's actions when
 * there is no such reason, so the two agree. It looks at nothing that either carries or holds.
 */
async function cantOfferTo(db: DatabaseReader, me: WorldPlayer, other: WorldPlayer, them: string, contract: string | undefined, what: Offering): Promise<string | undefined> {
  const mine = cantOffer(me, contract, what);
  if (mine) return mine;
  const character = other.human && (await db.get(other.human as Id<'characters'>));
  const cant = what === 'hire' ? "can't be hired" : "can't trade";
  if (!character || !knows(character.contract, NEEDS[what].since)) {
    return `${them} ${cant}${character ? ": their town CLI is older and doesn't know how" : ''}.`;
  }
  const out = helpless(other);
  if (out) return `${them} ${cant}: ${outColdText(them, out)}`;
  if (handsReach(me, other)) return undefined;
  return tooFar(contract, me.position, them, other.position, what);
}

/** Which of `trade` and `hire` I could do with this person in view now, in a conversation or not (town-3fb.5). */
export async function offerActions(db: DatabaseReader, carry: CarryState | undefined, me: WorldPlayer, playerId: string, nameOf: NameOf, contract: string | undefined) {
  const [mine, other] = [carry?.carrierOf(me.id), carry?.carrierOf(playerId)];
  if (!carry || !mine || !other) return [];
  // Hiring is for a day of the chapter.
  const could: Offering[] = ['trade', ...(chapterToday(carry.town.world) ? ['hire' as const] : [])];
  const can = await Promise.all(could.map(async (what) => ((await cantOfferTo(db, mine, other, nameOf(playerId), contract, what)) ? [] : [what])));
  return can.flat();
}

function sideOf(given: GivenItem[] | undefined, today: { day: number; days: number } | undefined, contract: string | undefined): Side {
  const side = readSide(given ?? [], today, (kind) => knowsStack(contract, kind));
  if ('problem' in side) throw new ConvexError(side.problem);
  return side;
}

// What I offer and don't have.
function refuseIfLacking(give: Side, me: WorldPlayer, keeping: Keeping) {
  const short = lacking(give, me, keeping);
  if (!short) return;
  const { what } = short.item;
  if (what === COINS) throw new ConvexError(`You have only ${sideText([{ what, count: me.coins ?? 0, when: 'now' }])}.`);
  const count = countHeld(keeping, me, what);
  const where = isTool(what) ? ['your arms, your belt and your store', 'your arms, on your belt or in your store'] : ['your arms and your store', 'your arms or your store'];
  throw new ConvexError(count ? `You have only ${told({ kind: what, count })}, in ${where[0]} together.` : `You have no ${some(what)}, in ${where[1]}.`);
}

// The offer an answer is about, of `offers`: trades, or jobs.
function offerMeant(offers: Offer[], me: string, what: 'accept' | 'decline' | 'cancel', name: string | undefined, nameOf: NameOf, of: Offering): Offer {
  if (what === 'cancel') {
    const mine = offers.find((o) => o.from === me);
    if (!mine) throw new ConvexError(of === 'hire' ? 'You have no job offer out.' : 'You have no offer out.');
    return mine;
  }
  const [offer, command] = of === 'hire' ? ['job offer', `job ${what === 'accept' ? 'take' : what}`] : ['offer', `trade ${what}`];
  const toMe = offers.filter((o) => o.to === me);
  const given = name?.trim();
  const found = given ? toMe.filter((o) => o.from === given || nameOf(o.from).toLowerCase() === given.toLowerCase()) : toMe;
  if (found.length === 1) return found[0];
  if (found.length) throw new ConvexError(`More than one ${offer} waits for your answer. Say whose: ${found.map((o) => `town ${command} ${nameOf(o.from)}`).join(', ')}.`);
  throw new ConvexError(given && toMe.length ? `No ${offer} from ${given} waits for your answer.` : `No ${offer} waits for your answer.`);
}

/** An older CLI is shown no offer with something owed by a day (town-g8u.1), or with goods it does not know (town-8lk.1), and none of a job. */
export const offersKnown = (offers: Offer[], contract: string | undefined) => offers.filter((o) => knowsTerms(contract, o));

// Offers to me, oldest first, and mine, with what answers each now, for `look`. `today`: of the chapter running.
export function offersView(offers: Offer[], me: WorldPlayer, nameOf: NameOf, today: number | undefined) {
  const toMe = offers.filter((o) => o.to === me.id).sort((a, b) => a.at - b.at);
  const mine = offers.find((o) => o.from === me.id);
  const view = (o: Offer, other: string) => ({ ...offerView(o), with: { playerId: other, name: nameOf(other) } });
  const answers = (o: Offer) => (o.job ? ['job take', 'job decline'] : ['trade accept', 'trade decline']);
  const actions = (o: Offer) => answers(o).map((what) => `${what}${toMe.filter((other) => !other.job === !o.job).length > 1 ? ` ${nameOf(o.from)}` : ''}`);
  return {
    ...(toMe.length ? { offers: toMe.map((o) => ({ ...view(o, o.from), text: `${nameOf(o.from)} offers you ${termsText(o, today)}.`, actions: actions(o) })) } : {}),
    ...(mine ? { myOffer: { ...view(mine, mine.to), text: `You offer ${nameOf(mine.to)} ${termsText(mine, today)}.`, actions: [mine.job ? 'hire cancel' : 'trade cancel'] } } : {}),
  };
}

/** Who asks, and the town as the commands sent before this one leave it. */
async function atOffers(ctx: MutationCtx, args: Token, what: Offering) {
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  const cant = cantOffer(me, args.contract, what);
  if (cant) throw new ConvexError(cant);
  const info = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
  const carry = await carryState(ctx.db, worldStatus.engineId, world);
  return { ctx, contract: args.contract, worldStatus, world, me, carry, nameOf: (id: string) => playerName(info, id), mine: meAfter(carry, me, what === 'hire' ? 'hire anyone' : what, args.contract) };
}
type AtOffers = Awaited<ReturnType<typeof atOffers>>;

/** Offers someone within reach what `terms` come to, in place of the offer I have out or the one they made me. */
async function makeOffer(at: AtOffers, what: Offering, name: string | undefined, dated: boolean, terms: () => { give: Side; want: Side; job?: JobTerms }) {
  const { ctx, contract, worldStatus, world, me, carry, nameOf, mine } = at;
  const to = playerNamed(world, me, nameOf, name);
  if (!to) throw new ConvexError(what === 'hire' ? 'Say whom to hire.' : 'Say who to trade with.');
  const them = nameOf(to);
  const { give, want, job } = terms();
  const other = carry.carrierOf(to);
  if (!other) throw new ConvexError(`${them} is no longer in the town.`);
  const refused = await cantOfferTo(ctx.db, mine, other, them, contract, what);
  if (refused) throw new ConvexError(refused);
  const theirs = (await ctx.db.get(other.human as Id<'characters'>))?.contract;
  if (dated && !knows(theirs, DEALS_CONTRACT)) {
    throw new ConvexError(`${them} can't be offered anything owed by a day: their town CLI is older and doesn't know how.`);
  }
  const unknown = unknownGoods(theirs, { give, want, job });
  if (unknown) throw new ConvexError(`${them} can't trade ${unknown}: their town CLI is older and doesn't know of it.`);
  const keeping = carry.town.world;
  await carry.readStores(storesOf(keeping.placed, mine));
  const offered = asOffered(give, mine, keeping);
  refuseIfLacking(offered, mine, keeping);
  const offer: Offer = { id: `${me.id}/${Date.now()}`, from: me.id, to, give: offered, want, ...(job ? { job } : {}), at: Date.now(), left: OFFER_MS };
  while (carry.offers.some((o) => o.id === offer.id)) offer.id += '+';
  const replaced = replacedBy(carry.offers, offer);
  await keepWorldAlive(ctx, worldStatus);
  await sendInput(ctx, worldStatus, 'offerTrade', { playerId: me.id, to, offer: offer.id, give: offer.give, want, ...(job ? { job } : {}), at: offer.at });
  const { id: _, ...view } = offerView(offer);
  return {
    did: 'offered' as const,
    offer: offer.id,
    with: them,
    ...view,
    // What is over by this: my offer out before it, or theirs to me.
    ...(replaced.length
      ? { replaced: replaced.map((o) => ({ mine: o.from === me.id, with: nameOf(o.from === me.id ? o.to : o.from), give: o.give, want: o.want })) }
      : {}),
    text: [
      `You offer ${them} ${termsText(offer, chapterToday(keeping)?.day)}.`,
      ...(job?.access ? [`With it they may work your fields until it is over.`] : []),
      ...replaced.map((o) => (o.from === me.id ? `You no longer offer ${nameOf(o.to)} ${termsText(o)}.` : `${nameOf(o.from)}'s offer of ${termsText(o)} is over.`)),
    ].join(' '),
  };
}

/** Accepts or declines an offer made to me, naming whose when there are several, or takes back mine. */
async function answerOffer(at: AtOffers, of: Offering, what: 'accept' | 'decline' | 'cancel', name: string | undefined) {
  const { ctx, contract, worldStatus, me, carry, nameOf, mine } = at;
  const offers = offersKnown(carry.offers, contract).filter((o) => !!o.job === (of === 'hire'));
  const offer = offerMeant(offers, me.id, what, name, nameOf, of);
  const them = nameOf(offer.from === me.id ? offer.to : offer.from);
  const answer = async (done?: boolean) => {
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'answerTrade', { playerId: me.id, offer: offer.id, what, ...(done === undefined ? {} : { done }) });
  };
  const { give, want, job } = offer;
  const terms = { give, want, ...(job ? { job } : {}) };
  if (what !== 'accept') {
    await answer();
    const how: End['how'] = what === 'cancel' ? 'cancelled' : 'declined';
    return { did: how, with: them, ...terms, text: overText(offer, { how }, nameOf, me.id) };
  }
  const maker = carry.carrierOf(offer.from);
  for (const who of [maker, mine]) if (who) await carry.readStores(storesOf(carry.town.world.placed, who));
  const plan = planTrade(offer, maker, mine, carry.town.world);
  await answer(plan.ok);
  if (!plan.ok) {
    const end = endOf(offer, plan);
    return { did: 'over' as const, how: end.how, with: them, ...terms, text: overText(offer, end, nameOf, me.id) };
  }
  applyTrade(carry.stores, maker!, mine, plan);
  const stored = plan.after.to.intoStore;
  // As the engine will write them down, with the numbers they will have.
  const town = { ...carry.town, nameOf };
  const made = writeDown(town, offer);
  const [taken] = writeJob(town, offer);
  const coins = mine.coins ?? 0;
  const jobText = taken && [jobToldText(jobTold(taken, 'worker')), ...(stored ? [`${told(stored)} went into your store.`] : [])].join(' ');
  return {
    did: taken ? ('took' as const) : ('traded' as const),
    with: them,
    gave: want,
    got: give,
    ...(taken ? { job: taken.job.number } : {}),
    ...(made.length ? { debts: made.map(({ debt: { number, owes, what: owed, count, by } }) => ({ number, mine: owes.character === mine.human, what: owed, count, by })) } : {}),
    coins,
    holding: mine.carrying ? shown(mine.carrying, contract) : null,
    // My belt, where tools went onto it or off it (town-p59.6).
    ...([...give, ...want].some((i) => isTool(i.what)) && knows(contract, TOOLS_CONTRACT) ? { belt: beltTold(mine) } : {}),
    // What of it my arms had no room for.
    ...(stored ? { stored } : {}),
    text: jobText ?? tradedText(them, want, give, coins, stored),
  };
}

// Trades (town-3fb.5, aiTown/trades.ts), all of it: offer someone within reach so much for so much, in
// place of the offer I have out or the one they made me; accept or decline an offer made to me, naming
// whose when there are several; take back mine. It takes no time and ends nothing. Accepting checks both
// sides as they are then: if one can't be met, nothing moves and the offer is over, and the reply says so,
// with why only if it was my side. What a side owes by a day is written down as a debt as we agree (town-g8u.1).
const givenItem = v.object({ what: v.string(), count: v.number(), by: v.optional(v.number()), in: v.optional(v.number()) });
const tradeArgs = {
  ...token,
  what: v.union(v.literal('offer'), v.literal('accept'), v.literal('decline'), v.literal('cancel')),
  name: v.optional(v.string()),
  // With `offer`: what I give and what I want for it; empty or absent: nothing.
  // `by`: owed by the end of that day of the chapter, or `in` that many days from today; neither: given now.
  give: v.optional(v.array(givenItem)),
  want: v.optional(v.array(givenItem)),
};
export const tradeDef = {
  args: tradeArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof tradeArgs>) => {
    const at = await atOffers(ctx, args, 'trade');
    if (args.what !== 'offer') return await answerOffer(at, 'trade', args.what, args.name);
    const dated = [...(args.give ?? []), ...(args.want ?? [])].some((i) => i.by !== undefined || i.in !== undefined);
    return await makeOffer(at, 'trade', args.name, dated, () => {
      const today = chapterToday(at.carry.town.world);
      if (dated && !knows(args.contract, DEALS_CONTRACT)) throw new ConvexError('An offer with a day needs a newer town CLI. Update the town CLI.');
      const [give, want] = [sideOf(args.give, today, args.contract), sideOf(args.want, today, args.contract)];
      if (!give.length && !want.length) throw new ConvexError('There is nothing on either side of that offer.');
      return { give, want };
    });
  },
};

// Hire someone within reach (town-g8u.22): so much of a kind of work on my fields, which the town counts, or anything else in my own `words`;
// by a day of the chapter; for so much `now`, as it is taken, and so much `after`, once I accept it. `access`: whether they may work my
// fields until it is over; absent: if they are to plant or harvest. It is offered as a trade is. `cancel`: take back the offer I have out.
// With the name `anyone` it goes up on the board, next to it, for the first who takes it (town-g8u.23); `cancel` then takes it down, by its number, `job`, if I have several up.
const pay = v.object({ what: v.string(), count: v.number() });
const hireArgs = {
  ...token,
  name: v.optional(v.string()),
  cancel: v.optional(v.boolean()),
  job: v.optional(v.number()),
  doing: v.optional(v.union(v.literal('plant'), v.literal('harvest'), v.literal('water'))),
  crop: v.optional(v.string()),
  count: v.optional(v.number()),
  words: v.optional(v.string()),
  by: v.optional(v.number()),
  in: v.optional(v.number()),
  now: v.optional(pay),
  after: v.optional(pay),
  access: v.optional(v.boolean()),
};
/** What a job is in someone's own words, checked. */
export function ownWords(words: string): string {
  // In quotes wherever it is told, so with none of its own that could seem to end them.
  const own = inOneLine(words).replace(/["“”]/g, "'");
  checkMessage(own, JOB_WORDS, 'What the job is');
  return own;
}
/** What is to be done, checked. */
function workOf({ doing, crop, count, words, contract }: ObjectType<typeof hireArgs>): JobWork {
  if (words !== undefined) return { doing: 'own', words: ownWords(words) };
  if (!doing) throw new ConvexError('Say what the job is.');
  if (count === undefined || !Number.isInteger(count) || count < 1) throw new ConvexError(`Say how many ${doing === 'harvest' ? 'to harvest' : `cells to ${doing}`}, as a whole number of at least 1.`);
  if (doing === 'water') return { doing: 'watering', count };
  const kind = stackKindOf(crop ?? '');
  const crops = Object.keys(CROPS).filter((c) => knowsStack(contract, c));
  if (!kind || !crops.includes(kind)) throw new ConvexError(`${crop?.trim() ? `"${crop.trim()}" is no crop.` : `Say what to ${doing}.`} Crops: ${crops.join(', ')}.`);
  return { doing: doing === 'plant' ? 'planting' : 'harvesting', crop: kind, count };
}
/** No character can have such a name (names.ts). */
const ANYONE = /^\s*any(one|body)\s*$/i;
export const hireDef = {
  args: hireArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof hireArgs>) => {
    const at = await atOffers(ctx, args, 'hire');
    const posts = knows(args.contract, POSTS_CONTRACT);
    if (args.cancel) {
      const offered = args.job === undefined && at.carry.offers.some((o) => o.from === at.me.id && o.job);
      return posts && !offered ? await cancelPost(await atPosts(ctx, args), args.job) : await answerOffer(at, 'hire', 'cancel', undefined);
    }
    const today = chapterToday(at.carry.town.world);
    if (!today) throw new ConvexError('No chapter is running, so there is no day to hire anyone by.');
    const terms = () => {
      const work = workOf(args);
      if (args.by === undefined && args.in === undefined) throw new ConvexError('Say by which day it is to be done.');
      const by = readDay({ what: '', count: 0, by: args.by, in: args.in }, today);
      if (typeof by === 'object') throw new ConvexError(by.problem);
      const [give, after] = [args.now, args.after].map((item) => sideOf(item ? [item] : [], today, args.contract));
      const access = args.access ?? (work.doing === 'planting' || work.doing === 'harvesting');
      return { give, want: [], job: { work, by, access, ...(after.length ? { after: { what: after[0].what, count: after[0].count } } : {}) } };
    };
    if (!posts || !ANYONE.test(args.name ?? '')) return await makeOffer(at, 'hire', args.name, false, terms);
    const { give: [now], job } = terms();
    return await postJob(await atPosts(ctx, args), job, now && { what: now.what, count: now.count });
  },
};

// Jobs (town-g8u.22): take or decline one that I am offered, as a trade is answered, naming whose when there are several; and of those taken,
// by their number, which can be left out when it is the only one: say that I have started or am done, accept one done for me, call one off, or
// go on with one that the other asks to call off, or that I did. `take` with a number takes that one from the board, next to it (town-g8u.23). `show`, or nothing: all of mine of this chapter, or the one. It takes no time.
const jobArgs = {
  ...token,
  what: v.optional(v.union(v.literal('show'), v.literal('take'), v.literal('decline'), v.literal('started'), v.literal('done'), v.literal('accept'), v.literal('callOff'), v.literal('keep'))),
  name: v.optional(v.string()),
  job: v.optional(v.number()),
};
const NONE_FITS: Record<JobDo, string> = {
  started: 'You have no job to start by saying so.',
  done: 'You have no job to say is done.',
  accept: 'You have no job to accept.',
  callOff: 'You have no job to call off.',
  keep: 'Nobody asks to call off a job of yours.',
};
const COMMAND: Record<JobDo, string> = { started: 'started', done: 'done', accept: 'accept', callOff: 'call off', keep: 'keep' };
/** The job meant: the number given, or the only one of mine that this can be done to now; with none, the only one open, for why not. */
function jobMeant(world: CarryState['town']['world'], me: Actor, what: JobDo): number {
  const open = jobsView(world, me.human).filter((j) => j.state === 'taken');
  const fit = open.filter((j) => j.actions.includes(what));
  if (fit.length === 1) return fit[0].number;
  if (fit.length) {
    throw new ConvexError(`More than one of your jobs fits. Say which: ${fit.map((j) => `town job ${COMMAND[what]} ${j.number}`).join(', ')}.`);
  }
  if (open.length === 1) return open[0].number;
  throw new ConvexError(NONE_FITS[what]);
}
export const jobDef = {
  args: jobArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof jobArgs>) => {
    const { what = 'show' } = args;
    if (what === 'take' && args.job !== undefined && knows(args.contract, POSTS_CONTRACT)) return await takePost(await atPosts(ctx, args), args.job);
    if (what === 'take' || what === 'decline') return await answerOffer(await atOffers(ctx, args, 'hire'), 'hire', what === 'take' ? 'accept' : what, args.name);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, JOBS_CONTRACT)) throw new ConvexError('Jobs need a newer town CLI. Update the town CLI.');
    if (what === 'show') {
      const { town } = await carryState(ctx.db, worldStatus.engineId, world);
      const jobs = jobsView(town.world, me.human, true).filter((j) => args.job === undefined || j.number === args.job);
      const posts = knows(args.contract, POSTS_CONTRACT) ? myPosts(town.world, me.human).filter((p) => args.job === undefined || p.number === args.job) : [];
      const all = [...posts, ...jobs];
      if (args.job !== undefined && !all.length) throw new ConvexError(postUp({ town }, args.job) ? `Job ${args.job} is on the board, for anyone to take there.` : `You have no job ${args.job}.`);
      return { did: 'shown' as const, jobs, ...(posts.length ? { posts } : {}), text: all.length ? all.map((j) => `${j.number}. ${j.text}`).join('\n') : 'You have no jobs this chapter.' };
    }
    refuseIfFainted(me, 'do that', args.contract);
    const { town } = await carryState(ctx.db, worldStatus.engineId, world);
    const { chapterNow } = town.world;
    const mine = town.playerOf(me.id) ?? me;
    const number = args.job ?? jobMeant(town.world, mine, what);
    const input = { playerId: me.id, chapter: chapterNow.state === 'none' ? 0 : chapterNow.id, job: number, what, answered: { character: me.human! } };
    const plan = withHands(jobCommands.doJob.plan(town, input));
    if (!plan.ok) throw new ConvexError(jobRefusal(plan, number, what, me.human));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'doJob', input);
    applyJob(town.world, plan);
    const { how, becomes, by } = plan;
    const other = becomes[by === 'hirer' ? 'worker' : 'hirer'].name;
    const owes = how === 'accepted' ? becomes.after : undefined;
    return { did: how, job: number, with: other, state: becomes.state, ...(owes ? { owes } : {}), text: jobDidText(how, becomes, other, owes) };
  },
};
