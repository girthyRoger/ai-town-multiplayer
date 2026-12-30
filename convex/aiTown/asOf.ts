// What players put down, sell or till is saved in tables of its own (placed.ts, stored.ts, counters.ts, soilBlocks.ts), a row saying how things stood
// as of a moment of the town's clock. No row is written because time went by: whoever reads one passes the time since
// (`rowsNow`), with the very rules that run on it each tick, and so comes to what the engine has in memory.
//
// The engine writes a row when what it has is no longer what the saved row comes to (`changedRows`). It compares, and
// nothing is marked as changed, so no rule can forget to; and when a host moves the clock without the time
// passing (`testing:setClock`, `startDay`, `startOver`), the rows no longer come to what there is, and are written afresh.
//
// The soil's rows are as of its own time (`soilTime`, clock.ts), which stands still while the ground is frozen, as nothing in it changes then.
//
// Pure: the engine, the player API and the page all read rows through here. The database is in rows.ts.

import { v } from 'convex/values';
import { Clock, soilTime } from './clock';
import { CounterRow, Shelves, counterFields, loadShelves, passedShelf } from './shelves';
import { Soil } from './fields';
import { Placed, PlacedRow, passRow, placedFields, unpack } from './placed';
import { pass } from './soil';
import { SoilBlock, soilBlockFields } from './soilBlocks';
import { StoredRow, storedFields, storesOfRows } from './stored';
import { Store, loadStores, tickStores } from './stores';
import type { ThingState } from './things';

/** All the rows of a world, as they are saved. */
export type Rows = { placed: PlacedRow[]; soil: SoilBlock[]; stored: StoredRow[]; counters: CounterRow[] };
export const rowsValidators = { placed: v.array(v.object(placedFields)), soil: v.array(v.object(soilBlockFields)), stored: v.array(v.object(storedFields)), counters: v.array(v.object(counterFields)) };

type Changes<Row> = { put: Row[]; gone: string[] };
/** What a step changed of them: the rows to write, and those that are no more, by what they are known by. */
export type ChangedRows = { placed?: Changes<PlacedRow>; soil?: Changes<SoilBlock>; stored?: Changes<StoredRow>; counters?: Changes<CounterRow> };
export const changedRowsValidators = {
  placed: v.optional(v.object({ put: rowsValidators.placed, gone: v.array(v.string()) })),
  soil: v.optional(v.object({ put: rowsValidators.soil, gone: v.array(v.string()) })),
  stored: v.optional(v.object({ put: rowsValidators.stored, gone: v.array(v.string()) })),
  counters: v.optional(v.object({ put: rowsValidators.counters, gone: v.array(v.string()) })),
};

// ---------------------------------------------------------------------------
// Time passing over a row
// ---------------------------------------------------------------------------

/** A thing after `dt` of game time in which nothing happened to it; less than none counts as none. */
export const passedPlaced = (row: PlacedRow, dt: number): PlacedRow => passRow(row, Math.max(0, dt));

/** Goods after `dt` of game time in which nobody touched them: what has spoiled by then is gone, and noted. */
export function passedStored({ id, part, asOf, ...goods }: StoredRow, dt: number): StoredRow {
  const ms = Math.max(0, dt);
  const stores = loadStores([goods]);
  tickStores(stores, ms);
  const [later] = stores.values();
  return { id, part, asOf: asOf + ms, ...later };
}

/** What someone has on a counter after `dt` of game time in which nobody dealt with it, likewise. */
export const passedCounter = (row: CounterRow, dt: number): CounterRow => ({ ...passedShelf(row, dt), asOf: row.asOf + Math.max(0, dt) });

/** Soil after `dt` of game time in which nobody worked it: cells that are grass by then are left out. */
export function passedBlock({ block, plots, asOf }: SoilBlock, dt: number): SoilBlock {
  const ms = Math.max(0, dt);
  const later = plots.flatMap((plot) => {
    const cell = pass(plot.cell, ms);
    return cell ? [{ ...plot, cell }] : [];
  });
  return { block, plots: later, asOf: asOf + ms };
}

/** What the rows come to now, as the rules work on it: the soil, what is placed, taken apart (`unpack`), and what is stored in it. */
export function rowsNow({ placed = [], soil = [], stored = [], counters = [] }: Partial<Rows>, clock: Clock | undefined): { soil: Soil; placed: Map<string, Placed>; states: ThingState[]; stores: Store[]; counters: Shelves } {
  const now = clock?.time ?? 0;
  return {
    soil: Soil.of(soil.flatMap((b) => passedBlock(b, soilTime(clock) - b.asOf).plots)),
    ...unpack(placed.map((r) => passedPlaced(r, now - r.asOf))),
    stores: storesOfRows(stored.map((r) => passedStored(r, now - r.asOf))),
    counters: loadShelves(counters.map((r) => passedCounter(r, now - r.asOf))),
  };
}

// ---------------------------------------------------------------------------
// Which rows to write
// ---------------------------------------------------------------------------

// Time counted in many ticks and all at once differ by the rounding of their sums. Of durations, and of nothing else,
// so little is no change.
const SAME_MS = 1;

/** A table of rows: how a row is known, how time passes over it, and which of its numbers are durations. */
export type Table<Row> = { keyOf: (row: Row) => string; passed: (row: Row, dt: number) => Row; durations: ReadonlySet<string> };
export const PLACED: Table<PlacedRow> = { keyOf: (r) => r.id, passed: passedPlaced, durations: new Set(['idleFor', 'burnsFor', 'age']) };
export const STORED: Table<StoredRow> = { keyOf: (r) => r.id, passed: passedStored, durations: new Set(['age']) };
export const COUNTERS: Table<CounterRow> = { keyOf: (r) => r.id, passed: passedCounter, durations: new Set(['age']) };
export const SOIL_BLOCKS: Table<SoilBlock> = { keyOf: (b) => b.block, passed: passedBlock, durations: new Set(['left', 'age', 'water']) };

function alike(a: unknown, b: unknown, durations: ReadonlySet<string>, field = ''): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return durations.has(field) && Math.abs(a - b) < SAME_MS;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return false;
  const [one, other] = [a as Record<string, unknown>, b as Record<string, unknown>];
  // A field that is undefined is none in the database.
  for (const key in one) if (!alike(one[key], other[key], durations, key)) return false;
  for (const key in other) if (other[key] !== undefined && one[key] === undefined) return false;
  return true;
}

/** Rows by what they are known by. */
export const byKey = <Row>({ keyOf }: Table<Row>, rows: Row[]) => new Map(rows.map((r) => [keyOf(r), r]));

/** Of the rows of a table as things are now, those that the saved ones no longer come to; and the saved ones that are no more. */
export function changedRows<Row extends { asOf: number }>({ passed, durations }: Table<Row>, saved: ReadonlyMap<string, Row>, now: ReadonlyMap<string, Row>): Changes<Row> {
  const isAsSaved = (key: string, row: Row) => {
    const was = saved.get(key);
    return !!was && alike({ ...passed(was, row.asOf - was.asOf), asOf: row.asOf }, row, durations);
  };
  return {
    put: [...now].flatMap(([key, row]) => (isAsSaved(key, row) ? [] : [row])),
    gone: [...saved.keys()].filter((key) => !now.has(key)),
  };
}
