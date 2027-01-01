// What a player's CLI asks of the visiting merchant's treats (town-3fb.18): `buy` of one, `pour` and `give`. Definitions and helpers alone:
// town.ts registers them. Each runs the plan of the very command it sends (aiTown/merchantCommands.ts).
import { ConvexError, ObjectType, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { merchantCommands, applyBuyTreat, planGive } from '../aiTown/merchantCommands';
import { MERCHANT_NAME } from '../aiTown/merchantPlace';
import { boughtTreatText, gaveText, pouredText } from '../aiTown/merchantWords';
import { playerName } from '../aiTown/names';
import { carriesTo } from '../aiTown/nutrients';
import { told } from '../aiTown/stacks';
import { POT_OF_TEA, WRAPPED_GIFT, isStaple } from '../aiTown/treats';
import { planBuyWare } from '../aiTown/counterCommands';
import { MERCHANT_CONTRACT, knows } from '../contract';
import { CarryState, WorldPlayer, answered as answeredOf, carryState, loadPlayer, loadPlayerInfo, meAfter, playerNamed, refuseIfFainted, sendInput, withHands } from '../playerApi';
import { keepWorldAlive } from '../world';
import { Dealing, beltNow, holdingNow } from './trade';

/** One from the merchant; undefined: they sell me none, and somebody's counter within reach does. */
export async function buyTreat(ctx: MutationCtx, on: Dealing, { kind, count = 1, price: known }: { kind: string; count?: number; price?: number }) {
  const { worldStatus, carry: { town }, mine } = on;
  // `price`: of one.
  const input = { playerId: mine.id, kind, price: known ?? Infinity, ...(isStaple(kind) ? { count } : {}) };
  const plan = withHands(merchantCommands.buyTreat.plan(town, input));
  if (!plan.ok) {
    const atCounter = planBuyWare(town, mine, kind, count, known);
    if (atCounter.ok || atCounter.reason !== 'noCounter') return undefined;
    throw new ConvexError(merchantCommands.buyTreat.refusal(input, plan, town));
  }
  if (count > 1 && !isStaple(kind)) throw new ConvexError(`${MERCHANT_NAME} sells nobody more than one of each on a visit.`);
  const { price } = plan;
  await keepWorldAlive(ctx, worldStatus);
  await sendInput(ctx, worldStatus, 'buyTreat', { ...input, price, answered: answeredOf(mine, kind, plan.count) });
  applyBuyTreat(town, mine, plan);
  const goods = { kind, count: plan.count };
  return { did: 'bought' as const, ...goods, told: told(goods), ...carriesTo(on.contract, kind), from: MERCHANT_NAME, price, paid: price * plan.count, left: plan.left, coins: mine.coins ?? 0, holding: holdingNow(on), ...beltNow(plan.onto, mine), text: boughtTreatText(plan) };
}

const pourArgs = { token: v.string(), contract: v.optional(v.string()) };
const giveArgs = { ...pourArgs, name: v.optional(v.string()) };

async function sharing(ctx: MutationCtx, args: ObjectType<typeof pourArgs>, doing: string) {
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  if (!knows(args.contract, MERCHANT_CONTRACT)) throw new ConvexError('Sharing a treat needs a newer town CLI. Update the town CLI.');
  refuseIfFainted(me, doing, args.contract);
  const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
  const mine = meAfter(carry, me, doing, args.contract);
  const info = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
  return { worldStatus, world, me, mine, town: carry.town, nameOf: (id: string) => playerName(info, id) };
}

/** Pour the tea I carry for those I talk with. */
export const pour = {
  args: pourArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof pourArgs>) => {
    const { worldStatus, me, mine, town, nameOf } = await sharing(ctx, args, 'pour tea');
    const input = { playerId: me.id, answered: answeredOf(mine, POT_OF_TEA, 1) };
    const plan = withHands(merchantCommands.pourTea.plan(town, input));
    if (!plan.ok) throw new ConvexError(merchantCommands.pourTea.refusal(input, plan, town));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'pourTea', input);
    const names = plan.with.map(nameOf);
    return { did: 'poured' as const, what: POT_OF_TEA, with: names, text: pouredText(names) };
  },
};

/** Give the wrapped gift I carry to someone within reach, who opens it at once. */
export const give = {
  args: giveArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof giveArgs>) => {
    const { worldStatus, world, me, mine, town, nameOf } = await sharing(ctx, args, 'give anything');
    if (!args.name?.trim()) throw new ConvexError('Say whom.');
    const to = playerNamed(world, me, nameOf, args.name.trim())!;
    const input = { playerId: me.id, to, answered: answeredOf(mine, WRAPPED_GIFT, 1) };
    const plan = withHands(merchantCommands.giveGift.plan(town, input));
    if (!plan.ok) throw new ConvexError(merchantCommands.giveGift.refusal(input, plan, town));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'giveGift', input);
    return { did: 'gave' as const, what: WRAPPED_GIFT, with: nameOf(to), text: gaveText(nameOf(to)) };
  },
};

/** ['give'], when I carry a gift that this person could be given now. */
export const giveAction = (carry: CarryState | undefined, me: WorldPlayer, to: string): string[] => (carry && planGive(carry.town, me.id, to).ok ? ['give'] : []);
