// A cell of tilled soil (town-ryd.2), and the crop in it (town-ryd.3): the crops there are, the states a cell can be in, and
// every way from one to the next, all of them here. A state is never changed in place: each move answers with the next
// one. `undefined` is no soil at all: the cell is grass again. All of it runs on game time, so it stands still while
// the town is stopped.
//
//   (grass) --till--> bare --sow--> sown --water--> growing --> ripe --reap--> fallow --sow--> sown
//                      |             |               |   ^                       |
//                      v             |               v   | water                 v
//                   (grass)          +---withers---- dry-+                    (grass)
//                                         |
//                                         v
//                                        bare
//
// `bare` has grown nothing, or what grew there withered; `fallow` has been reaped, and lasts longer (town-8lk.13).
//
// A crop grows only while it is watered (town-8lk.11): it waits, newly sown, for its first watering, and where it is
// whenever one has run out, and withers if it waits too long.
//
// Who a cell belongs to, and what a field is, is in fields.ts; the work done on them in farming.ts.

import { Infer, v } from 'convex/values';
import { DAY_MS } from './clock';

// The numbers below, and those in CROPS, are placeholders for the playtest to tune (town-ryd.9).
/** Game time until soil with nothing in it is grass again: never planted, and after a crop. */
export const SOIL_LASTS_MS = DAY_MS;
export const FALLOW_LASTS_MS = 7 * DAY_MS;
/** How much of it is left when that starts to show. */
export const GROWING_OVER_MS = DAY_MS / 3;

// What crops look like as they grow (town-3fb.12), in an order that has each crop's in theirs.
export const CROP_STAGES = ['sown', 'sprouting', 'growing', 'tall and green', 'turning gold', 'spreading', 'bushy', 'in flower', 'ripe'] as const;
export type CropStage = (typeof CROP_STAGES)[number];
export type CropDef = {
  /** What players may call it. */
  names: string[];
  /** Game time from sowing to ripe, of being watered. */
  ripensMs: number;
  /** Game time a watering lasts; one before it has run out starts it afresh. */
  waterLastsMs: number;
  /** Game time it waits for water before it withers. */
  withersMs: number;
  /** The stages in order, from `sown` to `ripe`, each from this share of the way to ripe. */
  stages: ReadonlyArray<{ word: CropStage; from: number }>;
  /** How many a cell gives, by how many cells of its field touch it side by side (0 to 4). */
  yields: (touching: number) => number;
};
/** The more of its field is round a cell, the more it gives: 1 to 3. */
const besideEachOther = (touching: number) => (touching >= 4 ? 3 : touching >= 2 ? 2 : 1);
// Every crop. A new crop is a row here; it is reaped as a stack of the same kind, so what fits in
// the arms is its row in STACK_KINDS.
export const CROPS: Record<string, CropDef> = {
  wheat: {
    names: ['wheat'],
    ripensMs: 7 * DAY_MS,
    waterLastsMs: 2 * DAY_MS,
    withersMs: 7 * DAY_MS,
    stages: [
      { word: 'sown', from: 0 },
      { word: 'sprouting', from: 0.1 },
      { word: 'growing', from: 0.35 },
      { word: 'tall and green', from: 0.6 },
      { word: 'turning gold', from: 0.85 },
      { word: 'ripe', from: 1 },
    ],
    yields: besideEachOther,
  },
  // Quick, and in little need of water (town-eno.9).
  potato: {
    names: ['potato', 'potatoes'],
    ripensMs: 4 * DAY_MS,
    waterLastsMs: 4 * DAY_MS,
    withersMs: 7 * DAY_MS,
    stages: [
      { word: 'sown', from: 0 },
      { word: 'sprouting', from: 0.1 },
      { word: 'growing', from: 0.35 },
      { word: 'bushy', from: 0.6 },
      { word: 'in flower', from: 0.85 },
      { word: 'ripe', from: 1 },
    ],
    yields: () => 2,
  },
  // Slow, and watered every day (town-eno.9): it gives the most of all from one sowing (the owner, 30 Dec 2026).
  pumpkin: {
    names: ['pumpkin', 'pumpkins'],
    ripensMs: 10 * DAY_MS,
    waterLastsMs: DAY_MS,
    withersMs: 7 * DAY_MS,
    stages: [
      { word: 'sown', from: 0 },
      { word: 'sprouting', from: 0.1 },
      { word: 'spreading', from: 0.4 },
      { word: 'in flower', from: 0.75 },
      { word: 'ripe', from: 1 },
    ],
    yields: () => 5,
  },
  // As wheat in all that it takes and gives (town-0jt.7). A trial number each.
  beans: {
    names: ['beans', 'bean'],
    ripensMs: 7 * DAY_MS,
    waterLastsMs: 2 * DAY_MS,
    withersMs: 7 * DAY_MS,
    stages: [
      { word: 'sown', from: 0 },
      { word: 'sprouting', from: 0.1 },
      { word: 'growing', from: 0.35 },
      { word: 'bushy', from: 0.6 },
      { word: 'in flower', from: 0.85 },
      { word: 'ripe', from: 1 },
    ],
    yields: besideEachOther,
  },
  cabbage: {
    names: ['cabbage', 'cabbages'],
    ripensMs: 6 * DAY_MS,
    waterLastsMs: 2 * DAY_MS,
    withersMs: 7 * DAY_MS,
    stages: [
      { word: 'sown', from: 0 },
      { word: 'sprouting', from: 0.1 },
      { word: 'growing', from: 0.35 },
      { word: 'bushy', from: 0.7 },
      { word: 'ripe', from: 1 },
    ],
    yields: () => 2,
  },
};

// ---------------------------------------------------------------------------
// The states of a cell, and the moves between them
// ---------------------------------------------------------------------------

// Who did something to the soil: the character (a player's `human`), and their name, for when they are not in the town
// (as on a debt).
export const whoValidator = v.object({ character: v.string(), name: v.string() });
export type Who = Infer<typeof whoValidator>;

const cellValidator = v.union(
  // Nothing in it, never planted or after a crop. `left`: game time until it is grass.
  v.object({ is: v.literal('bare'), left: v.number() }),
  v.object({ is: v.literal('fallow'), left: v.number() }),
  // It waits for its first watering. Here and below, `left`: game time until it withers.
  v.object({ is: v.literal('sown'), crop: v.string(), left: v.number() }),
  // `age`: the game time it has grown for; `water`: how much is left of its watering; `by`: who watered it last (absent: a host).
  v.object({ is: v.literal('growing'), crop: v.string(), age: v.number(), water: v.number(), by: v.optional(whoValidator) }),
  // Its watering has run out, and it waits at the age it has.
  v.object({ is: v.literal('dry'), crop: v.string(), age: v.number(), left: v.number(), by: v.optional(whoValidator) }),
  // It waits to be reaped, for as long as it takes.
  v.object({ is: v.literal('ripe'), crop: v.string() }),
);
export type Cell = Infer<typeof cellValidator>;

type Empty = Extract<Cell, { is: 'bare' | 'fallow' }>;
export type Planted = Exclude<Cell, Empty>;
/** Whether nothing grows in a cell, so that it can be sown. */
export const isBare = (cell: Cell): cell is Empty => cell.is === 'bare' || cell.is === 'fallow';

export const tilled = (): Cell => ({ is: 'bare', left: SOIL_LASTS_MS });
export const sow = (crop: string): Cell => ({ is: 'sown', crop, left: CROPS[crop].withersMs });
export const reap = (): Cell => ({ is: 'fallow', left: FALLOW_LASTS_MS });
const wither = (): Cell => tilled();
/** A crop that is watered; one with nothing growing in it stays as it is. */
export function water(cell: Cell, by?: Who): Cell {
  if (isBare(cell) || cell.is === 'ripe') return cell;
  return { is: 'growing', crop: cell.crop, age: cell.is === 'sown' ? 0 : cell.age, water: CROPS[cell.crop].waterLastsMs, ...(by ? { by } : {}) };
}

/** A cell after `dt` of game time, through as many states as that takes; undefined: it is grass. */
export function pass(cell: Cell, dt: number): Cell | undefined {
  switch (cell.is) {
    case 'bare':
    case 'fallow':
      return dt < cell.left ? { ...cell, left: cell.left - dt } : undefined;
    case 'sown':
    case 'dry':
      return dt < cell.left ? { ...cell, left: cell.left - dt } : pass(wither(), dt - cell.left);
    case 'growing': {
      const { crop, age, by } = cell;
      const { ripensMs, withersMs } = CROPS[crop];
      if (age + Math.min(dt, cell.water) >= ripensMs) return { is: 'ripe', crop };
      if (dt < cell.water) return { ...cell, age: age + dt, water: cell.water - dt };
      return pass({ is: 'dry', crop, age: age + cell.water, left: withersMs, ...(by ? { by } : {}) }, dt - cell.water);
    }
    case 'ripe':
      return cell;
    default: {
      const never: never = cell;
      throw new Error(`No such soil: ${JSON.stringify(never)}`);
    }
  }
}

/** Whether a crop waits for water. */
export const waits = (cell: Cell) => cell.is === 'sown' || cell.is === 'dry';
// A town hour: longer than it takes to water a large field.
const SOON_MS = DAY_MS / 24;
/** Whether a crop waits for water, and withers within a town hour if it gets none. */
export const withersSoon = (cell: Cell) => (cell.is === 'sown' || cell.is === 'dry') && cell.left < SOON_MS;
/** A watering runs low, and the cell can be watered again, once this share of it is left: before that a new one would waste more. */
const LOW_SHARE = 1 / 5;
/** Whether a cell is to be watered: it waits, or its watering runs low; and by how much is left, which first. */
export function thirst(cell: Cell): number | undefined {
  if (waits(cell)) return 0;
  return cell.is === 'growing' && cell.water <= CROPS[cell.crop].waterLastsMs * LOW_SHARE ? cell.water : undefined;
}

/** The crop in a cell, if any. */
export const cropOf = (cell: Cell): string | undefined => (isBare(cell) ? undefined : cell.crop);
/** Whether bare soil is close to returning to grass. */
export const growingOver = (cell: Cell) => isBare(cell) && cell.left <= GROWING_OVER_MS;

/** The stage a crop is at, as a word. */
export function stageOf(cell: Planted): CropStage {
  const { stages, ripensMs } = CROPS[cell.crop];
  if (cell.is === 'ripe') return stages[stages.length - 1].word;
  if (cell.is === 'sown') return stages[0].word;
  return [...stages].reverse().find((s) => cell.age >= s.from * ripensMs)!.word;
}

// ---------------------------------------------------------------------------
// In words
// ---------------------------------------------------------------------------

// A cell's state in words, never in times; in this order where a field's cells are counted.
export const SOIL_WORDS = ['bare', 'growing over', ...CROP_STAGES] as const;
export type SoilWord = (typeof SOIL_WORDS)[number];
export const soilWord = (cell: Cell): SoilWord => (!isBare(cell) ? stageOf(cell) : growingOver(cell) ? 'growing over' : 'bare');
/** How many cells are in each state, for those that some are in. */
export const countWords = (words: SoilWord[]): Partial<Record<SoilWord, number>> =>
  Object.fromEntries(SOIL_WORDS.filter((w) => words.includes(w)).map((w) => [w, words.filter((x) => x === w).length]));
// What a CLI is sent for a word it does not know: from before the crops after wheat (town-eno.9), and from before every
// stage had a word (town-3fb.12), when there were sown, growing and ripe.
type InTheirWords = Partial<Record<SoilWord, SoilWord>>;
export const BEFORE_FIELDS: InTheirWords = { spreading: 'growing', bushy: 'growing', 'in flower': 'growing' };
export const BEFORE_STAGES: InTheirWords = { ...BEFORE_FIELDS, sprouting: 'sown', 'tall and green': 'growing', 'turning gold': 'growing' };
/** A field in the words that a CLI knows. */
export function inWordsBefore<T extends { states?: Partial<Record<SoilWord, number>>; plots?: Array<{ state: SoilWord }> }>(thing: T, words: InTheirWords): T {
  if (!thing.plots) return thing;
  const plots = thing.plots.map((p) => ({ ...p, state: words[p.state] ?? p.state }));
  return { ...thing, plots, states: countWords(plots.map((p) => p.state)) };
}

// ---------------------------------------------------------------------------
// As it is kept
// ---------------------------------------------------------------------------

/** Who soil belongs to, who keeps it while away and through death. */
export type Owner = Who;

export const plotValidator = v.object({
  id: v.string(),
  x: v.number(),
  y: v.number(),
  // Absent: nobody's (`nobodys`).
  owner: v.optional(whoValidator),
  cell: cellValidator,
});
/** One cell of tilled soil: where, whose, and its state. `cell` is replaced as it moves on; the owner never changes. */
export type Plot = Omit<Infer<typeof plotValidator>, 'owner'> & { readonly owner?: Owner };
// Soil saved before it belonged to anyone (town-8lk.9): only an old world document has any (aiTown/schema.ts).
const ownerlessValidator = v.object({
  id: v.string(),
  x: v.number(),
  y: v.number(),
  bareFor: v.optional(v.number()),
  crop: v.optional(v.object({ kind: v.string(), age: v.number() })),
});
export const savedPlotValidator = v.union(plotValidator, ownerlessValidator);

export const plotId = (x: number, y: number) => `soil:${x},${y}`;
export const plotOf = (x: number, y: number, cell: Cell, owner?: Owner): Plot => ({ id: plotId(x, y), x, y, ...(owner ? { owner } : {}), cell });
/** Soil whose owner is no more: bare, nobody's, and grass in time. Nobody can plant there, and it keeps nobody away. */
export const nobodys = (x: number, y: number): Plot => plotOf(x, y, tilled());

/** What a host can set a cell to (`testing:setSoil`). */
export const soilStateValidator = v.union(
  v.literal('none'),
  v.literal('bare'),
  v.literal('sown'),
  v.literal('sprouting'),
  v.literal('growing'),
  v.literal('tall and green'),
  v.literal('turning gold'),
  v.literal('spreading'),
  v.literal('bushy'),
  v.literal('in flower'),
  v.literal('ripe'),
);

/**
 * A cell as a host sets it; undefined: no soil. `watered`: just now, by nobody; without it, it waits. Not given: a crop
 * is watered, and one newly sown is not.
 */
export function cellIn(state: Infer<typeof soilStateValidator>, crop: string, watered = state !== 'sown'): Cell | undefined {
  if (state === 'none') return undefined;
  if (state === 'bare') return tilled();
  if (state === 'ripe') return { is: 'ripe', crop };
  const { stages, ripensMs, withersMs } = CROPS[crop];
  const stage = stages.find((s) => s.word === state);
  if (!stage) throw new Error(`No ${crop} is ever ${state}. Its stages: ${stages.map((s) => s.word).join(', ')}`);
  const dry: Cell = state === 'sown' ? sow(crop) : { is: 'dry', crop, age: stage.from * ripensMs, left: withersMs };
  return watered ? water(dry) : dry;
}
