// The player API's commands for furniture (town-eno.24): `place`, and `grab` of what is placed. The rules are in
// aiTown/furnishing.ts. Definitions alone: town.ts registers them. Furniture is made with `make` (api/metal.ts).
import { ConvexError, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { whereText } from '../aiTown/cells';
import { footprint } from '../aiTown/builds';
import { keptForText, placeRefusal, placedText, planPlace, planTakeUp, takenUpText, takeUpRefusal } from '../aiTown/furnishing';
import { aroundPieces } from '../aiTown/furnishingCommands';
import { isFurniture } from '../aiTown/furniture';
import { aThing } from '../aiTown/names';
import { placedId } from '../aiTown/placed';
import { grabRefusal } from '../aiTown/refusals';
import { stackKindOf, shown, told, toldTo } from '../aiTown/stacks';
import type { ThingDef } from '../aiTown/things';
import { wearCarried } from '../aiTown/upkeep';
import { wearWord } from '../aiTown/wear';
import { FURNITURE_CONTRACT, knows } from '../contract';
import { CarryState, WorldPlayer, answered, carryState, dropHint, loadPlayer, meAfter, refuseIfFainted, sendInput } from '../playerApi';
import { keepWorldAlive } from '../world';

const placeArgs = { token: v.string(), contract: v.optional(v.string()), what: v.optional(v.string()) };
/**
 * Set the piece of furniture I carry in its place in my building, or in one whose owner lets me: the next free one that the room has for it, which nobody
 * chooses. It takes no time. `what`: the piece I mean, should I carry another. Refused, with the reason, as it is not my building and its owner does not let me,
 * or there is no place left for one.
 */
export const place = {
  args: placeArgs,
  handler: async (ctx: MutationCtx, args: { token: string; contract?: string; what?: string }) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, FURNITURE_CONTRACT)) throw new ConvexError('Placing furniture needs a newer town CLI. Update the town CLI.');
    refuseIfFainted(me, 'place anything', args.contract);
    const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
    const mine = meAfter(carry, me, 'place anything', args.contract);
    if (args.what !== undefined) {
      const piece = stackKindOf(args.what);
      if (!piece || !isFurniture(piece)) throw new ConvexError(`"${args.what.trim()}" is no furniture.`);
      if (mine.carrying?.kind !== piece) throw new ConvexError(mine.carrying ? `You're carrying ${told(mine.carrying)}, not ${aThing(piece)}.` : `You're not carrying ${aThing(piece)}.`);
    }
    const plan = planPlace(carry.town.world, mine);
    if (!plan.ok) throw new ConvexError(placeRefusal(plan));
    const { kind, x, y } = plan;
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'place', { playerId: me.id, piece: kind, answered: answered(mine, kind, 1) });
    const where = whereText(footprint(plan));
    return { did: 'placed' as const, id: placedId(kind, x, y), kind, where, holding: null, text: placedText(kind, where) };
  },
};

/** `grab` of a piece that is placed: with none of it on the ground, that is what is meant. `onlyOut`: just one that does not go into the arms. undefined: there is none in reach. */
export async function grabPlaced(ctx: MutationCtx, contract: string | undefined, { worldStatus, carry, mine, things }: { worldStatus: Parameters<typeof sendInput>[1]; carry: CarryState; mine: WorldPlayer; things: ThingDef[] }, kind: string, onlyOut = false) {
  const { world, players } = carry.town;
  await carry.readStores(things.filter((t) => t.kind === kind).map((t) => t.id));
  const plan = planTakeUp(aroundPieces({ things, world, players }), mine, kind);
  if (onlyOut && !(plan.ok && plan.keptFor)) return undefined;
  if (!plan.ok) {
    if (plan.reason === 'none') return undefined;
    const why = takeUpRefusal(plan, (noRoom) => grabRefusal(noRoom, kind));
    throw new ConvexError(plan.reason === 'otherKind' || plan.reason === 'full' ? `${why} ${dropHint(plan.holding)}` : why);
  }
  await keepWorldAlive(ctx, worldStatus);
  await sendInput(ctx, worldStatus, 'takeUp', { playerId: mine.id, piece: kind, at: plan.id, answered: answered(mine, kind, 1) });
  const piece = { kind, count: 1, ...wearCarried(world.things, plan.id) };
  if (plan.keptFor) {
    const { carrying } = mine;
    return { kind, taken: 1, ...toldTo(contract, piece), left: 0, from: 'its place', keptFor: plan.keptFor.name, holding: carrying ? shown(carrying, contract) : null, text: keptForText(kind, plan.keptFor.name) };
  }
  return { kind, taken: 1, ...toldTo(contract, piece), left: 0, from: 'its place', holding: shown(piece, contract), text: takenUpText(kind, wearWord(piece.wear)) };
}
