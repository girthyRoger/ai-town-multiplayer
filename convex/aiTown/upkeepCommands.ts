// The command that repairs what stands (epics town-beo and town-b4k), declared as command.ts says. The rules are in upkeep.ts.
// It only begins the work: each piece leaves the arms as it is worked in, in the engine (upkeepWork.ts).
import { readerIn } from './bookOf';
import { v } from 'convex/values';
import type { Actor } from './actor';
import { hammerTime } from './buildCommands';
import { aimedAtOnce, handsOf } from './command';
import { RepairPlan, planRepair, repairOf } from './upkeep';
import { repairRefusal } from './upkeepText';
import { nearestCell } from './vision';
import { beginWork } from './work';
import { InSpirits, inSpirits } from './workSpeed';

/** The game time that the next piece takes someone, as in building it. */
export const repairTime = (kind: string, who: Pick<Actor, 'belt'>, spirits: InSpirits) => hammerTime(repairOf(kind)?.tool, who, spirits);

export const upkeepCommands = {
  // `count`: how many pieces to work in; absent: until it is as new, or nothing is left in the arms.
  repair: aimedAtOnce({
    args: { playerId: v.string(), count: v.optional(v.number()), because: v.optional(v.string()), ...inSpirits },
    plan: (town, { playerId }): RepairPlan | Extract<ReturnType<typeof handsOf>, { ok: false }> => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      if (town.inTalk(playerId)) return { ok: false, reason: 'talking' };
      const { crafting } = hands.who;
      const plan = planRepair(town.things, town.world.things, hands.who);
      return plan.ok && crafting?.doing === 'repairing' && crafting.thingId === plan.thing.id ? { ok: false, reason: 'already' } : plan;
    },
    apply: (town, { playerId, count, because, spirits }, { thing }) => {
      const who = town.playerOf(playerId)!;
      const mood = spirits ? { spirits } : {};
      const work = { doing: 'repairing' as const, thingId: thing.id, what: thing.kind, done: 0, left: repairTime(thing.kind, who, mood), ...(count === undefined ? {} : { count }), ...mood };
      return beginWork(town, playerId, work, { because, towards: nearestCell(thing, who.position).cell });
    },
    refusal: ({ playerId }, plan, town) => repairRefusal(plan, readerIn(town.world.things, town.playerOf(playerId))),
  }),
};
