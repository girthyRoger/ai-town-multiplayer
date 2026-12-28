// What a player's CLI asks of building (epics town-b4k, town-p59, town-beo): `build` asks where something would stand, holds the
// ground for it and works on it, and `takeDown` gives a site up. Definitions alone: town.ts registers them. Each runs the plan
// of the very command it sends (aiTown/buildCommands.ts), on the town as the commands sent before leave it.
import { ConvexError, ObjectType, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { buildCalled, buildRow, doorstep, isConfirmed, isFitted, wantsOf } from '../aiTown/building';
import { buildCommands, spotInReach } from '../aiTown/buildCommands';
import { askedText, begunText, groundRefusal, heldText, noSpotText, takeDownRefusal, takenDownText, workRefusal, workingText } from '../aiTown/buildText';
import { BUILDING_SITE, BUILDS, IN_YOUR_HOME, footprint } from '../aiTown/builds';
import { isFurniture } from '../aiTown/furniture';
import { RECIPES } from '../aiTown/recipeTable';
import { knowsStack, stackKindOf } from '../aiTown/stacks';
import { whereText } from '../aiTown/cells';
import { ownerOf } from '../aiTown/homes';
import { SOMEONE, aThing, capital, listNames } from '../aiTown/names';
import { placedId } from '../aiTown/placed';
import { refundsFor } from '../aiTown/refunds';
import { planWork } from '../aiTown/sites';
import { spiritsOf } from '../aiTown/workSpeed';
import { FURNITURE_CONTRACT, TOOLS_CONTRACT, knows } from '../contract';
import { carryState, knowsThing, loadPlayer, meAfter, pointing, reasonOf, refuseIfFainted, sendInput, speedTold, thingsFrom, withHands } from '../playerApi';
import { keepWorldAlive } from '../world';

const token = { token: v.string(), contract: v.optional(v.string()) };
type Spot = { kind: string; x: number; y: number };

/** Who asks, and the town as the commands sent before this one leave it. */
export async function atWork(ctx: MutationCtx, args: { token: string; contract?: string }, what: string, which = 'Building') {
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  if (!knows(args.contract, TOOLS_CONTRACT)) throw new ConvexError(`${which} needs a newer town CLI. Update the town CLI.`);
  refuseIfFainted(me, what, args.contract);
  const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
  const mine = meAfter(carry, me, what, args.contract);
  const { town } = carry;
  /** Refused as there is no site in reach, it points to the nearest in view. */
  const refuse = (why: string, isNone: boolean): never => {
    if (!isNone) throw new ConvexError(why);
    const seen = town.map ? thingsFrom(world, me, town.map, () => SOMEONE, undefined, carry, undefined, args.contract) : [];
    throw new ConvexError(pointing(args.contract, why, seen.find((t) => t.kind === BUILDING_SITE)));
  };
  return { worldStatus, mine, town, readStores: carry.readStores, refuse, answered: { character: mine.human! } };
}

/** The kind of building that is meant, of those their CLI is told of. */
function kindAsked(name: string, contract: string | undefined): string {
  const kind = buildCalled(name);
  if (kind && knowsThing(contract, kind)) return kind;
  const piece = stackKindOf(name);
  if (piece && isFurniture(piece) && knowsStack(contract, piece)) throw new ConvexError(madeNow(piece, contract));
  if (kind) throw new ConvexError(`Building ${aThing(kind)} needs a newer town CLI. Update the town CLI.`);
  const all = Object.keys(BUILDS).filter((k) => knowsThing(contract, k));
  throw new ConvexError(`"${name.trim()}" is nothing you can build. You can build ${listNames(all.map((k) => aThing(buildRow(k)!.names[0])))}.`);
}

/** That furniture is not built any more, and what to do instead. */
const madeNow = (kind: string, contract: string | undefined) =>
  knows(contract, FURNITURE_CONTRACT)
    ? `Furniture is not built into a house any more. Next to ${aThing(RECIPES[kind].at!)}, town make ${kind} makes ${aThing(kind)}, and ${IN_YOUR_HOME} town place puts it in its place.`
    : `Furniture is not built into a house any more: ${aThing(kind)} is made and placed, which needs a newer town CLI. Update the town CLI.`;

/** The cell that was named, if one was. */
function cellAsked({ x, y }: { x?: number; y?: number }) {
  if (x === undefined && y === undefined) return undefined;
  if (!Number.isInteger(x) || !Number.isInteger(y)) throw new ConvexError('Say where its top left cell is to be, as x and y: two whole numbers.');
  return { x: x!, y: y! };
}

/** Where something is, or would be, for the page of a CLI. */
function lies(spot: Spot) {
  const door = doorstep(spot);
  return { ...spot, what: buildRow(spot.kind)!.names[0], where: whereText(footprint(spot)), ...(door ? { door: whereText(door.door), front: door.front } : {}) };
}

const buildArgs = { ...token, kind: v.optional(v.string()), x: v.optional(v.number()), y: v.optional(v.number()), confirm: v.optional(v.boolean()), because: v.optional(v.string()) };

/**
 * With a kind and a cell, its top left one: what a building there would cover, and with `confirm` the ground is held. A campfire
 * and a workbench need no confirming and no cell: they are begun at once, with the logs in the arms, beside them. Without a kind,
 * or beside a site of that kind: work on the site within reach, until there is nothing left to work in, or they walk, stop,
 * talk or fall asleep. A bed and a chest are made and placed (town-eno.24): only the sites for them that were begun before that are
 * worked on here. Nothing here tells what a building takes.
 */
export const buildDef = {
  args: buildArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof buildArgs>) => {
    const because = reasonOf(args.because);
    const cell = cellAsked(args);
    const at = await atWork(ctx, args, 'build');
    const { worldStatus, mine, town, refuse, answered } = at;
    const kind = args.kind === undefined ? undefined : kindAsked(args.kind, args.contract);
    if (!kind && cell) throw new ConvexError('Say what you want to build there.');
    const isWanted = (site: { kind: string }) => !kind || site.kind === kind;
    const how = spiritsOf(mine, town.world.chapterNow);
    if (!cell) {
      const plan = planWork(town.things, town.world.placed, mine, isWanted);
      // Beside none of that kind yet: it is to be begun.
      if (plan.ok || !kind || plan.reason !== 'none') {
        const thingId = plan.ok ? plan.thing.id : undefined;
        const work = plan.ok ? withHands(buildCommands.work.plan(town, { playerId: mine.id, thingId })) : plan;
        if (!work.ok && work.reason === 'already') return { did: 'working' as const, already: true, text: workRefusal(work) };
        if (!work.ok) return refuse(workRefusal(work as Parameters<typeof workRefusal>[0], mine), work.reason === 'none');
        const site = town.world.placed.get(thingId!)!;
        const owner = ownerOf(town.world.placed, site);
        await keepWorldAlive(ctx, worldStatus);
        await sendInput(ctx, worldStatus, 'work', { playerId: mine.id, thingId, ...because, ...how, answered });
        return { did: 'working' as const, already: false, id: site.id, ...lies(site), text: workingText({ kind: site.kind, owner }, owner?.character === mine.human), ...speedTold(how, args.contract) };
      }
      if (isFitted(kind)) throw new ConvexError(madeNow(kind, args.contract));
      if (isConfirmed(kind)) throw new ConvexError(`Say where its top left cell is to be: town build ${buildRow(kind)!.names[0]} <x> <y>. That tells you what it would cover, and marks nothing yet.`);
    }
    if (isFitted(kind!)) throw new ConvexError(madeNow(kind!, args.contract));
    const corner = cell ?? spotInReach(town, mine, kind!);
    if (!corner) throw new ConvexError(mine.inside ? groundRefusal({ reason: 'inside' }, { kind: kind!, x: 0, y: 0 }) : noSpotText(kind!));
    const spot = { kind: kind!, ...corner };
    const ground = withHands(buildCommands.placeSite.plan(town, { playerId: mine.id, ...spot }));
    if (!ground.ok) throw new ConvexError(groundRefusal(ground, spot));
    if (isConfirmed(spot.kind) && !args.confirm) return { did: 'asked' as const, ...lies(spot), text: askedText(spot) };

    const { carrying } = mine;
    const id = placedId(spot.kind, spot.x, spot.y);
    // With bare hands it is begun in one go, if they carry any of what it is built of.
    if (!buildRow(spot.kind)!.tool && carrying && wantsOf({ kind: spot.kind, site: { brought: [], done: 0 } }, carrying.kind)) {
      const plan = withHands(buildCommands.work.plan(town, { playerId: mine.id, site: spot }));
      if (!plan.ok) throw new ConvexError(workRefusal(plan as Parameters<typeof workRefusal>[0], mine));
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'work', { playerId: mine.id, site: spot, ...because, ...how, answered });
      return { did: 'working' as const, already: false, id, ...lies(spot), text: 'put' in plan ? begunText(spot, plan.put) : workingText({ kind: spot.kind }, true), ...speedTold(how, args.contract) };
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'placeSite', { playerId: mine.id, ...spot, answered });
    return { did: 'held' as const, id, ...lies(spot), text: heldText(spot, mine) };
  },
};

/**
 * The site within reach that is theirs, or nobody's, is no more, and all that was brought to it lies there; or what stands is, and
 * half of what it was built of lies there. What is theirs they have to empty first; what is left in an abandoned one is lost with it.
 */
export const takeDownDef = {
  args: token,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof token>) => {
    const { worldStatus, mine, town, refuse, answered, readStores } = await atWork(ctx, args, 'take anything down');
    await readStores(buildCommands.takeDown.stores!(town, { playerId: mine.id }));
    const plan = withHands(buildCommands.takeDown.plan(town, { playerId: mine.id }));
    if (!plan.ok) return refuse(takeDownRefusal(plan), plan.reason === 'none');
    const site = town.world.placed.get(plan.thing.id)!;
    const refunded = refundsFor(town, site.id).reduce((sum, { coins }) => sum + coins, 0);
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'takeDown', { playerId: mine.id, at: plan.thing.id, answered });
    return { did: 'taken down' as const, id: site.id, kind: site.kind, what: buildRow(site.kind)!.names[0], ...(refunded ? { refunded } : {}), text: takenDownText(site, refunded) };
  },
};
