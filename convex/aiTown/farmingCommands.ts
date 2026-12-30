// The commands that begin work on the soil, declared as command.ts says (town-8lk.9). The rules are in farming.ts, and
// what each cell becomes in soil.ts. The player API refuses first, with the reason; the engine's refusal covers what
// changed in between.
import { v } from 'convex/values';
import { isCold } from './cold';
import { handSpeed } from './practice';
import { Town, answeredAtOnce, handsOf } from './command';
import { workOf } from './crafting';
import { townWidth } from './areas';
import { Box, boxCells, boxText, parseBox, shapeText } from './cells';
import { FarmWork, Ground, Passed, Run, TillProblem, beginTilling, cellsToTill, nextInBox, nextToTill, tillProblem } from './farming';
import { besideOf, cellOf, reaches } from './fields';
import { beginField, planReap, planSow, planWater } from './fieldWork';
import { harvestRefusal, plantRefusal, sortForTilling, tillRefusal, waterRefusal } from './refusals';
import { CROPS, Owner } from './soil';
import { mayWork } from './permissions';
import type { Carrying } from './stacks';
import { beginWorkOf } from './work';
import { inSpirits } from './workSpeed';

const begun = { because: v.optional(v.string()), ...inSpirits };

/** Their hands, for work on the soil: not while they are at the same already, or talking. */
function farmer(town: Town, playerId: string, doing: FarmWork) {
  const hands = handsOf(town, playerId);
  if (!hands.ok) return hands;
  if (doing !== 'harvesting' && isCold(town.world.winter)) return { ok: false as const, reason: 'frozen' as const };
  if (workOf(hands.who) === doing) return { ok: false as const, reason: 'already' as const };
  if (town.inTalk(playerId)) return { ok: false as const, reason: 'talking' as const };
  return hands;
}

export type TillPlan =
  // The first cell; and how they go on from it, if they set out to till several (town-8lk.10).
  // Of a box, also what will be passed over, as things are now, and whether some of it is outside the town (town-zy8.5).
  | { ok: true; x: number; y: number; run?: Run; passed?: Passed[]; outside?: boolean }
  | (TillProblem & { ok: false })
  // Why not, besides what is wrong with the one cell they chose: something in the arms; no map; the cell is not next to
  // them; or, where they chose none, no cell here can be tilled (`owner`: for being too near this one's field).
  | { ok: false; reason: 'armsFull'; holding: Carrying }
  | { ok: false; reason: 'nowhere' | 'reach' }
  | { ok: false; reason: 'noGrass'; owner?: Owner }
  // What they typed is no box; none of it is in the town, which ends at `last`; or none of it can be tilled.
  | { ok: false; reason: 'noBox'; box: string }
  | { ok: false; reason: 'outsideTown'; last: { x: number; y: number } }
  | { ok: false; reason: 'noneInBox'; box: string; passed: Passed[] };

const groundFor = ({ world: { soil, stacks }, players }: Town, map: Ground['map'], playerId: string): Ground => ({ map, soil, stacks, others: [...players()].filter((p) => p.id !== playerId) });

/** How many cells a run will come to in all, as things are now: as many as they set out to till, or fewer (town-8lk.10). */
export const cellsOfRun = (town: Town, playerId: string, run: Run) =>
  run.box ? run.count : run.done + (town.map ? cellsToTill(groundFor(town, town.map, playerId), town.playerOf(playerId)!, run, run.count - run.done) : 0);

/** As much of a box as is in the town. */
function boxInTown(map: Ground['map'], { x0, y0, x1, y1 }: Box) {
  const last = { x: townWidth(map) - 1, y: map.height - 1 };
  const box = { x0, y0, x1: Math.min(x1, last.x), y1: Math.min(y1, last.y) };
  return { box: box.x0 <= box.x1 && box.y0 <= box.y1 ? box : undefined, last, outside: box.x1 < x1 || box.y1 < y1 };
}
/** What of a box is tilled as it was typed: which cells that is, in a word, for asking for the same again. */
export function boxAsked(map: Ground['map'], typed: string): string | undefined {
  const parsed = parseBox(typed);
  const { box } = parsed ? boxInTown(map, parsed) : { box: undefined };
  return box && boxText(box);
}
/**
 * All of a box that can be tilled now (town-zy8.5), wherever it is; the rest is passed over. What they find no way to is known only
 * as they come to it, and what someone does to the ground before then.
 */
function planTillBox(town: Town, ground: Ground, playerId: string, typed: string): TillPlan {
  const who = town.playerOf(playerId)!;
  const parsed = parseBox(typed);
  if (!parsed) return { ok: false, reason: 'noBox', box: typed };
  const { box, last, outside } = boxInTown(ground.map, parsed);
  if (!box) return { ok: false, reason: 'outsideTown', last };
  const { able, passed } = sortForTilling(ground, who, town.nameOf, boxCells(box));
  const from = cellOf(who.position);
  const first = nextInBox(ground, who, able, from);
  if (!first) return { ok: false, reason: 'noneInBox', box: boxText(box), passed };
  const run = { from, count: able.length, done: 0, box: { asked: boxText(box), left: shapeText(able) } };
  return { ok: true, ...first, run, passed, ...(outside ? { outside } : {}) };
}

/** `x` and `y`: the one cell they chose, theirs or one next to it. `box`: all of a box, as they typed it. With neither, `count` of them, the nearest first. */
export function planTill(town: Town, playerId: string, { x, y, count = 1, box }: { x?: number; y?: number; count?: number; box?: string }): TillPlan {
  const who = town.playerOf(playerId)!;
  if (who.carrying) return { ok: false, reason: 'armsFull', holding: who.carrying };
  if (!town.map) return { ok: false, reason: 'nowhere' };
  const ground = groundFor(town, town.map, playerId);
  if (box !== undefined) return planTillBox(town, ground, playerId, box);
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
  // Till the cell of grass they chose, their own or one next to it (town-ryd.2), or several, one after another (town-8lk.10), or a box of them (town-zy8.5).
  till: answeredAtOnce({
    args: { playerId: v.string(), x: v.optional(v.number()), y: v.optional(v.number()), count: v.optional(v.number()), box: v.optional(v.string()), ...begun },
    plan: (town, { playerId, x, y, count, box }) => {
      const hands = farmer(town, playerId, 'tilling');
      return hands.ok ? planTill(town, playerId, { x, y, count, box }) : hands;
    },
    apply: (town, { playerId, because, spirits }, cell) => beginWorkOf(town, playerId, { tilling: beginTilling(cell, { spirits, speed: handSpeed(town.playerOf(playerId)!, 'tilling', 'tilling') }) }, { because, towards: cell }),
    error: (_, { reason }) => failed('till', reason),
    refusal: (_, plan, town) => tillRefusal(plan, town.nameOf),
  }),
  // Sow the bare soil within reach that is theirs, or that they are allowed to work, and reap what is ripe there, cell after cell (town-ryd.3).
  plant: answeredAtOnce({
    args: { playerId: v.string(), crop: v.string(), ...begun },
    plan: (town, { playerId, crop }) => {
      const hands = farmer(town, playerId, 'planting');
      if (!hands.ok) return hands;
      if (!Object.hasOwn(CROPS, crop)) return { ok: false, reason: 'noCrop' } as const;
      return planSow(town.world.soil, hands.who, mayWork(town.world, hands.who));
    },
    apply: (town, { playerId, crop, because, spirits }, { plot }) => beginWorkOf(town, playerId, { farming: beginField('planting', plot, { spirits, speed: handSpeed(town.playerOf(playerId)!, 'planting') }, crop) }, { because, towards: plot }),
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
    apply: (town, { playerId, because, spirits }, { plot }) => beginWorkOf(town, playerId, { farming: beginField('watering', plot, { spirits, speed: handSpeed(town.playerOf(playerId)!, 'watering', 'watering') }) }, { because, towards: plot }),
    error: (_, { reason }) => failed('water', reason),
    refusal: (_, plan) => waterRefusal(plan),
  }),
  harvest: answeredAtOnce({
    args: { playerId: v.string(), ...begun },
    plan: (town, { playerId }) => {
      const hands = farmer(town, playerId, 'harvesting');
      return hands.ok ? planReap(town.world.soil, hands.who, mayWork(town.world, hands.who)) : hands;
    },
    apply: (town, { playerId, because, spirits }, { plot, crop }) =>
      beginWorkOf(town, playerId, { farming: beginField('harvesting', plot, { spirits, speed: handSpeed(town.playerOf(playerId)!, 'harvesting') }, crop) }, { because, towards: plot }),
    error: (_, { reason }) => failed('harvest', reason),
    refusal: (_, plan) => harvestRefusal(plan),
  }),
};
