// What a player's CLI asks of what characters let and sell to each other (epic town-r1r, town-beo.21). Definitions alone: town.ts
// registers them. Each runs the plan of the very command it sends, on the town as the commands sent before leave it.
import { readerIn } from '../aiTown/bookOf';
import { ConvexError, ObjectType, v } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import { beltTold } from '../aiTown/belt';
import { isBuyer } from '../aiTown/buyers';
import { thingsInReach } from '../aiTown/containers';
import { buyAt, fillAt, marketOf, planBuyWare } from '../aiTown/counterCommands';
import { applyFetch, applyStock, applyUnstock, applyUnwant, applyWant, planFetch, planFill, planStock, planUnstock, planUnwant, planWant } from '../aiTown/counters';
import { boughtText, buyRefusal, collectedText, counterNow, fetchRefusal, fillRefusal, filledText, stockRefusal, stockedText, unstockedText, unwantedText, wantRefusal, wantedText } from '../aiTown/counterWords';
import { COUNTER, SAW_BENCH } from '../aiTown/fittings';
import { SOMEONE } from '../aiTown/names';
import { madeBy, planMake } from '../aiTown/recipes';
import { sawRefusal } from '../aiTown/refusals';
import { applyPrice, feesDue, isRented, lettingTo, planPrice, priceRefusal, pricedText } from '../aiTown/rents';
import { shelvesOf } from '../aiTown/shelves';
import { knowsStack, shown, stackKindOf, told } from '../aiTown/stacks';
import { SAWMILL_CONTRACT, knows } from '../contract';
import { spiritsOf } from '../aiTown/workSpeed';
import { CarryState, WorldPlayer, answered as answeredOf, carryState, countOf, loadPlayer, meAfter, pointingIn, reasonOf, refuseIfCantFarm, refuseIfFainted, refuseWork, sendInput, speedTold, thingsFrom } from '../playerApi';
import { keepWorldAlive } from '../world';

const token = { token: v.string(), contract: v.optional(v.string()) };

/** Who asks, and the town as the commands sent before this one leave it. `needs`: what an older CLI is told that it can't do. */
async function inTrade(ctx: MutationCtx, args: { token: string; contract?: string }, what: string, needs: string) {
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  if (!knows(args.contract, SAWMILL_CONTRACT)) throw new ConvexError(`${needs} needs a newer town CLI. Update the town CLI.`);
  refuseIfFainted(me, what, args.contract);
  const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
  const mine = meAfter(carry, me, what, args.contract);
  const { town } = carry;
  /** Refused for want of something in reach, it points to the nearest in view. */
  const refuseNone = (why: string, wanted: (thing: { kind: string }) => boolean): never => {
    const seen = town.map ? thingsFrom(world, me, town.map, () => SOMEONE, undefined, carry, undefined, args.contract) : [];
    throw new ConvexError(pointingIn(args.contract, why, seen, wanted, town.world.things, town.map));
  };
  return { worldStatus, world, me, carry, mine, town, refuseNone, answered: { character: mine.human! } };
}

const priceArgs = { ...token, coins: v.optional(v.number()) };
/**
 * What I ask others for a day's use of the nearest thing of mine within reach (town-r1r.4), any price I like; without `coins`,
 * nobody else may use it, as it is until I set one. It takes no time. Whoever has paid for today may use it until morning.
 */
export const price = {
  args: priceArgs,
  handler: async (ctx: MutationCtx, { coins, ...args }: ObjectType<typeof priceArgs>) => {
    const { worldStatus, mine, town, refuseNone, answered } = await inTrade(ctx, args, 'set a price', 'Setting a price');
    const plan = planPrice(town.things, lettingTo(town.world, mine.human), mine, coins);
    if (!plan.ok) {
      const why = priceRefusal(plan);
      if (plan.reason === 'none') return refuseNone(why, (t) => isRented(t.kind));
      throw new ConvexError(why);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'price', { playerId: mine.id, thing: plan.id, ...(coins === undefined ? {} : { price: coins }), answered });
    applyPrice(town.world.placed, plan);
    return { did: 'priced' as const, id: plan.id, kind: plan.kind, price: plan.price ?? null, text: pricedText(plan) };
  },
};

const PLANK = 'plank';
const sawArgs = { ...token, count: v.optional(v.number()), because: v.optional(v.string()) };
/**
 * Saw the logs I carry into planks at a saw bench within reach (town-r1r.2), one log for each: `count` of them, or all. It is work
 * as cooking is: all the logs go on the bench, the planks come into my arms one after another, and its end is told (`worked`),
 * with how many and where the logs are that were not sawn. Refused, with the reason, as mill is.
 */
export const saw = {
  args: sawArgs,
  handler: async (ctx: MutationCtx, { count: given, because: reason, ...args }: ObjectType<typeof sawArgs>) => {
    const because = reasonOf(reason);
    const asked = countOf(given);
    const { worldStatus, world, me, carry, mine, town, answered } = await inTrade(ctx, args, 'saw', 'Sawing');
    refuseIfCantFarm(world, me, 'saw', args.contract);
    const begun = (count: number, wood: number) => ({ kind: PLANK, count, told: told({ kind: PLANK, count }), raw: shown({ kind: 'wood', count: wood }, args.contract) });
    const now = mine.crafting;
    if (now?.doing === 'sawing' && madeBy(now) === PLANK) {
      const left = now.raw?.count ?? 0;
      return { ...begun(Math.min(now.count === undefined ? left : now.count - now.done, left), left), already: true, text: 'You are sawing already.' };
    }
    const plan = planMake(PLANK, town.things, town.world.things, mine, () => undefined, feesDue(town.world, mine.human));
    if (!plan.ok) return refuseWork(args.contract, ctx.db, world, me, carry, plan, { refusal: (refused) => sawRefusal(refused, readerIn(carry.states, mine)), at: SAW_BENCH });
    const logs = plan.raw!.count;
    const count = Math.min(asked ?? logs, logs);
    const how = spiritsOf(mine);
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'saw', { playerId: mine.id, at: plan.thing!.id, food: PLANK, ...(count < logs ? { count } : {}), ...because, ...how, answered });
    const fewer = asked !== undefined && count < asked;
    return { ...begun(count, logs), already: false, ...(fewer ? { asked } : {}), text: `You begin to saw ${told({ kind: PLANK, count })}${fewer ? `: you carry logs for only ${count}` : ''}.`, ...speedTold(how, args.contract) };
  },
};

// ---------------------------------------------------------------------------
// At a counter (town-beo.21, aiTown/counters.ts)
// ---------------------------------------------------------------------------

/** The goods a player names, of those their CLI knows. */
function goodsNamed(name: string, contract: string | undefined): string {
  const kind = stackKindOf(name);
  if (!kind || !knowsStack(contract, kind)) throw new ConvexError(`"${name.trim()}" is no goods.`);
  return kind;
}
const isCounter = (t: { kind: string }) => t.kind === COUNTER;

const stockArgs = { ...token, count: v.optional(v.number()), price: v.optional(v.number()) };
/**
 * Put `count` of what I carry up for sale at a counter within reach, at `price` coins each: at one in a building of mine, or, for
 * one kind of goods, at the public building's. Others buy it with me there or away. With neither, all of mine there comes off sale,
 * and waits there for `collect`. It takes no time.
 */
export const stock = {
  args: stockArgs,
  handler: async (ctx: MutationCtx, { count, price: asked, ...args }: ObjectType<typeof stockArgs>) => {
    const { worldStatus, mine, town, refuseNone, answered } = await inTrade(ctx, args, 'sell anything', 'Selling at a counter');
    const market = marketOf(town);
    const refuse = (plan: Parameters<typeof stockRefusal>[0]): never => {
      if (plan.reason === 'noCounter') return refuseNone(stockRefusal(plan), isCounter);
      throw new ConvexError(stockRefusal(plan));
    };
    if (count === undefined && asked === undefined) {
      const plan = planUnstock(market, mine);
      if (!plan.ok) return refuse(plan);
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'unstock', { playerId: mine.id, at: plan.shelf.counter, answered });
      applyUnstock(market, plan);
      return { did: 'unstocked' as const, ...counterNow(market, plan.shelf, mine), waiting: plan.shelf.waiting.map((i) => shown(i, args.contract)), text: unstockedText(plan) };
    }
    if (count === undefined || asked === undefined) throw new ConvexError('Say how many and the price of each: town stock <count> <price>.');
    const plan = planStock(market, mine, count, asked);
    if (!plan.ok) return refuse(plan);
    const { kind } = plan;
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'stock', { playerId: mine.id, at: plan.shelf.counter, kind, count, price: asked, answered: { ...answered, what: kind, count } });
    applyStock(market, mine, town.nameOf(mine.id), plan);
    return { did: 'stocked' as const, kind, count, told: told({ kind, count }), price: asked, ...counterNow(market, plan.shelf, mine), holding: plan.holding ? shown(plan.holding, args.contract) : null, text: stockedText(plan) };
  },
};

const wantArgs = { ...token, count: v.optional(v.number()), what: v.optional(v.string()), price: v.optional(v.number()) };
/**
 * Ask at such a counter for `count` of some goods, at `price` coins each. The coins for all of them are set aside from mine now, so
 * that whoever brings any is paid at once; what they bring waits there for `collect`. With nothing named, all that I ask for there
 * is called off, and the coins that were not spent are mine again. It takes no time.
 */
export const want = {
  args: wantArgs,
  handler: async (ctx: MutationCtx, { count, what, price: asked, ...args }: ObjectType<typeof wantArgs>) => {
    const { worldStatus, mine, town, refuseNone, answered } = await inTrade(ctx, args, 'ask for anything', 'Asking for goods at a counter');
    const market = marketOf(town);
    const refuse = (plan: Parameters<typeof wantRefusal>[0]): never => {
      if (plan.reason === 'noCounter') return refuseNone(wantRefusal(plan), isCounter);
      throw new ConvexError(wantRefusal(plan));
    };
    if (what === undefined && count === undefined && asked === undefined) {
      const plan = planUnwant(market, mine);
      if (!plan.ok) return refuse(plan);
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'unwant', { playerId: mine.id, at: plan.shelf.counter, answered });
      applyUnwant(market, mine, plan);
      return { did: 'calledOff' as const, ...counterNow(market, plan.shelf, mine), back: plan.back, coins: mine.coins ?? 0, text: unwantedText(plan) };
    }
    if (what === undefined || count === undefined || asked === undefined) throw new ConvexError('Say how many, what, and the price of each: town want <count> <what> <price>.');
    const plan = planWant(market, mine, goodsNamed(what, args.contract), count, asked);
    if (!plan.ok) return refuse(plan);
    const { kind, cost } = plan;
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'want', { playerId: mine.id, at: plan.shelf.counter, kind, count, price: asked, answered: { ...answered, what: kind, count } });
    applyWant(market, mine, town.nameOf(mine.id), plan);
    return { did: 'wanted' as const, kind, count, told: told({ kind, count }), price: asked, ...counterNow(market, plan.shelf, mine), setAside: cost, coins: mine.coins ?? 0, text: wantedText(plan) };
  },
};

// The commands that there were before counters do at one what they do elsewhere, for a CLI that is told of counters: `buy` buys goods,
// and still books; `sell` brings what somebody ordered, and else sells to the town; `collect` takes what waits there, and else what
// the town keeps. Each of these does its part, or answers undefined where it is not about a counter.

/** Someone deals at a counter, as the commands they sent before this one leave the town (`meAfter`). */
type Dealing = { worldStatus: Doc<'worldStatus'>; carry: CarryState; mine: WorldPlayer; contract: string | undefined };
const holdingNow = ({ mine, contract }: Dealing) => (mine.carrying ? shown(mine.carrying, contract) : null);
const beltNow = (to: 'belt' | undefined, mine: WorldPlayer) => (to ? { belt: beltTold(mine) } : {});

/** `count`: one, unless they say; `price`: what they know one to cost. `refuseNone`: with no counter within reach. */
export async function buyGoods(ctx: MutationCtx, on: Dealing, { kind, count = 1, price: known }: { kind: string; count?: number; price?: number }, refuseNone: (why: string) => never) {
  const { worldStatus, carry: { town }, mine } = on;
  const plan = planBuyWare(town, mine, kind, count, known);
  if (!plan.ok) {
    const why = buyRefusal(plan);
    if (plan.reason === 'noCounter') return refuseNone(why);
    throw new ConvexError(why);
  }
  const { price: paid, cost, shelf } = plan;
  await keepWorldAlive(ctx, worldStatus);
  await sendInput(ctx, worldStatus, 'buyWare', { playerId: mine.id, at: shelf.counter, kind, count: plan.count, price: paid, answered: answeredOf(mine, kind, plan.count) });
  buyAt(town, mine, plan);
  const goods = { kind, count: plan.count };
  return { did: 'bought' as const, ...goods, told: told(goods), from: shelf.who.name, price: paid, paid: cost, ...counterNow(marketOf(town), shelf, mine), coins: mine.coins ?? 0, holding: holdingNow(on), ...beltNow(plan.onto, mine), text: boughtText(plan, count) };
}

/** undefined: nobody else in reach has ordered what they carry, and something else there buys. */
export async function bringOrdered(ctx: MutationCtx, on: Dealing, count: number | undefined) {
  const { worldStatus, carry: { town }, mine, contract } = on;
  if (!knows(contract, SAWMILL_CONTRACT)) return undefined;
  const plan = planFill(marketOf(town), mine, count);
  if (!plan.ok) {
    if (plan.reason === 'noCounter' || plan.reason === 'empty' || (plan.reason === 'notWanted' && thingsInReach(town.things, mine, isBuyer).length)) return undefined;
    throw new ConvexError(fillRefusal(plan));
  }
  const { kind, price: each, paid, unsold } = plan;
  await keepWorldAlive(ctx, worldStatus);
  await sendInput(ctx, worldStatus, 'fill', { playerId: mine.id, at: plan.shelf.counter, kind, count: plan.count, price: each, answered: answeredOf(mine, kind, plan.count) });
  fillAt(town, mine, plan);
  const goods = { kind, count: plan.count };
  return { kind, sold: plan.count, told: told(goods), to: COUNTER, price: each, paid, ...counterNow(marketOf(town), plan.shelf, mine), coins: mine.coins ?? 0, holding: holdingNow(on), ...(unsold ? { unsold } : {}), text: filledText(plan) };
}

/** Whether something is a counter at which another asks for what they carry. */
export function askedForAt({ town }: CarryState, who: WorldPlayer): (thing: { id: string }) => boolean {
  const { carrying, human } = who;
  const { counters } = marketOf(town);
  return ({ id }) => !!carrying && shelvesOf(counters, id).some((s) => s.who.character !== human && s.orders.some((o) => o.kind === carrying.kind));
}

/** undefined: nothing waits for them at a counter in reach. */
export async function collectWaiting(ctx: MutationCtx, on: Dealing, kind: string | undefined, count: number | undefined) {
  const { worldStatus, carry: { town }, mine, contract } = on;
  if (!knows(contract, SAWMILL_CONTRACT)) return undefined;
  const plan = planFetch(marketOf(town), mine, kind, count);
  if (!plan.ok) {
    if (plan.reason === 'nothing') return undefined;
    throw new ConvexError(fetchRefusal(plan, kind));
  }
  await keepWorldAlive(ctx, worldStatus);
  await sendInput(ctx, worldStatus, 'fetch', { playerId: mine.id, at: plan.shelf.counter, ...(kind ? { kind } : {}), ...(count === undefined ? {} : { count }), answered: answeredOf(mine, plan.kind, plan.taken) });
  applyFetch(marketOf(town), mine, plan);
  const goods = { kind: plan.kind, count: plan.taken };
  return { did: 'collected' as const, ...goods, told: told(goods), left: plan.left, ...counterNow(marketOf(town), plan.shelf, mine), holding: holdingNow(on), ...beltNow(plan.onto, mine), text: collectedText(plan) };
}
