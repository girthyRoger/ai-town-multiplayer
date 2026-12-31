// What a player's CLI asks of carrying someone who has collapsed (aiTown/lifting.ts): `lift` and `layDown`. Definitions and helpers alone:
// town.ts registers them. Each runs the plan of the very command it sends.
import { ConvexError, ObjectType, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { conditionsTold, bodyOf } from '../aiTown/body';
import { laidDownText, liftedText, liftingCommands } from '../aiTown/lifting';
import { playerName } from '../aiTown/names';
import { BODY_CONTRACT, knows } from '../contract';
import { CarryState, WorldPlayer, carryState, loadPlayer, loadPlayerInfo, playerNamed, refuseIfFainted, sendInput, withHands } from '../playerApi';
import { keepWorldAlive } from '../world';

const layDownArgs = { token: v.string(), contract: v.optional(v.string()) };
const liftArgs = { ...layDownArgs, name: v.optional(v.string()) };

async function lifting(ctx: MutationCtx, args: ObjectType<typeof layDownArgs>, doing: string) {
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  if (!knows(args.contract, BODY_CONTRACT)) throw new ConvexError('Carrying someone needs a newer town CLI. Update the town CLI.');
  refuseIfFainted(me, doing, args.contract);
  const { town } = await carryState(ctx.db, worldStatus.engineId, world);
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

/** Put down whom I carry, where I am. */
export const layDown = {
  args: layDownArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof layDownArgs>) => {
    const { worldStatus, me, town, nameOf } = await lifting(ctx, args, 'put anyone down');
    const input = { playerId: me.id, answered: { character: me.human! } };
    const plan = withHands(liftingCommands.layDown.plan(town, input));
    if (!plan.ok) throw new ConvexError(liftingCommands.layDown.refusal(input, plan, town));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'layDown', input);
    return { did: 'laidDown' as const, with: nameOf(plan.other), text: laidDownText(nameOf(plan.other)) };
  },
};

/** ['carry'], when this person has collapsed and I could pick them up now. */
export const liftAction = (carry: CarryState | undefined, me: WorldPlayer, to: string, contract: string | undefined): string[] =>
  carry && knows(contract, BODY_CONTRACT) && liftingCommands.lift.plan(carry.town, { playerId: me.id, other: to }).ok ? ['carry'] : [];

/** Who carries this person in view, by what is still to be applied too. */
export function carriedNow(carry: CarryState | undefined, me: WorldPlayer, playerId: string, nameOf: (id: string) => string, contract: string | undefined) {
  const by = knows(contract, BODY_CONTRACT) ? carry?.carrierOf(playerId)?.liftedBy : undefined;
  return by === undefined ? {} : { carriedBy: by === me.id ? 'you' : nameOf(by) };
}

/** What my body suffers from, that I have collapsed, whom I carry, and who carries me: to a CLI that knows of it. */
export function myBody(me: WorldPlayer, nameOf: (id: string) => string, contract: string | undefined) {
  if (!knows(contract, BODY_CONTRACT)) return {};
  return {
    ...(me.collapsed ? { collapsed: true } : {}),
    ...(me.lifting === undefined ? {} : { carries: nameOf(me.lifting) }),
    ...(me.liftedBy === undefined ? {} : { carriedBy: nameOf(me.liftedBy) }),
  };
}

/** What they suffer from, the worst first; undefined: a CLI that doesn't know of it, or one with no body. */
export function conditionsOf(who: Parameters<typeof bodyOf>[0], contract: string | undefined) {
  const body = knows(contract, BODY_CONTRACT) ? bodyOf(who) : undefined;
  return body && conditionsTold(body);
}
