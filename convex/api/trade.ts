// What a player's CLI asks of what characters let and sell to each other (epic town-r1r, town-beo.21). Definitions alone: town.ts
// registers them. Each runs the plan of the very command it sends, on the town as the commands sent before leave it.
import { ConvexError, ObjectType, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { SOMEONE } from '../aiTown/names';
import { applyPrice, isRented, lettingTo, planPrice, priceRefusal, pricedText } from '../aiTown/rents';
import type { ThingInView } from '../aiTown/things';
import { SAWMILL_CONTRACT, knows } from '../contract';
import { carryState, loadPlayer, meAfter, pointing, refuseIfFainted, sendInput, thingsFrom } from '../playerApi';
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
  return { worldStatus, mine, town, refuseNone, answered: { character: mine.human! } };
}

const priceArgs = { ...token, coins: v.optional(v.number()) };
/**
 * What I ask others for a day's use of the nearest thing of mine within reach (town-r1r.4), any price I like; without `coins`,
 * nobody else may use it, as it is until I set one. It takes no time. Whoever has paid for today may use it until morning.
 */
export const priceDef = {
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
