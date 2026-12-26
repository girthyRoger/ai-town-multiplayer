// The commands that begin work on the soil, declared as command.ts says (town-8lk.9). The rules are in farming.ts, and
// what each cell becomes in soil.ts. The player API refuses first, with the reason; the engine's refusal covers what
// changed in between.
import { v } from 'convex/values';
import { Town, answeredAtOnce, handsOf } from './command';
import { workOf } from './crafting';
import { FarmWork, TillProblem, beginHarvesting, beginPlanting, beginTilling, planReap, planSow, tileAt, tillProblem } from './farming';
import { harvestRefusal, plantRefusal, tillRefusal } from './refusals';
import { CROPS } from './soil';
import type { Carrying } from './stacks';
import { beginWorkOf } from './work';
import { inSpirits } from './workSpeed';

const begun = { because: v.optional(v.string()), ...inSpirits };

/** Their hands, for work on the soil: not while they are at the same already, or talking. */
function farmer(town: Town, playerId: string, doing: FarmWork) {
  const hands = handsOf(town, playerId);
  if (!hands.ok) return hands;
  if (workOf(hands.who) === doing) return { ok: false as const, reason: 'already' as const };
  if (town.inTalk(playerId)) return { ok: false as const, reason: 'talking' as const };
  return hands;
}

export type TillPlan =
  | { ok: true }
  | (TillProblem & { ok: false })
  // Why not, besides what is wrong with the ground: something in the arms; no map; the cell is not next to them.
  | { ok: false; reason: 'armsFull'; holding: Carrying }
  | { ok: false; reason: 'nowhere' | 'reach' };

export function planTill(town: Town, playerId: string, x: number, y: number): TillPlan {
  const who = town.playerOf(playerId)!;
  const here = tileAt(who.position);
  if (Math.abs(x - here.x) > 1 || Math.abs(y - here.y) > 1) return { ok: false, reason: 'reach' };
  if (who.carrying) return { ok: false, reason: 'armsFull', holding: who.carrying };
  if (!town.map) return { ok: false, reason: 'nowhere' };
  const others = [...town.players()].filter((p) => p.id !== playerId);
  const problem = tillProblem(town.map, town.world.soil, town.world.stacks, others, x, y);
  return problem ? { ok: false, ...problem } : { ok: true };
}

/** The error the engine keeps, in the words it has always had. */
const failed = (what: string, reason: string) => {
  if (reason === 'asleep' || reason === 'fainted') return `Can't work while ${reason}`;
  if (reason === 'talking') return "Can't work while in a conversation";
  return reason === 'noPlayer' ? undefined : `Can't ${what}: ${reason}`;
};

export const farmingCommands = {
  // Till a cell of grass, their own or one next to it (town-ryd.2).
  till: answeredAtOnce({
    args: { playerId: v.string(), x: v.number(), y: v.number(), ...begun },
    plan: (town, { playerId, x, y }) => {
      const hands = farmer(town, playerId, 'tilling');
      return hands.ok ? planTill(town, playerId, x, y) : hands;
    },
    apply: (town, { playerId, x, y, because, spirits }) => beginWorkOf(town, playerId, { tilling: beginTilling(x, y, { spirits }) }, { because, towards: { x, y } }),
    error: (_, { reason }) => failed('till', reason),
    refusal: (_, plan, town) => tillRefusal(plan, town.nameOf),
  }),
  // Sow their bare soil within reach, and reap what is ripe there, cell after cell (town-ryd.3).
  plant: answeredAtOnce({
    args: { playerId: v.string(), crop: v.string(), ...begun },
    plan: (town, { playerId, crop }) => {
      const hands = farmer(town, playerId, 'planting');
      if (!hands.ok) return hands;
      if (!Object.hasOwn(CROPS, crop)) return { ok: false, reason: 'noCrop' } as const;
      return planSow(town.world.soil, hands.who);
    },
    apply: (town, { playerId, crop, because, spirits }, { plot }) => beginWorkOf(town, playerId, { farming: beginPlanting(crop, { spirits }) }, { because, towards: plot }),
    error: ({ crop }, { reason }) => failed(`plant ${crop}`, reason),
    refusal: ({ crop }, plan) => plantRefusal(plan, crop),
  }),
  harvest: answeredAtOnce({
    args: { playerId: v.string(), ...begun },
    plan: (town, { playerId }) => {
      const hands = farmer(town, playerId, 'harvesting');
      return hands.ok ? planReap(town.world.soil, hands.who) : hands;
    },
    apply: (town, { playerId, because, spirits }, { plot, holding }) =>
      beginWorkOf(town, playerId, { farming: beginHarvesting(holding.kind, { spirits }) }, { because, towards: plot }),
    error: (_, { reason }) => failed('harvest', reason),
    refusal: (_, plan) => harvestRefusal(plan),
  }),
};
