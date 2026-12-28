// The tables of what players put down, keep in it and till (placed.ts, stored.ts, counters.ts, soilBlocks.ts), read and written. Only
// the engine writes them, in the same mutation as the world (Game.saveDiff), so that the rows and the clock they are read
// by agree.

import type { Id } from '../_generated/dataModel';
import type { DatabaseReader, MutationCtx } from '../_generated/server';
import type { ChangedRows, Rows } from './asOf';
import type { CounterRow } from './shelves';
import type { PlacedRow } from './placed';
import type { SoilBlock } from './soilBlocks';
import { StoredRow, storeOfRow } from './stored';

type OfWorld = { _id: Id<'worlds'> };
type Stored = { _id: unknown; _creationTime: number; worldId: Id<'worlds'> };
const asRow = <Doc extends Stored>({ _id, _creationTime, worldId: _, ...row }: Doc) => row;

/** Read once for each world document that was read, so once in a function of the player API, however often it asks. */
function once<Row>(readAll: (db: DatabaseReader, worldId: Id<'worlds'>) => Promise<Row[]>) {
  const read = new WeakMap<OfWorld, Promise<Row[]>>();
  return (db: DatabaseReader, world: OfWorld): Promise<Row[]> => {
    const rows = read.get(world) ?? readAll(db, world._id);
    read.set(world, rows);
    return rows;
  };
}

// The rows of a world, as they are saved: `rowsNow` (asOf.ts) says what they come to. Each table by itself, for a query
// that a page watches runs again whenever anything it has read is written.
export const loadPlaced = once<PlacedRow>(async (db, worldId) => (await db.query('placed').withIndex('worldId', (q) => q.eq('worldId', worldId)).collect()).map(asRow));
export const loadSoil = once<SoilBlock>(async (db, worldId) => (await db.query('soilBlocks').withIndex('worldId', (q) => q.eq('worldId', worldId)).collect()).map(asRow));
export const loadCounters = once<CounterRow>(async (db, worldId) => (await db.query('counters').withIndex('worldId', (q) => q.eq('worldId', worldId)).collect()).map(asRow));

/** What every request that is planned on the town needs of them: all but what is stored, which has no limit (`loadStored`). */
export async function loadRows(db: DatabaseReader, world: OfWorld): Promise<Omit<Rows, 'stored'>> {
  const [placed, soil, counters] = await Promise.all([loadPlaced(db, world), loadSoil(db, world), loadCounters(db, world)]);
  return { placed, soil, counters };
}

const storedIn = (db: DatabaseReader, worldId: Id<'worlds'>, store: string) =>
  db.query('stored').withIndex('worldId', (q) => q.eq('worldId', worldId).eq('store', store)).collect();

/** What is stored in what players put up: in one store, or, for the engine alone, in all of them. */
export async function loadStored(db: DatabaseReader, { _id: worldId }: OfWorld, store?: string): Promise<StoredRow[]> {
  const rows = store === undefined ? await db.query('stored').withIndex('worldId', (q) => q.eq('worldId', worldId)).collect() : await storedIn(db, worldId, store);
  return rows.map(asRow);
}

export async function saveRows(db: MutationCtx['db'], worldId: Id<'worlds'>, { placed, soil, stored, counters }: ChangedRows) {
  const savedThing = (id: string) => db.query('placed').withIndex('worldId', (q) => q.eq('worldId', worldId).eq('id', id)).unique();
  const savedBlock = (block: string) => db.query('soilBlocks').withIndex('worldId', (q) => q.eq('worldId', worldId).eq('block', block)).unique();
  const savedShelf = (id: string) => db.query('counters').withIndex('worldId', (q) => q.eq('worldId', worldId).eq('id', id)).unique();
  for (const row of placed?.put ?? []) {
    const saved = await savedThing(row.id);
    if (saved) await db.replace(saved._id, { worldId, ...row });
    else await db.insert('placed', { worldId, ...row });
  }
  for (const row of soil?.put ?? []) {
    const saved = await savedBlock(row.block);
    if (saved) await db.replace(saved._id, { worldId, ...row });
    else await db.insert('soilBlocks', { worldId, ...row });
  }
  for (const row of counters?.put ?? []) {
    const saved = await savedShelf(row.id);
    if (saved) await db.replace(saved._id, { worldId, ...row });
    else await db.insert('counters', { worldId, ...row });
  }
  const gone = [...(placed?.gone ?? []).map(savedThing), ...(counters?.gone ?? []).map(savedShelf), ...(soil?.gone ?? []).map(savedBlock)];
  for (const saved of await Promise.all(gone)) if (saved) await db.delete(saved._id);
  if (stored) await saveStored(db, worldId, stored);
}

/** A store at a time, with one look into the table for each: all of the rows of many go at once, and a mutation has only so many looks. */
async function saveStored(db: MutationCtx['db'], worldId: Id<'worlds'>, { put, gone }: NonNullable<ChangedRows['stored']>) {
  for (const store of new Set([...put.map((r) => r.store), ...gone.map(storeOfRow)])) {
    const saved = new Map((await storedIn(db, worldId, store)).map((doc) => [doc.id, doc._id]));
    for (const row of put.filter((r) => r.store === store)) {
      const was = saved.get(row.id);
      if (was) await db.replace(was, { worldId, ...row });
      else await db.insert('stored', { worldId, ...row });
    }
    for (const id of gone) if (saved.has(id)) await db.delete(saved.get(id)!);
  }
}
