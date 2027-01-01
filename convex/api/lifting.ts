// What a player's CLI asks of someone who has collapsed: to carry them, `lift` and `layDown` (aiTown/lifting.ts), and to `feed` them (aiTown/feeding.ts). Definitions and helpers alone:
// town.ts registers them. Each runs the plan of the very command it sends.
import { ConvexError, ObjectType, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { conditionsTold, bodyOf } from '../aiTown/body';
import { fedText, feedingCommands } from '../aiTown/feeding';
import { FOODS } from '../aiTown/foods';
import { bedOf } from '../aiTown/rest';
import { stackKindOf } from '../aiTown/stacks';
import { ANY_BED, inBed, laidDownText, liftedText, liftingCommands } from '../aiTown/lifting';
import { playerName } from '../aiTown/names';
import { BODY_CONTRACT, CARE_CONTRACT, knows } from '../contract';
import { CarryState, WorldPlayer, carryState, loadPlayer, loadPlayerInfo, playerNamed, refuseIfFainted, sendInput, withHands } from '../playerApi';
import { keepWorldAlive } from '../world';

const ARGS = { token: v.string(), contract: v.optional(v.string()) };
/** `bed`: in a bed beside me, not on the ground. */
const layDownArgs = { ...ARGS, bed: v.optional(v.boolean()) };
const liftArgs = { ...ARGS, name: v.optional(v.string()) };
const feedArgs = { ...liftArgs, food: v.optional(v.string()) };

async function lifting(ctx: MutationCtx, args: ObjectType<typeof ARGS>, doing: string, atThings = false) {
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  if (!knows(args.contract, BODY_CONTRACT)) throw new ConvexError('Carrying someone needs a newer town CLI. Update the town CLI.');
  refuseIfFainted(me, doing, args.contract);
  const { town } = await carryState(ctx.db, worldStatus.engineId, world, atThings);
  const info = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
  return { worldStatus, world, me, town, nameOf: (id: string) => playerName(info, id) };
}

/** Pick up someone who has collapsed: the one named, or the only one within reach. */
export const lift = {
  args: liftArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof liftArgs>) => {
    const { worldStatus, world, me, town, nameOf } = await lifting(ctx, args, 'carry anyone');
    const planFor = (other: string) => liftingCommands.lift.plan(town, { playerId: me.id, other });
    const able = args.name?.trim() ? [] : world.players.filter((p) => p.collapsed && planFor(p.id).ok).map((p) => p.id);
    if (able.length > 1) throw new ConvexError(`Say whom: ${able.map(nameOf).join(' or ')}.`);
    const other = able[0] ?? playerNamed(world, me, nameOf, args.name);
    if (!other) throw new ConvexError('Say whom you want to carry. It has to be someone who has collapsed, next to you.');
    const input = { playerId: me.id, other, answered: { character: me.human! } };
    const plan = withHands(planFor(other));
    if (!plan.ok) throw new ConvexError(liftingCommands.lift.refusal(input, plan, town).replaceAll(town.nameOf(other), nameOf(other)));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'lift', input);
    return { did: 'lifted' as const, with: nameOf(other), text: liftedText(nameOf(other)) };
  },
};

/** Put down whom I carry, where I am, or in the bed beside me. */
export const layDown = {
  args: layDownArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof layDownArgs>) => {
    const { worldStatus, me, town, nameOf } = await lifting(ctx, args, 'put anyone down', args.bed);
    const asked = { playerId: me.id, ...(args.bed ? { bed: ANY_BED } : {}) };
    const plan = withHands(liftingCommands.layDown.plan(town, asked));
    const input = { ...asked, ...(plan.ok && plan.bed ? { bed: plan.bed.id } : {}), answered: { character: me.human! } };
    if (!plan.ok) throw new ConvexError(liftingCommands.layDown.refusal(input, plan, town));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'layDown', input);
    return { did: 'laidDown' as const, with: nameOf(plan.other), ...(plan.bed ? { bed: plan.bed.kind } : {}), text: laidDownText(nameOf(plan.other), plan.bed?.kind) };
  },
};

/** Feed someone who has collapsed: the one named, or the only one within reach; of the food named, or of what I hold, else of what they carry. */
export const feed = {
  args: feedArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof feedArgs>) => {
    const { worldStatus, world, me, town, nameOf } = await lifting(ctx, args, 'feed anyone');
    const food = args.food?.trim() ? stackKindOf(args.food) : undefined;
    if (food === null || (food && !Object.hasOwn(FOODS, food))) throw new ConvexError(`"${args.food!.trim()}" can't be eaten.`);
    const planFor = (other: string) => feedingCommands.feed.plan(town, { playerId: me.id, other, ...(food ? { food } : {}) });
    const able = args.name?.trim() ? [] : world.players.filter((p) => p.collapsed && planFor(p.id).ok).map((p) => p.id);
    if (able.length > 1) throw new ConvexError(`Say whom: ${able.map(nameOf).join(' or ')}.`);
    const other = able[0] ?? playerNamed(world, me, nameOf, args.name);
    if (!other) throw new ConvexError('Say whom you want to feed. It has to be someone who has collapsed, next to you, and one of you has to hold food.');
    const plan = withHands(planFor(other));
    const input = { playerId: me.id, other, ...(food ? { food } : {}), ...(plan.ok ? { food: plan.food, own: !!plan.own } : {}), answered: { character: me.human! } };
    if (!plan.ok) throw new ConvexError(feedingCommands.feed.refusal(input, plan, town).replaceAll(town.nameOf(other), nameOf(other)));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'feed', input);
    return { did: 'fed' as const, with: nameOf(other), food: plan.food, ...(plan.own ? { own: true } : {}), text: fedText(nameOf(other), plan.food, plan.own) };
  },
};

/** ['carry', 'feed'], when this person has collapsed and I could pick them up, or feed them, now. */
export const liftAction = (carry: CarryState | undefined, me: WorldPlayer, to: string, contract: string | undefined): string[] => {
  const on = { playerId: me.id, other: to };
  return [
    ...(carry && knows(contract, BODY_CONTRACT) && liftingCommands.lift.plan(carry.town, on).ok ? ['carry'] : []),
    ...(carry && knows(contract, CARE_CONTRACT) && feedingCommands.feed.plan(carry.town, on).ok ? ['feed'] : []),
  ];
};

/** Who carries this person in view, and the bed that they lie in once they have collapsed, by what is still to be applied too. */
export function carriedNow(carry: CarryState | undefined, me: WorldPlayer, playerId: string, nameOf: (id: string) => string, contract: string | undefined) {
  const them = knows(contract, BODY_CONTRACT) ? carry?.carrierOf(playerId) : undefined;
  const by = them?.liftedBy;
  return { ...(by === undefined ? {} : { carriedBy: by === me.id ? 'you' : nameOf(by) }), ...(them?.collapsed?.bed ? { liesIn: inBed(them.collapsed.bed.on) } : {}) };
}

/** That I have collapsed, and in what bed I lie, whom I carry, and who carries me: to a CLI that knows of it. */
export function myBody(me: WorldPlayer, nameOf: (id: string) => string, contract: string | undefined) {
  if (!knows(contract, BODY_CONTRACT)) return {};
  return {
    ...(me.collapsed ? { collapsed: true } : {}),
    ...(me.collapsed?.bed ? { liesIn: inBed(me.collapsed.bed.on) } : {}),
    ...(me.lifting === undefined ? {} : { carries: nameOf(me.lifting) }),
    ...(me.liftedBy === undefined ? {} : { carriedBy: nameOf(me.liftedBy) }),
  };
}

/** What they suffer from, the worst first; undefined: a CLI that doesn't know of it, or one with no body. */
export function conditionsOf(who: Parameters<typeof bodyOf>[0] & Parameters<typeof bedOf>[0], contract: string | undefined) {
  const body = knows(contract, BODY_CONTRACT) ? bodyOf(who) : undefined;
  return body && conditionsTold(body, bedOf(who) !== undefined);
}
