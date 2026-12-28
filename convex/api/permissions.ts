// What a player's CLI asks of what it lets others do with what is theirs (town-g8u.20): `allow` and `disallow`. Definitions alone:
// town.ts registers them. Each runs the plan of the very command it sends (aiTown/permissions.ts).
import { ConvexError, ObjectType, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { ALLOWED, AllowedWhat, allowedText, disallowedText, allowedWhatOf, forJobText, jobAllowing, notAllowedText, permissionCommands } from '../aiTown/permissions';
import { playerName } from '../aiTown/names';
import { JOBS_CONTRACT, knows } from '../contract';
import { carryState, loadPlayer, loadPlayerInfo, meAfter, playerNamed, refuseIfFainted, sendInput, withHands } from '../playerApi';
import { keepWorldAlive } from '../world';

const permitArgs = { token: v.string(), contract: v.optional(v.string()), name: v.optional(v.string()), what: v.optional(v.string()) };

/** Who asks, and what they would allow or no longer. */
async function permitting(ctx: MutationCtx, args: ObjectType<typeof permitArgs>, doing: string) {
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  if (!knows(args.contract, JOBS_CONTRACT)) throw new ConvexError('Allowing others what is yours needs a newer town CLI. Update the town CLI.');
  refuseIfFainted(me, doing, args.contract);
  const permits: AllowedWhat | undefined = allowedWhatOf(args.what ?? '');
  if (!permits) throw new ConvexError(`${args.what?.trim() ? `"${args.what.trim()}" can't be allowed.` : 'Say what to allow.'} What can be: ${Object.keys(ALLOWED).join(', ')}.`);
  if (!args.name?.trim()) throw new ConvexError('Say whom.');
  const carry = await carryState(ctx.db, worldStatus.engineId, world);
  const mine = meAfter(carry, me, doing, args.contract);
  return { worldStatus, world, me, mine, town: carry.town, permits, name: args.name.trim() };
}

/** Let someone I see work my fields as I do, those I till later too, or place furniture in my buildings, until I take it back. It takes no time, and they are told. */
export const allowDef = {
  args: permitArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof permitArgs>) => {
    const { worldStatus, world, me, mine, town, permits, name } = await permitting(ctx, args, 'allow anything');
    const info = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
    const nameOf = (id: string) => playerName(info, id);
    const to = playerNamed(world, me, nameOf, name)!;
    const them = nameOf(to);
    const character = town.playerOf(to)?.human;
    if (!character) throw new ConvexError(`${them} can't be allowed anything.`);
    const input = { playerId: me.id, who: { character, name: them }, permits, answered: { character: mine.human! } };
    const plan = withHands(permissionCommands.allow.plan(town, input));
    if (!plan.ok) throw new ConvexError(permissionCommands.allow.refusal(input, plan, town));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'allow', input);
    return { did: 'allowed' as const, with: them, what: permits, text: `${allowedText(them, permits)} It stays so until you take it back.` };
  },
};

/** Take that back, wherever they are. A cell they are at is finished. */
export const disallowDef = {
  args: permitArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof permitArgs>) => {
    const { worldStatus, me, mine, town, permits, name } = await permitting(ctx, args, 'take anything back');
    const given = town.world.allowed.find((p) => p.owner.character === mine.human && p.what === permits && p.who.name.toLowerCase() === name.toLowerCase());
    const hired = jobAllowing(town.world, mine.human!, name, permits);
    const goesOn = hired ? forJobText(hired, permits) : undefined;
    if (!given) throw new ConvexError(goesOn ?? notAllowedText(name, permits));
    const { who } = given;
    const input = { playerId: me.id, who, permits, answered: { character: mine.human! } };
    const plan = withHands(permissionCommands.disallow.plan(town, input));
    if (!plan.ok) throw new ConvexError(permissionCommands.disallow.refusal(input, plan, town));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'disallow', input);
    return { did: 'disallowed' as const, with: who.name, what: permits, ...(hired ? { job: hired.job } : {}), text: goesOn ? `You took back what you had allowed. ${goesOn}` : disallowedText(who.name, permits) };
  },
};
