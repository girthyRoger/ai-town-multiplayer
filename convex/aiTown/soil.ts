// A cell of tilled soil (town-ryd.2), and the crop in it (town-ryd.3): the crops there are, the states a cell can be in, and
// every way from one to the next, all of them here. A state is never changed in place: each move answers with the next
// one. `undefined` is no soil at all: the cell is grass again. All of it runs on game time, so it stands still while
// the town is stopped.
//
//   (grass) --till--> bare --sow--> growing --> ripe --reap--> bare
//                      |
//                      +--> (grass)
//
// Who a cell belongs to, and what a field is, is in fields.ts; the work done on them in farming.ts.

import { Infer, v } from 'convex/values';
import { DAY_MS } from './clock';

// The numbers below, and those in CROPS, are placeholders for the playtest to tune (town-ryd.9).
/** Game time until bare soil is grass again, and how much of it is left when that starts to show. */
export const SOIL_LASTS_MS = 30 * 60_000;
export const GROWING_OVER_MS = SOIL_LASTS_MS / 3;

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
  /** How many a cell gives, by how many cells of its field touch it side by side (0 to 4). */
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

// ---------------------------------------------------------------------------
// The states of a cell, and the moves between them
// ---------------------------------------------------------------------------

const cellValidator = v.union(
  // Nothing in it. `left`: game time until it is grass.
  v.object({ is: v.literal('bare'), left: v.number() }),
  // `age`: the game time it has grown for.
  v.object({ is: v.literal('growing'), crop: v.string(), age: v.number() }),
  // It waits to be reaped, for as long as it takes.
  v.object({ is: v.literal('ripe'), crop: v.string() }),
);
export type Cell = Infer<typeof cellValidator>;

export const tilled = (): Cell => ({ is: 'bare', left: SOIL_LASTS_MS });
export const sow = (crop: string): Cell => ({ is: 'growing', crop, age: 0 });
export const reap = (): Cell => tilled();

/** A cell after `dt` of game time; undefined: it is grass. */
export function pass(cell: Cell, dt: number): Cell | undefined {
  switch (cell.is) {
    case 'bare':
      return cell.left > dt ? { ...cell, left: cell.left - dt } : undefined;
    case 'growing': {
      const { crop } = cell;
      const age = cell.age + dt;
      return age < CROPS[crop].ripensMs ? { ...cell, age } : { is: 'ripe', crop };
    }
    case 'ripe':
      return cell;
    default: {
      const never: never = cell;
      throw new Error(`No such soil: ${JSON.stringify(never)}`);
    }
  }
}

/** The crop in a cell, if any. */
export const cropOf = (cell: Cell): string | undefined => (cell.is === 'bare' ? undefined : cell.crop);
/** Whether bare soil is close to returning to grass. */
export const growingOver = (cell: Cell) => cell.is === 'bare' && cell.left <= GROWING_OVER_MS;

/** The stage a crop is at, as a word. */
export function stageOf(cell: Exclude<Cell, { is: 'bare' }>): CropStage {
  const { stages, ripensMs } = CROPS[cell.crop];
  if (cell.is === 'ripe') return stages[stages.length - 1].word;
  return [...stages].reverse().find((s) => cell.age >= s.from * ripensMs)!.word;
}

// ---------------------------------------------------------------------------
// In words
// ---------------------------------------------------------------------------

// A cell's state in words, never in times; in this order where a field's cells are counted.
export const SOIL_WORDS = ['bare', 'growing over', ...CROP_STAGES] as const;
export type SoilWord = (typeof SOIL_WORDS)[number];
export const soilWord = (cell: Cell): SoilWord => (cell.is !== 'bare' ? stageOf(cell) : growingOver(cell) ? 'growing over' : 'bare');
/** How many cells are in each state, for those that some are in. */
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

// ---------------------------------------------------------------------------
// As it is kept
// ---------------------------------------------------------------------------

// Who soil belongs to: the character (a player's `human`), who keeps it while away and through death, and their
// name, for when they are not in the town (as on a debt).
const ownerValidator = v.object({ character: v.string(), name: v.string() });
export type Owner = Infer<typeof ownerValidator>;

const plotValidator = v.object({
  id: v.string(),
  x: v.number(),
  y: v.number(),
  // Absent: nobody's (`nobodys`).
  owner: v.optional(ownerValidator),
  cell: cellValidator,
});
/** One cell of tilled soil: where, whose, and its state. `cell` is replaced as it moves on; the owner never changes. */
export type Plot = Omit<Infer<typeof plotValidator>, 'owner'> & { readonly owner?: Owner };
// Soil saved before it belonged to anyone (town-8lk.9).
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
/** Soil as it was saved, to work with: a plot of its own, so what was read is left as it is. */
export const loadPlot = (saved: Infer<typeof savedPlotValidator>): Plot => ('cell' in saved ? { ...saved } : nobodys(saved.x, saved.y));

/** What a host can set a cell to (`testing:setSoil`). */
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

/** A cell as a host sets it; undefined: no soil. */
export function cellIn(state: Infer<typeof soilStateValidator>, crop: string): Cell | undefined {
  if (state === 'none') return undefined;
  if (state === 'bare') return tilled();
  if (state === 'ripe') return { is: 'ripe', crop };
  const { stages, ripensMs } = CROPS[crop];
  return { is: 'growing', crop, age: stages.find((s) => s.word === state)!.from * ripensMs };
}
