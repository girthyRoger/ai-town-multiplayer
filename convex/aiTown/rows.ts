// The tables of what players put down and till (placed.ts, soilBlocks.ts), read and written. Only the engine writes
// them, in the same mutation as the world (Game.saveDiff), so that the rows and the clock they are read by agree.

import type { Id } from '../_generated/dataModel';
import type { DatabaseReader, MutationCtx } from '../_generated/server';
import type { ChangedRows, Rows } from './asOf';

type OfWorld = { _id: Id<'worlds'> };
type Stored = { _id: unknown; _creationTime: number; worldId: Id<'worlds'> };
const asRow = <Doc extends Stored>({ _id, _creationTime, worldId: _, ...row }: Doc) => row;

async function readRows(db: DatabaseReader, worldId: Id<'worlds'>): Promise<Rows> {
  const [placed, soil] = await Promise.all([
    db.query('placed').withIndex('worldId', (q) => q.eq('worldId', worldId)).collect(),
    db.query('soilBlocks').withIndex('worldId', (q) => q.eq('worldId', worldId)).collect(),
  ]);
  return { placed: placed.map(asRow), soil: soil.map(asRow) };
}

const read = new WeakMap<OfWorld, Promise<Rows>>();
/**
 * The rows of a world, as they are saved: `rowsNow` (asOf.ts) says what they come to. Read once for each world document
 * that was read, so once in a function of the player API, however often it asks.
 */
export function loadRows(db: DatabaseReader, world: OfWorld): Promise<Rows> {
  const rows = read.get(world) ?? readRows(db, world._id);
  read.set(world, rows);
  return rows;
}

export async function saveRows(db: MutationCtx['db'], worldId: Id<'worlds'>, { placed, soil }: ChangedRows) {
  const savedThing = (id: string) => db.query('placed').withIndex('worldId', (q) => q.eq('worldId', worldId).eq('id', id)).unique();
  const savedBlock = (block: string) => db.query('soilBlocks').withIndex('worldId', (q) => q.eq('worldId', worldId).eq('block', block)).unique();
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
  const gone = [...(placed?.gone ?? []).map(savedThing), ...(soil?.gone ?? []).map(savedBlock)];
  for (const saved of await Promise.all(gone)) if (saved) await db.delete(saved._id);
}
