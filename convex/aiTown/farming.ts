// Farming: the work done on the soil (town-ryd.2, town-ryd.3). `till` turns a cell of plain grass into soil that is
// the tiller's (town-8lk.9). Its owner sows a crop in it with `plant`, and with `harvest` reaps it, ripe, into the arms
// (stacks.ts), and the cell is bare soil again; anyone waters it with `water`: these work a whole field (fieldWork.ts).
// The states of a cell are in soil.ts, and what a field is in fields.ts; the commands that begin the work are declared in farmingCommands.ts.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import { Infer, v } from 'convex/values';
import { Point } from '../util/types';
import type { Actor } from './actor';
import { areaAt, townWidth } from './areas';
import { Cells, cellText, keyed, parseShape, shapeText, whereText } from './cells';
import { DAY_MS } from './clock';
import { Field, Soil, aroundOf, besideOf, fieldName, isOwn, nearestTo } from './fields';
import { isKeptFree } from './merchantPlace';
import { listNames } from './names';
import { CROPS, CropDef, Owner, plotId } from './soil';
import { Stack, areSeveral, stackId, told, wordFor } from './stacks';
import { GRASS, cellProps } from './tileClasses';
import { DIRECTIONS, Direction } from './vision';
import { InSpirits, inSpirits, timed } from './workSpeed';
import { SoilWork, WORKS, WORK_KINDS } from './works';
import type { ThingDef } from './things';
import type { SerializedWorldMap } from './worldMap';

// Placeholders for the playtest to tune (town-ryd.9).
/** Game time to till one cell. */
export const TILL_MS = 20_000;
/** Energy a tilled cell costs, on top of what being awake costs. */
export const TILL_ENERGY = 2;

// What a player is doing to the soil: the cell being tilled and the game time left on it. Here and below, `spirits`: the
// mood it was begun in, which says how long it takes (workSpeed.ts).
//
// `run`: they till `count` cells one after another (town-8lk.10), the nearest first to where they stood as they began
// (`from`); `done`: how many they have; `tilled`: which (absent: none yet, or saved by an older release); `passed`: those they
// found no way to (plotId). Absent: one cell that they chose.
//
// `box`: they till the cells of a box they named (town-zy8.5), wherever in the town it is: `left` is what is still to till of it,
// and `noWay` what they found no way to. Cells are kept as shapes (cells.ts), so that a large box is a short text and not a long list:
// the world is saved every second.
const runValidator = v.object({
  from: v.object({ x: v.number(), y: v.number() }),
  count: v.number(),
  done: v.number(),
  tilled: v.optional(v.string()),
  passed: v.optional(v.array(v.string())),
  box: v.optional(v.object({ asked: v.string(), left: v.string(), noWay: v.optional(v.string()) })),
});
export type Run = Infer<typeof runValidator>;
export const tillingValidator = v.object({ x: v.number(), y: v.number(), left: v.number(), run: v.optional(runValidator), ...inSpirits });
export type Tilling = Infer<typeof tillingValidator>;
// Or working through a field (town-8lk.12; fieldWork.ts). `at`: the cell they are at or on the way to (absent only in
// work saved by an older release); `left`: the game time left on it; `done`: how many are; `passed`: those they found no
// way to (plotId). `crop`: what they sow or reap; `gained`: how much was reaped; `bucket`: how many cells the one they
// have opened still waters.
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
export const beginTilling = ({ x, y, run }: { x: number; y: number; run?: Run }, how: Parameters<typeof timed>[1]): Tilling => ({ x, y, ...(run ? { run } : {}), ...timed(TILL_MS, how) });

export type FarmWork = SoilWork;
export const FARM_WORK: ReadonlySet<string> = new Set(WORK_KINDS.filter((work) => WORKS[work].on !== 'crafting'));
/** The farm work a player is at, if any: how it is told, and what others see. */
export const farmWorkOf = (p: { tilling?: unknown; farming?: { doing: Farming['doing'] } }): FarmWork | undefined =>
  p.tilling ? 'tilling' : p.farming?.doing;

// ---------------------------------------------------------------------------
// Tilling
// ---------------------------------------------------------------------------

type Spot = { x: number; y: number };
type MapLike = Pick<
  SerializedWorldMap,
  'width' | 'height' | 'bgTiles' | 'objectTiles' | 'animatedSprites' | 'tileDim' | 'things' | 'places' | 'areas' | 'townWidth'
>;
export type GroundProblem =
  | { reason: 'outside' }
  | { reason: 'indoors' }
  // Part of a bush, a door.
  | { reason: 'thing'; kind: string }
  // A path, flowers, water (the tile's class), or grass with something standing on it.
  // Kept free for the merchant (merchantPlace.ts).
  | { reason: 'kept' }
  | { reason: 'notGrass'; classId: string | null }
  | { reason: 'blocked' };


export type ThingAt = ReadonlyMap<string, ThingDef>;
/** What stands on each cell (plotId), for whoever asks about many cells. Where two things do, the first of them. */
export const thingsByCell = ({ things = [] }: Pick<MapLike, 'things'>): ThingAt => new Map([...things].reverse().flatMap((t) => t.cells.map(([x, y]) => [plotId(x, y), t] as const)));

/** Why a tile can't be soil as the map has it: only plain grass out in the town can. */
export function groundProblem(map: MapLike, x: number, y: number, thingAt?: ThingAt): GroundProblem | undefined {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return { reason: 'outside' };
  if (areaAt(map.areas, { x, y }) || x >= townWidth(map)) return { reason: 'indoors' };
  const thing = thingAt ? thingAt.get(plotId(x, y)) : (map.things ?? []).find((t) => t.cells.some(([cx, cy]) => cx === x && cy === y));
  if (thing) return { reason: 'thing', kind: thing.kind };
  const { classId, walkable } = cellProps(map as Parameters<typeof cellProps>[0], x, y);
  if (classId !== GRASS) return { reason: 'notGrass', classId };
  if (!walkable) return { reason: 'blocked' };
  return isKeptFree(map, x, y) ? { reason: 'kept' } : undefined;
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
/** What tilling is planned on. `others`: every player but the tiller; `thingAt`: made once by whoever asks about many cells. */
export type Ground = { map: MapLike; soil: Soil; stacks: Map<string, Stack>; others: Others; thingAt?: ThingAt };

/** Why someone can't till a cell now, or undefined when they can. */
export function tillProblem({ map, soil, stacks, others, thingAt }: Ground, who: Pick<Actor, 'human'>, { x, y }: Spot): TillProblem | undefined {
  if (soil.has(plotId(x, y))) return { reason: 'soil' };
  const ground = groundProblem(map, x, y, thingAt);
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

/**
 * How many cells `nextToTill` would come to one after another, up to `atMost`, as things are now: what it reaches from where
 * they stood, over grass that can be tilled and soil of theirs, side by side. Counted without the order, so once over the grass.
 */
export function cellsToTill(ground: Ground, who: Pick<Actor, 'human'>, { from, passed = [] }: Pick<Run, 'from' | 'passed'>, atMost: number): number {
  const own = ({ x, y }: Spot) => {
    const plot = ground.soil.get(plotId(x, y));
    return !!plot && isOwn(plot, who);
  };
  const seen = new Set(passed);
  const open = [from, ...besideOf(from), ...aroundOf(from).filter(own)];
  let count = 0;
  for (let cell = open.pop(); cell && count < atMost; cell = open.pop()) {
    const id = plotId(cell.x, cell.y);
    if (seen.has(id)) continue;
    seen.add(id);
    const grass = !tillProblem(ground, who, cell);
    if (grass) count += 1;
    if (grass || own(cell)) open.push(...besideOf(cell));
  }
  return count;
}

const cellsIn = (shape: string | undefined): Cells => parseShape(shape ?? '') ?? [];
const shapeWith = (shape: string | undefined, { x, y }: Spot) => shapeText([...cellsIn(shape), [x, y]]);
const shapeWithout = (shape: string, { x, y }: Spot) => shapeText(cellsIn(shape).filter(([cx, cy]) => cx !== x || cy !== y));

/** Rows, or the cells of one, from the end that is nearer. */
const nearEndFirst = <T>(line: T[], at: (item: T) => number, from: number) => (Math.abs(at(line[0]) - from) <= Math.abs(at(line[line.length - 1]) - from) ? line : [...line].reverse());

/**
 * The cell of a box to till next, of those `left` that can be: row by row, from the edge that is nearer to `from`, and each row
 * from its nearer end. `from` is where they stand as they begin, and then the cell they were at last, so they walk to and fro
 * over it, as one tills a field.
 */
export function nextInBox(ground: Ground, who: Pick<Actor, 'human'>, left: Cells, from: Spot): Spot | undefined {
  const rows = new Map<number, number[]>();
  for (const [x, y] of left) rows.set(y, [...(rows.get(y) ?? []), x]);
  if (!rows.size) return undefined;
  for (const [y, xs] of nearEndFirst([...rows], ([row]) => row, from.y)) {
    const x = nearEndFirst(xs, (column) => column, from.x).find((column) => !tillProblem(ground, who, { x: column, y }));
    if (x !== undefined) return { x, y };
  }
  return undefined;
}

/** The next cell of a run after one, as things are now; undefined: it is at its end. */
export function nextOfRun(ground: Ground, who: Pick<Actor, 'human'>, run: Run, last: Spot): Spot | undefined {
  if (run.done >= run.count) return undefined;
  return run.box ? nextInBox(ground, who, cellsIn(run.box.left), last) : nextToTill(ground, who, run);
}
/** A cell of a run is soil now. */
export function noteTilled(run: Run, cell: Spot) {
  run.done += 1;
  run.tilled = shapeWith(run.tilled, cell);
  if (run.box) run.box.left = shapeWithout(run.box.left, cell);
}
/** There is no way to a cell of a run. */
export function noteNoWay(run: Run, cell: Spot) {
  const { box } = run;
  if (!box) run.passed = [...new Set([...(run.passed ?? []), plotId(cell.x, cell.y)])];
  else Object.assign(box, { left: shapeWithout(box.left, cell), noWay: shapeWith(box.noWay, cell) });
}
/** What is left of a run's box, and what of it they found no way to. */
export const cellsOfBox = ({ left, noWay }: NonNullable<Run['box']>) => ({ left: cellsIn(left), noWay: cellsIn(noWay) });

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

// Why farm work ended: done (the tile; or no such cell left in the field), the arms too full for it,
// the buckets empty, or cut short by something else. `spoiled`: the cell being tilled can't be soil any more. `disallowed`: the field is another's, who no longer lets them.
export type CutShort = 'moved' | 'stopped' | 'talking' | 'fainted' | 'asleep' | 'collapsed' | 'died';
export type FarmEndReason = 'done' | 'armsFull' | 'empty' | 'spoiled' | 'disallowed' | CutShort;

/** What `plant` is asked, a crop each, as the words after `town`. */
export const plantActions = (crops: string[]) => crops.map((crop) => `plant ${crop}`);
/** The crop a player means, of those they can plant; with none named, the only one there is. */
export function cropToPlant(query: string | undefined, crops: Record<string, Pick<CropDef, 'names'>>): string | { problem: string } {
  const kinds = Object.keys(crops);
  const can = `What can be planted: ${plantActions(kinds).map((action) => `town ${action}`).join(', ')}.`;
  const q = query?.trim().toLowerCase().replace(/^(a|an|the|some)\s+/, '');
  if (!q) return kinds.length === 1 ? kinds[0] : { problem: `Say what to plant. ${can}` };
  return kinds.find((k) => crops[k].names.includes(q)) ?? { problem: `You can't plant "${query!.trim()}". ${can}` };
}

// ---------------------------------------------------------------------------
// How the work is told, as it starts and as it ends
// ---------------------------------------------------------------------------

/**
 * As work on a field starts: the other fields in reach that it could have been, and how to choose. Those of one owner are
 * told as one, and as "other" if the field begun on is theirs too: "Clover's field and your other field are also in reach;
 * stand on a field to water that one." None: undefined.
 */
export function otherFieldsText(verb: 'plant' | 'water' | 'harvest', { field, otherFields }: { field: Field; otherFields: Field[] }, who?: Pick<Actor, 'human'>): string | undefined {
  if (!otherFields.length) return undefined;
  const byOwner = new Map<string | undefined, Field[]>();
  for (const f of otherFields) byOwner.set(f.owner?.character, [...(byOwner.get(f.owner?.character) ?? []), f]);
  const names = listNames([...byOwner].map(([owner, theirs]) => {
    const noun = theirs.length > 1 ? 'fields' : 'field';
    return fieldName(theirs[0], who, owner === field.owner?.character ? `other ${noun}` : noun);
  }));
  return `${names[0].toUpperCase()}${names.slice(1)} ${otherFields.length > 1 ? 'are' : 'is'} also in reach; stand on a field to ${verb} that one.`;
}

/** How any work a player does with their hands is cut short, told. */
export const CUT_SHORT: Record<CutShort, string> = {
  moved: 'You moved away.',
  stopped: 'You stopped.',
  talking: 'A conversation started.',
  fainted: 'You fainted.',
  asleep: 'You fell asleep.',
  collapsed: 'You collapsed.',
  died: 'You died.',
};
const WHY: Record<Exclude<FarmEndReason, 'done'>, string> = {
  ...CUT_SHORT,
  armsFull: 'Your arms are full.',
  empty: 'Your buckets are empty.',
  spoiled: "That cell can't be tilled any more.",
  disallowed: 'You may no longer work this field.',
};
const cells = (n: number) => (n === 0 ? 'no cells' : n === 1 ? '1 cell' : `${n} cells`);

/** Cells that were asked for and are not tilled, and what they are, as said after "is": "the east house". */
export type Passed = { where: string; why: string };
/** "Not tilled: 20: 39-40 is the east house; (42, 22) is a stack of 3 bread." */
export const notTilledText = (passed: Passed[]) => `Not tilled: ${passed.map(({ where, why }) => `${where} is ${why}`).join('; ')}.`;

/** As a run or one cell is begun (town-zy8.4). `asked`: how many were asked for, if that is more; `outside`: some of the box is outside the town. */
export function tillingText({ x, y, run, asked, passed = [], outside }: Spot & { run?: Run; asked?: number; passed?: Passed[]; outside?: boolean }): string {
  if (!run) return `You start tilling ${cellText({ x, y })}. You are told when it is done; if you move, talk or stop before that, no soil is made.`;
  const { count, box } = run;
  const which = box ? `${count === 1 ? '' : ', one after another'}: ${whereText(cellsIn(box.left))}` : `${count === 1 ? ' at' : ', one after another, from'} ${cellText({ x, y })}`;
  return keyed([
    `You start tilling ${cells(count)}${which}${asked ? `; no more of the ${asked} you asked for can be tilled here` : ''}.`,
    passed.length ? notTilledText(passed) : '',
    outside ? 'The rest of the box is outside the town.' : '',
    'You are told when you stop, and why; what is tilled by then stays tilled.',
  ].filter(Boolean).join(' '));
}
/** Asked for what they are at already. */
export const alreadyTillingText = ({ x, y, run }: Spot & { run?: Run }) =>
  keyed(`You are already tilling ${!run ? cellText({ x, y }) : run.box ? `the box ${run.box.asked}; still to till: ${whereText(cellsIn(run.box.left))}` : cells(run.count)}.`);

/** How tilling ended, as a CLI that knows the ground is told it: `where` they tilled, and what of a box was `passed` over. */
export function tilledByCellsText(reason: FarmEndReason, { where, passed = [], tiles, asked }: { where?: string; passed?: Passed[]; tiles: number; asked: number }): string {
  const why = reason !== 'done' ? WHY[reason] : passed.length ? notTilledText(passed) : asked > tiles ? `${asked - tiles}${tiles ? ' more' : ''} could not be tilled here.` : '';
  return keyed(`You tilled ${cells(tiles)}${where ? `: ${where}` : ''}.${why && ` ${why}`}`);
}
/** `run`: how many they set out to till and how many they did; absent: one that they chose. */
export function tilledText(reason: FarmEndReason, run?: { asked: number; tiles: number }): string {
  if (!run || (!run.tiles && reason !== 'done')) return oneTilledText(reason);
  const { asked, tiles } = run;
  const more = asked - tiles;
  return `You tilled ${cells(tiles)}.${reason === 'done' ? (more ? ` ${more}${tiles ? ' more' : ''} could not be tilled here.` : '') : ` ${WHY[reason]}`}`;
}
const oneTilledText = (reason: FarmEndReason) =>
  reason === 'done' ? 'You tilled the soil.' : `You didn't finish tilling, and no soil was made. ${WHY[reason]}`;

/**
 * What a crop needs, told as it is sown. How long it takes is for the farming book to tell (town-0jt.2); a CLI that can't
 * buy one is told it here (`noBooks`), as it always was (town-vbl).
 */
const growsText = (crop: string, noBooks: boolean) =>
  `${crop[0].toUpperCase()}${crop.slice(1)} grows only while it is watered${noBooks ? `, and ripens after about ${Math.round(CROPS[crop].ripensMs / DAY_MS)} town days of that` : ''}.`;
/** `owner`: whose it is, if it is not one's own. */
const whoseField = (owner?: string) => (owner ? `${owner}'s field` : 'your field');
export const plantedText = (crop: string, done: number, reason: FarmEndReason, noBooks = false, owner?: string) =>
  `You sowed ${cells(done)}. ${done ? `${growsText(crop, noBooks)} ` : ''}${reason === 'done' ? `No bare soil is left in ${whoseField(owner)}.` : WHY[reason]}`;

export const harvestedText = (done: number, gained: number, crop: string, reason: FarmEndReason, owner?: string) =>
  `You harvested ${cells(done)}${done ? `: ${told({ kind: crop, count: gained })}` : ''}. ${reason === 'done' ? `No ripe ${wordFor(crop, 0)} ${areSeveral(crop, 0) ? 'are' : 'is'} left in ${whoseField(owner)}.` : reason === 'armsFull' ? 'Your arms have no room for more.' : WHY[reason]}`;

/** `waiting`: how many cells of the field still wait for water; `spilt`: a bucket they had opened was not empty. */
export function wateredText(done: number, reason: FarmEndReason, waiting: number, spilt?: boolean): string {
  const why = reason !== 'done' ? WHY[reason] : waiting ? undefined : 'Nothing else in this field needs water now.';
  const still = waiting && `${cells(waiting)} of this field still ${waiting === 1 ? 'waits' : 'wait'}.`;
  return [`You watered ${cells(done)}.`, why, spilt && 'What was left in the bucket you had opened is gone.', still].filter(Boolean).join(' ');
}
