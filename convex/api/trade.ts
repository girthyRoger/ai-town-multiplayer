// What a player's CLI asks of what characters let and sell to each other (epic town-r1r, town-beo.21). Definitions alone: town.ts
// registers them. Each runs the plan of the very command it sends, on the town as the commands sent before leave it.
import { ConvexError, ObjectType, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { SAW_BENCH } from '../aiTown/fittings';
import { SOMEONE } from '../aiTown/names';
import { madeBy, planMake } from '../aiTown/recipes';
import { sawRefusal } from '../aiTown/refusals';
import { applyPrice, feesDue, isRented, lettingTo, planPrice, priceRefusal, pricedText } from '../aiTown/rents';
import { shown, told } from '../aiTown/stacks';
import type { ThingInView } from '../aiTown/things';
import { SAWMILL_CONTRACT, knows } from '../contract';
import { spiritsOf } from '../aiTown/workSpeed';
import { carryState, countOf, loadPlayer, meAfter, pointing, reasonOf, refuseIfCantFarm, refuseIfFainted, refuseWork, sendInput, speedTold, thingsFrom } from '../playerApi';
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
  const refuseNone = (why: string, wanted: (thing: ThingInView) => boolean): never => {
    const seen = town.map ? thingsFrom(world, me, town.map, () => SOMEONE, undefined, carry, undefined, args.contract) : [];
    throw new ConvexError(pointing(args.contract, why, seen.find(wanted)));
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
    if (!plan.ok) return refuseWork(args.contract, ctx.db, world, me, carry, plan, { refusal: sawRefusal, at: SAW_BENCH });
    const logs = plan.raw!.count;
    const count = Math.min(asked ?? logs, logs);
    const how = spiritsOf(mine);
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'saw', { playerId: mine.id, food: PLANK, ...(count < logs ? { count } : {}), ...because, ...how, answered });
    const fewer = asked !== undefined && count < asked;
    return { ...begun(count, logs), already: false, ...(fewer ? { asked } : {}), text: `You begin to saw ${told({ kind: PLANK, count })}${fewer ? `: you carry logs for only ${count}` : ''}.`, ...speedTold(how, args.contract) };
  },
};
