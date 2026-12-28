// What a player's CLI asks of repairs (epics town-beo and town-b4k): `repair`. Definitions alone: town.ts registers them. It runs
// the plan of the very command it sends (aiTown/upkeepCommands.ts), on the town as the commands sent before leave it.
import { readerIn } from '../aiTown/bookOf';
import { ConvexError, ObjectType, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { placedName } from '../aiTown/property';
import { BOARDED_HOUSE, boardedText } from '../aiTown/publicHouse';
import { upkeepCommands } from '../aiTown/upkeepCommands';
import { repairRefusal, repairingText } from '../aiTown/upkeepText';
import { spiritsOf } from '../aiTown/workSpeed';
import { behindBoards, countOf, reasonOf, sendInput, speedTold, withHands } from '../playerApi';
import { keepWorldAlive } from '../world';
import { atWork } from './building';

const repairArgs = { token: v.string(), contract: v.optional(v.string()), count: v.optional(v.number()), because: v.optional(v.string()) };

/**
 * Repair the public house while it is boarded up (publicHouse.ts), or else the most worn thing within reach, anybody's, with what is in the arms: piece after piece, until it is as good as new,
 * nothing is left to repair it with, or `count` are worked in; or they walk, stop, talk or fall asleep. Its end is told (`worked`).
 */
export const repairDef = {
  args: repairArgs,
  handler: async (ctx: MutationCtx, args: ObjectType<typeof repairArgs>) => {
    const because = reasonOf(args.because);
    const count = countOf(args.count);
    const { worldStatus, mine, town, answered } = await atWork(ctx, args, 'repair anything', 'Repairing');
    const plan = withHands(upkeepCommands.repair.plan(town, { playerId: mine.id }));
    if (!plan.ok && plan.reason === 'already') return { did: 'repairing' as const, already: true, text: repairRefusal(plan) };
    const states = town.world.things;
    if (!plan.ok) throw new ConvexError(`${repairRefusal(plan, readerIn(states, mine))}${plan.reason === 'none' ? behindBoards(args.contract, states, town.map, () => true) : 'kind' in plan && plan.kind === BOARDED_HOUSE ? ` ${boardedText(states, args.contract)}` : ''}`);
    const { id, kind } = plan.thing;
    const row = town.world.placed.get(id);
    // What is fitted into a building, and the stove, is there but once.
    const whose = row && row.area === undefined ? placedName(row, mine, town.map?.places ?? []) : `the ${kind}`;
    const how = spiritsOf(mine);
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'repair', { playerId: mine.id, at: id, ...(count === undefined ? {} : { count }), ...because, ...how, answered });
    return { did: 'repairing' as const, already: false, id, kind, ...(count === undefined ? {} : { count }), text: repairingText(whose), ...speedTold(how, args.contract) };
  },
};
