// Farming: the work done on the soil (town-ryd.2, town-ryd.3). `till` turns a cell of plain grass into soil that is
// the tiller's (town-8lk.9). Its owner sows a crop in it with `plant`, and with `harvest` reaps it, ripe, into the arms
// (stacks.ts), and the cell is bare soil again. The states of a cell are in soil.ts, and what a field is in fields.ts;
// the commands that begin the work are declared in farmingCommands.ts.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import { Infer, v } from 'convex/values';
import { Point } from '../util/types';
import type { Actor } from './actor';
import { areaAt } from './areas';
import { DAY_MS } from './clock';
import { Soil, aroundOf, besideOf, isOwn, nearestTo, soilInReach, yieldOf } from './fields';
import { WATER_MS } from './fieldWork';
import { CROPS, CropDef, Owner, Plot, cropOf, plotId, reap, sow } from './soil';
import { Carrying, Stack, stackId, stackLimit } from './stacks';
import { cellProps } from './tileClasses';
import { DIRECTIONS, Direction } from './vision';
import { InSpirits, inSpirits, timed, workTime } from './workSpeed';
import type { SerializedWorldMap } from './worldMap';

// Placeholders for the playtest to tune (town-ryd.9).
/** Game time to till one cell. */
export const TILL_MS = 20_000;
/** Energy a tilled cell costs, on top of what being awake costs. */
export const TILL_ENERGY = 2;
/** Game time to sow, and to reap, one cell. */
export const SOW_MS = 5_000;
export const REAP_MS = 2_000;

// What a player is doing to the soil: the cell being tilled and the game time left on it. Here and below, `spirits`: the
// mood it was begun in, which says how long it takes (workSpeed.ts).
//
// `run`: they till `count` cells one after another (town-8lk.10), the nearest first to where they stood as they began
// (`from`); `done`: how many they have; `passed`: those they found no way to (plotId). Absent: one cell that they chose.
const runValidator = v.object({ from: v.object({ x: v.number(), y: v.number() }), count: v.number(), done: v.number(), passed: v.optional(v.array(v.string())) });
export type Run = Infer<typeof runValidator>;
export const tillingValidator = v.object({ x: v.number(), y: v.number(), left: v.number(), run: v.optional(runValidator), ...inSpirits });
export type Tilling = Infer<typeof tillingValidator>;
// Or working through the tiles within reach: the game time left on this one, how many are done, and
// how much was reaped. Watering a field (town-8lk.11; fieldWork.ts), `at`: the cell they are at or on the way to; `passed`:
// those they found no way to (plotId); `bucket`: how many cells the one they have opened still waters.
export const farmingValidator = v.object({
  doing: v.union(v.literal('planting'), v.literal('harvesting'), v.literal('watering')),
  at: v.optional(v.object({ x: v.number(), y: v.number() })),
  passed: v.optional(v.array(v.string())),
  bucket: v.optional(v.number()),
  crop: v.optional(v.string()),
  left: v.number(),
  done: v.number(),
  gained: v.optional(v.number()),
  ...inSpirits,
});
export type Farming = Infer<typeof farmingValidator>;

/** Farm work as it begins, in the engine and in the player API's replay. */
export const beginTilling = ({ x, y, run }: { x: number; y: number; run?: Run }, how: InSpirits): Tilling => ({ x, y, ...(run ? { run } : {}), ...timed(TILL_MS, how) });
export const beginPlanting = (crop: string, how: InSpirits): Farming => ({ doing: 'planting', crop, done: 0, ...timed(SOW_MS, how) });
export const beginHarvesting = (crop: string, how: InSpirits): Farming => ({ doing: 'harvesting', crop, done: 0, gained: 0, ...timed(REAP_MS, how) });
export const beginWatering = ({ x, y }: Spot, how: InSpirits): Farming => ({ doing: 'watering', at: { x, y }, done: 0, ...timed(WATER_MS, how) });

export type FarmWork = 'tilling' | Farming['doing'];
export const FARM_WORK: ReadonlySet<string> = new Set<FarmWork>(['tilling', 'planting', 'harvesting', 'watering']);
/** The farm work a player is at, if any: how it is told, and what others see. */
export const farmWorkOf = (p: { tilling?: unknown; farming?: { doing: Farming['doing'] } }): FarmWork | undefined =>
  p.tilling ? 'tilling' : p.farming?.doing;

// ---------------------------------------------------------------------------
// Tilling
// ---------------------------------------------------------------------------

type Spot = { x: number; y: number };
type MapLike = Pick<
  SerializedWorldMap,
  'width' | 'height' | 'bgTiles' | 'objectTiles' | 'animatedSprites' | 'tileDim' | 'things' | 'areas' | 'townWidth'
>;
export type GroundProblem =
  | { reason: 'outside' }
  | { reason: 'indoors' }
  // Part of a bush, a door.
  | { reason: 'thing'; kind: string }
  // A path, flowers, water (the tile's class), or grass with something standing on it.
  | { reason: 'notGrass'; classId: string | null }
  | { reason: 'blocked' };

/** Why a tile can't be soil as the map has it: only plain grass out in the town can. */
export function groundProblem(map: MapLike, x: number, y: number): GroundProblem | undefined {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return { reason: 'outside' };
  if (areaAt(map.areas, { x, y }) || x >= (map.townWidth ?? map.width)) return { reason: 'indoors' };
  const thing = (map.things ?? []).find((t) => t.cells.some(([cx, cy]) => cx === x && cy === y));
  if (thing) return { reason: 'thing', kind: thing.kind };
  const { classId, walkable } = cellProps(map as Parameters<typeof cellProps>[0], x, y);
  if (classId !== 'ground.grass') return { reason: 'notGrass', classId };
  return walkable ? undefined : { reason: 'blocked' };
}

export type TillProblem =
  | GroundProblem
  | { reason: 'soil' }
  | { reason: 'stack'; stack: Stack }
  // Another player is tilling it.
  | { reason: 'taken'; by: string }
  // It touches another's field, side by side or corner to corner, or the cell another is tilling (town-8lk.10).
  | { reason: 'beside'; owner: Owner }
  | { reason: 'besideWork'; by: string };

type Others = Array<{ id: string; tilling?: Tilling }>;
/** What tilling is planned on. `others`: every player but the tiller. */
export type Ground = { map: MapLike; soil: Soil; stacks: Map<string, Stack>; others: Others };

/** Why someone can't till a cell now, or undefined when they can. */
export function tillProblem({ map, soil, stacks, others }: Ground, who: Pick<Actor, 'human'>, { x, y }: Spot): TillProblem | undefined {
  if (soil.has(plotId(x, y))) return { reason: 'soil' };
  const ground = groundProblem(map, x, y);
  if (ground) return ground;
  const stack = stacks.get(stackId(x, y));
  if (stack) return { reason: 'stack', stack };
  const tiller = others.find((p) => p.tilling?.x === x && p.tilling.y === y);
  if (tiller) return { reason: 'taken', by: tiller.id };
  const around = aroundOf({ x, y });
  const owner = around.map((c) => soil.get(plotId(c.x, c.y))?.owner).find((o) => o && !isOwn({ owner: o }, who));
  if (owner) return { reason: 'beside', owner };
  const near = others.find(({ tilling }) => tilling && around.some((c) => c.x === tilling.x && c.y === tilling.y));
  return near && { reason: 'besideWork', by: near.id };
}

/**
 * The cell to till next, of those that can be: the nearest to where they stood as they began, ties north first, that is
 * the cell they stood on, touches it side by side, or touches the field of theirs that was in reach of it then, which
 * is what they have tilled since too. So what comes of it holds together.
 */
export function nextToTill(ground: Ground, who: Pick<Actor, 'human'>, { from, passed = [] }: Pick<Run, 'from' | 'passed'>): Spot | undefined {
  const { soil } = ground;
  const fields = new Set(aroundOf(from).flatMap(({ x, y }) => {
    const field = soil.fieldOf(plotId(x, y));
    return field && isOwn(field, who) ? [field] : [];
  }));
  const cells = new Map([from, ...besideOf(from), ...[...fields].flatMap((f) => f.plots.flatMap(besideOf))].map((c) => [plotId(c.x, c.y), c]));
  for (const id of passed) cells.delete(id);
  return [...cells.values()].sort(nearestTo(from)).find((c) => !tillProblem(ground, who, c));
}

/** The tile a player stands on, or the one next to them in a direction. */
export function tileAt(position: Point, direction?: Direction): { x: number; y: number } {
  const x = Math.round(position.x);
  const y = Math.round(position.y);
  if (!direction) return { x, y };
  const has = (word: string) => (direction.includes(word) ? 1 : 0);
  return { x: x + has('east') - has('west'), y: y + has('south') - has('north') };
}

export const directionOf = (query: string): Direction | undefined =>
  DIRECTIONS.find((d) => d === query.trim().toLowerCase());

// ---------------------------------------------------------------------------
// Planting and harvesting
// ---------------------------------------------------------------------------

const isBare = (p: Plot) => p.cell.is === 'bare';
const isRipe = (p: Plot) => p.cell.is === 'ripe';
/** What of the soil in reach is one's own; or, when none of it is and some is another's, whose it is. */
function ownInReach(soil: Soil, who: Actor): Plot[] | { ok: false; reason: 'notYours'; owner: Owner } {
  const reach = soilInReach(soil, who);
  const own = reach.filter((p) => isOwn(p, who));
  const owner = reach.find((p) => p.owner)?.owner;
  return own.length || !owner ? own : { ok: false, reason: 'notYours', owner };
}

export type SowPlan =
  | { ok: true; plot: Plot; gives?: undefined }
  // Why not: something in the arms; the soil in reach is another's; no bare soil of theirs in reach.
  | { ok: false; reason: 'armsFull'; holding: Carrying }
  | { ok: false; reason: 'notYours'; owner: Owner }
  | { ok: false; reason: 'none' };

/** The tile to sow next, as the soil is now. */
export function planSow(soil: Soil, who: Actor): SowPlan {
  const own = ownInReach(soil, who);
  if (!Array.isArray(own)) return own;
  if (who.carrying) return { ok: false, reason: 'armsFull', holding: who.carrying };
  const plot = own.find(isBare);
  return plot ? { ok: true, plot } : { ok: false, reason: 'none' };
}

export type ReapPlan =
  | { ok: true; plot: Plot; holding: Carrying; gives: number }
  // Why not: the soil in reach is another's; nothing ripe of theirs in reach; the arms hold another kind; there is no room in them at all, or
  // not for all that the next tile gives (a tile is reaped whole or not at all).
  | { ok: false; reason: 'notYours'; owner: Owner }
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'otherKind' | 'full' | 'noRoom'; holding: Carrying };

/** The tile to reap next, as the soil and the arms are now. */
export function planReap(soil: Soil, who: Actor): ReapPlan {
  const holding = who.carrying;
  const own = ownInReach(soil, who);
  if (!Array.isArray(own)) return own;
  const ripe = own.filter(isRipe);
  if (!ripe.length) return { ok: false, reason: 'none' };
  const plot = holding ? ripe.find((p) => cropOf(p.cell) === holding.kind) : ripe[0];
  if (!plot) return { ok: false, reason: 'otherKind', holding: holding! };
  const kind = cropOf(plot.cell)!;
  const held = holding?.count ?? 0;
  if (holding && held >= stackLimit(kind)) return { ok: false, reason: 'full', holding };
  const gives = yieldOf(soil, plot);
  if (holding && held + gives > stackLimit(kind)) return { ok: false, reason: 'noRoom', holding };
  return { ok: true, plot, holding: { kind, count: held + gives }, gives };
}

// Why farm work ended: done (the tile; or no such tile left in reach), the arms too full for it,
// the buckets empty, or cut short by something else. `spoiled`: the tile being tilled can't be soil any more.
export type CutShort = 'moved' | 'stopped' | 'talking' | 'fainted' | 'asleep' | 'died';
export type FarmEndReason = 'done' | 'armsFull' | 'empty' | 'spoiled' | CutShort;

/**
 * Works through the tiles within reach for `dt` of game time, choosing each from the soil as it is
 * then: another player may have had one in between (town-ryd.3). Returns why it is over, or
 * undefined while it goes on.
 */
export function workSoil(soil: Soil, who: Actor & { farming: Farming }, dt: number): FarmEndReason | undefined {
  const work = who.farming;
  for (let time = dt; ; ) {
    const plan = work.doing === 'planting' ? planSow(soil, who) : planReap(soil, who);
    if (!plan.ok) return plan.reason === 'none' || plan.reason === 'notYours' ? 'done' : 'armsFull';
    if (time < work.left) {
      work.left -= time;
      return undefined;
    }
    time -= work.left;
    if (plan.gives !== undefined) {
      plan.plot.cell = reap();
      who.carrying = plan.holding;
      work.crop = plan.holding.kind;
      work.gained = (work.gained ?? 0) + plan.gives;
      work.left = workTime(REAP_MS, work);
    } else {
      plan.plot.cell = sow(work.crop!);
      work.left = workTime(SOW_MS, work);
    }
    work.done += 1;
  }
}

/** The crop a player means; with none named, the only one there is. */
export function cropToPlant(query: string | undefined, crops: Record<string, Pick<CropDef, 'names'>> = CROPS): string | { problem: string } {
  const kinds = Object.keys(crops);
  const can = `What can be planted: ${kinds.join(', ')}.`;
  const q = query?.trim().toLowerCase().replace(/^(a|an|the|some)\s+/, '');
  if (!q) return kinds.length === 1 ? kinds[0] : { problem: `Say what to plant. ${can}` };
  return kinds.find((k) => crops[k].names.includes(q)) ?? { problem: `You can't plant "${query!.trim()}". ${can}` };
}

// ---------------------------------------------------------------------------
// How the end of the work is told
// ---------------------------------------------------------------------------

/** How any work a player does with their hands is cut short, told. */
export const CUT_SHORT: Record<CutShort, string> = {
  moved: 'You moved away.',
  stopped: 'You stopped.',
  talking: 'A conversation started.',
  fainted: 'You fainted.',
  asleep: 'You fell asleep.',
  died: 'You died.',
};
const WHY: Record<Exclude<FarmEndReason, 'done'>, string> = {
  ...CUT_SHORT,
  armsFull: 'Your arms are full.',
  empty: 'Your buckets are empty.',
  spoiled: "That tile can't be tilled any more.",
};
const tiles = (n: number) => (n === 0 ? 'no tiles' : n === 1 ? '1 tile' : `${n} tiles`);

const cells = (n: number) => (n === 0 ? 'no cells' : n === 1 ? '1 cell' : `${n} cells`);

/** `run`: how many they set out to till and how many they did; absent: one that they chose. */
export function tilledText(reason: FarmEndReason, run?: { asked: number; tiles: number }): string {
  if (!run || (!run.tiles && reason !== 'done')) return oneTilledText(reason);
  const { asked, tiles } = run;
  const more = asked - tiles;
  return `You tilled ${cells(tiles)}.${reason === 'done' ? (more ? ` ${more}${tiles ? ' more' : ''} could not be tilled here.` : '') : ` ${WHY[reason]}`}`;
}
const oneTilledText = (reason: FarmEndReason) =>
  reason === 'done' ? 'You tilled the soil.' : `You didn't finish tilling, and no soil was made. ${WHY[reason]}`;

/** How long a crop takes, told as it is sown (town-vbl): nobody need stand by it. */
const ripensText = (crop: string) => `${crop[0].toUpperCase()}${crop.slice(1)} grows only while it is watered, and ripens after about ${Math.round(CROPS[crop].ripensMs / DAY_MS)} town days of that.`;
export const plantedText = (crop: string, done: number, reason: FarmEndReason) =>
  `You sowed ${tiles(done)}. ${done ? `${ripensText(crop)} ` : ''}${reason === 'done' ? 'No bare soil is left within reach.' : WHY[reason]}`;

export const harvestedText = (done: number, gained: number, crop: string, reason: FarmEndReason) =>
  `You harvested ${tiles(done)}${done ? `: ${gained} ${crop}` : ''}. ${reason === 'done' ? `No ripe ${crop} is left within reach.` : reason === 'armsFull' ? 'Your arms have no room for more.' : WHY[reason]}`;

/** `waiting`: how many cells of the field still wait for water; `spilt`: a bucket they had opened was not empty. */
export function wateredText(done: number, reason: FarmEndReason, waiting: number, spilt?: boolean): string {
  const why = reason !== 'done' ? WHY[reason] : waiting ? undefined : 'Nothing else in this field needs water now.';
  const still = waiting && `${cells(waiting)} of this field still ${waiting === 1 ? 'waits' : 'wait'}.`;
  return [`You watered ${cells(done)}.`, why, spilt && 'What was left in the bucket you had opened is gone.', still].filter(Boolean).join(' ');
}
