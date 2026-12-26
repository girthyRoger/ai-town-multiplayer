// Farming: tilled soil (town-ryd.2) and what is grown in it (town-ryd.3).
//
// `till` turns one tile of plain grass into soil. Soil is kept per tile (`world.soil`), is there
// for everybody, blocks nobody and belongs to nobody. Bare soil returns to grass after a while;
// `plant` sows a crop in it, which ripens by itself and stays ripe; `harvest` reaps it into the
// arms (stacks.ts), and the tile is bare soil again. Tilled tiles that touch side by side are one
// field, and a tile yields more the more tilled tiles it touches. All of it runs on game time, so
// it stands still while the town is stopped.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import { Infer, v } from 'convex/values';
import { Point } from '../util/types';
import { areaAt } from './areas';
import { DAY_MS } from './clock';
import { Carrying, Stack, stackId, stackLimit } from './stacks';
import { cellProps } from './tileClasses';
import { DIRECTIONS, Direction, sightRange } from './vision';
import { InSpirits, inSpirits, timed, workTime } from './workSpeed';
import type { SerializedWorldMap } from './worldMap';

// The numbers below, and those in CROPS, are placeholders for the playtest to tune (town-ryd.9).
/** Game time to till one tile. */
export const TILL_MS = 20_000;
/** Energy a tilled tile costs, on top of what being awake costs. */
export const TILL_ENERGY = 2;
/** Game time until bare soil is grass again, and how much of it is left when that starts to show. */
export const SOIL_LASTS_MS = 30 * 60_000;
export const GROWING_OVER_MS = SOIL_LASTS_MS / 3;
/** Game time to sow, and to reap, one tile. */
export const SOW_MS = 5_000;
export const REAP_MS = 2_000;

// What wheat looks like as it grows, in order (town-3fb.12).
export const CROP_STAGES = ['sown', 'sprouting', 'growing', 'tall and green', 'turning gold', 'ripe'] as const;
export type CropStage = (typeof CROP_STAGES)[number];
export type CropDef = {
  /** What players may call it. */
  names: string[];
  /** Game time from sowing to ripe. */
  ripensMs: number;
  /** The stages in order, each from this share of the way to ripe. */
  stages: ReadonlyArray<{ word: CropStage; from: number }>;
  /** How many a tile gives, by how many tilled tiles touch it side by side (0 to 4). */
  yields: (touching: number) => number;
};
// Every crop. A new crop is a row here; it is reaped as a stack of the same kind, so what fits in
// the arms is its row in STACK_KINDS.
export const CROPS: Record<string, CropDef> = {
  wheat: {
    names: ['wheat'],
    ripensMs: 7 * DAY_MS,
    stages: [
      { word: 'sown', from: 0 },
      { word: 'sprouting', from: 0.1 },
      { word: 'growing', from: 0.35 },
      { word: 'tall and green', from: 0.6 },
      { word: 'turning gold', from: 0.85 },
      { word: 'ripe', from: 1 },
    ],
    yields: (touching) => (touching >= 4 ? 3 : touching >= 2 ? 2 : 1),
  },
};

// One tile of tilled soil. Bare: `bareFor`, the game time left until it is grass again. Planted:
// `crop`, with the game time since it was sown.
export const plotValidator = v.object({
  id: v.string(),
  x: v.number(),
  y: v.number(),
  bareFor: v.optional(v.number()),
  crop: v.optional(v.object({ kind: v.string(), age: v.number() })),
});
export type Plot = Infer<typeof plotValidator>;
export type Soil = Map<string, Plot>;

// What a player is doing to the soil: the tile being tilled and the game time left on it. Here and below, `spirits`: the
// mood it was begun in, which says how long it takes (workSpeed.ts).
export const tillingValidator = v.object({ x: v.number(), y: v.number(), left: v.number(), ...inSpirits });
export type Tilling = Infer<typeof tillingValidator>;
// Or working through the tiles within reach: the game time left on this one, how many are done, and
// how much was reaped.
export const farmingValidator = v.object({
  doing: v.union(v.literal('planting'), v.literal('harvesting')),
  crop: v.optional(v.string()),
  left: v.number(),
  done: v.number(),
  gained: v.optional(v.number()),
  ...inSpirits,
});
export type Farming = Infer<typeof farmingValidator>;

/** Farm work as it begins, in the engine and in the player API's replay. */
export const beginTilling = (x: number, y: number, how: InSpirits): Tilling => ({ x, y, ...timed(TILL_MS, how) });
export const beginPlanting = (crop: string, how: InSpirits): Farming => ({ doing: 'planting', crop, done: 0, ...timed(SOW_MS, how) });
export const beginHarvesting = (crop: string, how: InSpirits): Farming => ({ doing: 'harvesting', crop, done: 0, gained: 0, ...timed(REAP_MS, how) });

export type FarmWork = 'tilling' | Farming['doing'];
export const FARM_WORK: ReadonlySet<string> = new Set<FarmWork>(['tilling', 'planting', 'harvesting']);
/** The farm work a player is at, if any: how it is told, and what others see. */
export const farmWorkOf = (p: { tilling?: unknown; farming?: { doing: Farming['doing'] } }): FarmWork | undefined =>
  p.tilling ? 'tilling' : p.farming?.doing;

export const plotId = (x: number, y: number) => `soil:${x},${y}`;
export const barePlot = (x: number, y: number): Plot => ({ id: plotId(x, y), x, y, bareFor: SOIL_LASTS_MS });
const sownPlot = (x: number, y: number, kind: string, age = 0): Plot => ({ id: plotId(x, y), x, y, crop: { kind, age } });

/** The stage a crop is at, as a word. */
export function stageOf(crop: { kind: string; age: number }): CropStage {
  const { stages, ripensMs } = CROPS[crop.kind];
  return [...stages].reverse().find((s) => crop.age >= s.from * ripensMs)!.word;
}

/** Whether bare soil is close to returning to grass. */
export const growingOver = (bareFor: number | undefined) => bareFor !== undefined && bareFor <= GROWING_OVER_MS;

// A tile's state in words, never in times; in this order where a field's tiles are counted.
export const SOIL_WORDS = ['bare', 'growing over', ...CROP_STAGES] as const;
export type SoilWord = (typeof SOIL_WORDS)[number];
export const soilWord = (plot: Plot): SoilWord =>
  plot.crop ? stageOf(plot.crop) : growingOver(plot.bareFor) ? 'growing over' : 'bare';
/** How many tiles are in each state, for those that some are in. */
export const countWords = (words: SoilWord[]): Partial<Record<SoilWord, number>> =>
  Object.fromEntries(SOIL_WORDS.filter((w) => words.includes(w)).map((w) => [w, words.filter((x) => x === w).length]));
// What a CLI from before a stage had a word of its own is sent for it (town-3fb.12).
const WORDS_BEFORE: Partial<Record<SoilWord, SoilWord>> = { sprouting: 'sown', 'tall and green': 'growing', 'turning gold': 'growing' };
/** A field as a CLI is sent it that knows only the stages sown, growing and ripe; any other thing as it is. */
export function inWordsBefore<T extends { states?: Partial<Record<SoilWord, number>>; plots?: Array<{ state: SoilWord }> }>(thing: T): T {
  if (!thing.plots) return thing;
  const plots = thing.plots.map((p) => ({ ...p, state: WORDS_BEFORE[p.state] ?? p.state }));
  return { ...thing, plots, states: countWords(plots.map((p) => p.state)) };
}
export const isBare = (plot: Plot) => !plot.crop;
export const isRipe = (plot: Plot) => !!plot.crop && stageOf(plot.crop) === 'ripe';

/** Game time passing: bare soil returns to grass, crops ripen and then stay ripe. */
export function tickSoil(soil: Soil, dt: number) {
  for (const plot of soil.values()) {
    if (plot.crop) {
      plot.crop.age = Math.min(CROPS[plot.crop.kind].ripensMs, plot.crop.age + dt);
    } else {
      plot.bareFor = (plot.bareFor ?? SOIL_LASTS_MS) - dt;
      if (plot.bareFor <= 0) soil.delete(plot.id);
    }
  }
}

/** What a host can set a tile to (`testing:setSoil`). */
export const soilStateValidator = v.union(
  v.literal('none'),
  v.literal('bare'),
  v.literal('sown'),
  v.literal('sprouting'),
  v.literal('growing'),
  v.literal('tall and green'),
  v.literal('turning gold'),
  v.literal('ripe'),
);

/** A tile as a host sets it; undefined: no soil. */
export function plotIn(x: number, y: number, state: 'none' | 'bare' | CropStage, kind: string): Plot | undefined {
  if (state === 'none') return undefined;
  if (state === 'bare') return barePlot(x, y);
  const { stages, ripensMs } = CROPS[kind];
  return sownPlot(x, y, kind, stages.find((s) => s.word === state)!.from * ripensMs);
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

const BESIDE = [[0, -1], [-1, 0], [1, 0], [0, 1]];
/** The tilled tiles that touch a tile side by side, whatever is on them. */
const touching = (soil: Soil, { x, y }: { x: number; y: number }): Plot[] =>
  BESIDE.map(([dx, dy]) => soil.get(plotId(x + dx, y + dy))).filter((p): p is Plot => !!p);

/** What reaping a tile would give, as the soil is now. */
export const yieldOf = (soil: Soil, plot: Plot) => CROPS[plot.crop!.kind].yields(touching(soil, plot).length);

// Its id is that of its northernmost tile, of those the westernmost.
// To a player a field is the tiles of it they see (fieldsInView), and so is its id.
export type Field = { id: string; plots: Plot[] };

/** The fields: tilled tiles that touch side by side, not corner to corner. */
export function fieldsOf(soil: Soil): Field[] {
  const seen = new Set<string>();
  const fields: Field[] = [];
  for (const first of [...soil.values()].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (seen.has(first.id)) continue;
    seen.add(first.id);
    const plots = [first];
    for (const plot of plots) {
      for (const next of touching(soil, plot)) {
        if (!seen.has(next.id)) {
          seen.add(next.id);
          plots.push(next);
        }
      }
    }
    fields.push({ id: first.id, plots });
  }
  return fields;
}

type Viewer = { position: Point; inside?: string };
const distanceTo = (from: Point, p: Plot) => Math.hypot(p.x - from.x, p.y - from.y);

/**
 * The fields a player can see. Soil lies flat, so it is seen from as far as a stack, and a larger
 * field from further. A long field reaches out of view, and nothing out of view is told: what they
 * see is put together from the tiles within sight alone, its id included, and two ends of a field
 * joined out of sight are two fields to them. There is none in a room.
 */
export function fieldsInView(soil: Soil, who: Viewer): Field[] {
  if (who.inside) return [];
  const seen = fieldsOf(soil).flatMap(({ plots }) => {
    const range = sightRange(0, plots.length);
    return plots.filter((p) => distanceTo(who.position, p) <= range);
  });
  return fieldsOf(new Map(seen.map((p) => [p.id, p])));
}

/** Whether a ripe crop of a kind is in a player's view. */
export const seesRipe = (soil: Soil, who: Viewer, kind: string) => {
  const ripe = (p: Plot) => p.crop?.kind === kind && isRipe(p);
  // Asked every tick of a wait (town-ryd.3): the fields are worked out only when something ripe is
  // as near as it could be seen from, were all the soil in the town one field.
  const furthest = sightRange(0, soil.size);
  return [...soil.values()].some((p) => ripe(p) && distanceTo(who.position, p) <= furthest) && fieldsInView(soil, who).some((f) => f.plots.some(ripe));
};

// ---------------------------------------------------------------------------
// Tilling
// ---------------------------------------------------------------------------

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
  | { reason: 'taken'; by: string };

/** Why a tile can't be tilled now, or undefined when it can. `others`: every player but the tiller. */
export function tillProblem(
  map: MapLike,
  soil: Soil,
  stacks: Map<string, Stack>,
  others: Iterable<{ id: string; tilling?: Tilling }>,
  x: number,
  y: number,
): TillProblem | undefined {
  if (soil.has(plotId(x, y))) return { reason: 'soil' };
  const ground = groundProblem(map, x, y);
  if (ground) return ground;
  const stack = stacks.get(stackId(x, y));
  if (stack) return { reason: 'stack', stack };
  const tiller = [...others].find((p) => p.tilling?.x === x && p.tilling.y === y);
  return tiller && { reason: 'taken', by: tiller.id };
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

type Farmer = Viewer & { carrying?: Carrying };

/** The soil within a player's reach (their tile and the 8 around it), nearest first, ties north first. */
export function soilInReach(soil: Soil, who: Viewer): Plot[] {
  if (who.inside) return [];
  const { x, y } = tileAt(who.position);
  const d = (p: Plot) => distanceTo(who.position, p);
  return [-1, 0, 1]
    .flatMap((dy) => [-1, 0, 1].map((dx) => soil.get(plotId(x + dx, y + dy))))
    .filter((p): p is Plot => !!p)
    .sort((a, b) => d(a) - d(b) || a.y - b.y || a.x - b.x);
}

export type SowPlan =
  | { ok: true; plot: Plot; gives?: undefined }
  // Why not: something in the arms; no bare soil in reach.
  | { ok: false; reason: 'armsFull'; holding: Carrying }
  | { ok: false; reason: 'none' };

/** The tile to sow next, as the soil is now. */
export function planSow(soil: Soil, who: Farmer): SowPlan {
  if (who.carrying) return { ok: false, reason: 'armsFull', holding: who.carrying };
  const plot = soilInReach(soil, who).find(isBare);
  return plot ? { ok: true, plot } : { ok: false, reason: 'none' };
}

export type ReapPlan =
  | { ok: true; plot: Plot; holding: Carrying; gives: number }
  // Why not: nothing ripe in reach; the arms hold another kind; there is no room in them at all, or
  // not for all that the next tile gives (a tile is reaped whole or not at all).
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'otherKind' | 'full' | 'noRoom'; holding: Carrying };

/** The tile to reap next, as the soil and the arms are now. */
export function planReap(soil: Soil, who: Farmer): ReapPlan {
  const holding = who.carrying;
  const ripe = soilInReach(soil, who).filter(isRipe);
  if (!ripe.length) return { ok: false, reason: 'none' };
  const plot = holding ? ripe.find((p) => p.crop!.kind === holding.kind) : ripe[0];
  if (!plot) return { ok: false, reason: 'otherKind', holding: holding! };
  const { kind } = plot.crop!;
  const held = holding?.count ?? 0;
  if (holding && held >= stackLimit(kind)) return { ok: false, reason: 'full', holding };
  const gives = yieldOf(soil, plot);
  if (holding && held + gives > stackLimit(kind)) return { ok: false, reason: 'noRoom', holding };
  return { ok: true, plot, holding: { kind, count: held + gives }, gives };
}

// Why farm work ended: done (the tile; or no such tile left in reach), the arms too full for it,
// or cut short by something else. `spoiled`: the tile being tilled can't be soil any more.
export type CutShort = 'moved' | 'stopped' | 'talking' | 'fainted' | 'asleep' | 'died';
export type FarmEndReason = 'done' | 'armsFull' | 'spoiled' | CutShort;

/**
 * Works through the tiles within reach for `dt` of game time, choosing each from the soil as it is
 * then: another player may have had one in between (town-ryd.3). Returns why it is over, or
 * undefined while it goes on.
 */
export function workSoil(soil: Soil, who: Farmer & { farming: Farming }, dt: number): FarmEndReason | undefined {
  const work = who.farming;
  for (let time = dt; ; ) {
    const plan = work.doing === 'planting' ? planSow(soil, who) : planReap(soil, who);
    if (!plan.ok) return plan.reason === 'none' ? 'done' : 'armsFull';
    if (time < work.left) {
      work.left -= time;
      return undefined;
    }
    time -= work.left;
    const { x, y, id } = plan.plot;
    if (plan.gives !== undefined) {
      soil.set(id, barePlot(x, y));
      who.carrying = plan.holding;
      work.crop = plan.holding.kind;
      work.gained = (work.gained ?? 0) + plan.gives;
      work.left = workTime(REAP_MS, work);
    } else {
      soil.set(id, sownPlot(x, y, work.crop!));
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
  spoiled: "That tile can't be tilled any more.",
};
const tiles = (n: number) => (n === 0 ? 'no tiles' : n === 1 ? '1 tile' : `${n} tiles`);

export const tilledText = (reason: FarmEndReason) =>
  reason === 'done' ? 'You tilled the soil.' : `You didn't finish tilling, and no soil was made. ${WHY[reason]}`;

/** How long a crop takes, told as it is sown (town-vbl): nobody need stand by it. */
const ripensText = (crop: string) => `${crop[0].toUpperCase()}${crop.slice(1)} ripens in about ${Math.round(CROPS[crop].ripensMs / DAY_MS)} town days.`;
export const plantedText = (crop: string, done: number, reason: FarmEndReason) =>
  `You sowed ${tiles(done)}. ${done ? `${ripensText(crop)} ` : ''}${reason === 'done' ? 'No bare soil is left within reach.' : WHY[reason]}`;

export const harvestedText = (done: number, gained: number, crop: string, reason: FarmEndReason) =>
  `You harvested ${tiles(done)}${done ? `: ${gained} ${crop}` : ''}. ${reason === 'done' ? `No ripe ${crop} is left within reach.` : reason === 'armsFull' ? 'Your arms have no room for more.' : WHY[reason]}`;
