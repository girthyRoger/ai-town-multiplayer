// The commands that begin work on the soil, declared as command.ts says (town-8lk.9). The rules are in farming.ts, and
// what each cell becomes in soil.ts. The player API refuses first, with the reason; the engine's refusal covers what
// changed in between.
import { v } from 'convex/values';
import { toolSpeed } from './belt';
import { Town, answeredAtOnce, handsOf } from './command';
import { workOf } from './crafting';
import { FarmWork, Ground, Run, TillProblem, beginTilling, cellsToTill, nextToTill, tillProblem } from './farming';
import { besideOf, cellOf, reaches } from './fields';
import { beginField, planReap, planSow, planWater } from './fieldWork';
import { harvestRefusal, plantRefusal, tillRefusal, waterRefusal } from './refusals';
import { CROPS, Owner } from './soil';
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
  // The first cell; and how they go on from it, if they set out to till several (town-8lk.10).
  | { ok: true; x: number; y: number; run?: Run }
  | (TillProblem & { ok: false })
  // Why not, besides what is wrong with the one cell they chose: something in the arms; no map; the cell is not next to
  // them; or, where they chose none, no cell here can be tilled (`owner`: for being too near this one's field).
  | { ok: false; reason: 'armsFull'; holding: Carrying }
  | { ok: false; reason: 'nowhere' | 'reach' }
  | { ok: false; reason: 'noGrass'; owner?: Owner };

const groundFor = ({ world: { soil, stacks }, players }: Town, map: Ground['map'], playerId: string): Ground => ({ map, soil, stacks, others: [...players()].filter((p) => p.id !== playerId) });

/** How many cells a run will come to in all, as things are now: as many as they set out to till, or fewer (town-8lk.10). */
export const cellsOfRun = (town: Town, playerId: string, run: Run) =>
  run.done + (town.map ? cellsToTill(groundFor(town, town.map, playerId), town.playerOf(playerId)!, run, run.count - run.done) : 0);

/** `x` and `y`: the one cell they chose, theirs or one next to it. With none, `count` of them, the nearest first. */
export function planTill(town: Town, playerId: string, { x, y, count = 1 }: { x?: number; y?: number; count?: number }): TillPlan {
  const who = town.playerOf(playerId)!;
  if (who.carrying) return { ok: false, reason: 'armsFull', holding: who.carrying };
  if (!town.map) return { ok: false, reason: 'nowhere' };
  const ground = groundFor(town, town.map, playerId);
  if (x !== undefined && y !== undefined) {
    if (!reaches(who.position, { x, y })) return { ok: false, reason: 'reach' };
    const problem = tillProblem(ground, who, { x, y });
    return problem ? { ok: false, ...problem } : { ok: true, x, y };
  }
  const from = cellOf(who.position);
  const first = nextToTill(ground, who, { from });
  if (first) return { ok: true, ...first, run: { from, count, done: 0 } };
  const near = [from, ...besideOf(from)].map((cell) => tillProblem(ground, who, cell)).find((p) => p?.reason === 'beside');
  return { ok: false, reason: 'noGrass', ...(near?.reason === 'beside' ? { owner: near.owner } : {}) };
}

/** The error the engine keeps, in the words it has always had. */
const failed = (what: string, reason: string) => {
  if (reason === 'asleep' || reason === 'fainted') return `Can't work while ${reason}`;
  if (reason === 'talking') return "Can't work while in a conversation";
  return reason === 'noPlayer' ? undefined : `Can't ${what}: ${reason}`;
};

export const farmingCommands = {
  // Till the cell of grass they chose, their own or one next to it (town-ryd.2), or several, one after another (town-8lk.10).
  till: answeredAtOnce({
    args: { playerId: v.string(), x: v.optional(v.number()), y: v.optional(v.number()), count: v.optional(v.number()), ...begun },
    plan: (town, { playerId, x, y, count }) => {
      const hands = farmer(town, playerId, 'tilling');
      return hands.ok ? planTill(town, playerId, { x, y, count }) : hands;
    },
    apply: (town, { playerId, because, spirits }, cell) => beginWorkOf(town, playerId, { tilling: beginTilling(cell, { spirits, speed: toolSpeed(town.playerOf(playerId)!, 'tilling') }) }, { because, towards: cell }),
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
    apply: (town, { playerId, crop, because, spirits }, { plot }) => beginWorkOf(town, playerId, { farming: beginField('planting', plot, { spirits }, crop) }, { because, towards: plot }),
    error: ({ crop }, { reason }) => failed(`plant ${crop}`, reason),
    refusal: ({ crop }, plan) => plantRefusal(plan, crop),
  }),
  // Water the field in reach, anybody's, cell after cell (town-8lk.11).
  water: answeredAtOnce({
    args: { playerId: v.string(), ...begun },
    plan: (town, { playerId }) => {
      const hands = farmer(town, playerId, 'watering');
      return hands.ok ? planWater(town.world.soil, hands.who, [...town.players()].filter((p) => p.id !== playerId)) : hands;
    },
    apply: (town, { playerId, because, spirits }, { plot }) => beginWorkOf(town, playerId, { farming: beginField('watering', plot, { spirits, speed: toolSpeed(town.playerOf(playerId)!, 'watering') }) }, { because, towards: plot }),
    error: (_, { reason }) => failed('water', reason),
    refusal: (_, plan) => waterRefusal(plan),
  }),
  harvest: answeredAtOnce({
    args: { playerId: v.string(), ...begun },
    plan: (town, { playerId }) => {
      const hands = farmer(town, playerId, 'harvesting');
      return hands.ok ? planReap(town.world.soil, hands.who) : hands;
    },
    apply: (town, { playerId, because, spirits }, { plot, crop }) =>
      beginWorkOf(town, playerId, { farming: beginField('harvesting', plot, { spirits }, crop) }, { because, towards: plot }),
    error: (_, { reason }) => failed('harvest', reason),
    refusal: (_, plan) => harvestRefusal(plan),
  }),
};
