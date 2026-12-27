import { Value, getDocumentSize } from 'convex/values';
import type { TableNames } from '../_generated/dataModel';
import type { DatabaseWriter } from '../_generated/server';

// How much one mutation deletes. The backend we pin allows a transaction 4,096 index ranges, 32,000 documents and
// 16 MiB read, 16,000 documents and 16 MiB written, and 1 s of its own time (crates/common/src/knobs.rs in
// get-convex/convex-backend at the commit in docker-compose.yml). `db.delete` reads the row again, by its id. So a
// row deleted takes an index range and twice its size of what may be read, and nothing of the bytes written: the
// ranges are what limits small rows, and the bytes read large ones, such as memories' embeddings (9 KB each).

/** Rows: three quarters of the ranges, which takes about half a second in all and leaves some for the caller. */
export const DELETE_MAX_ROWS = 3_000;
/** Bytes of rows, after which no more are taken. Read twice, with a last row of 1 MiB (the most one can be): 14 MiB. */
export const DELETE_MAX_BYTES = 6 * 2 ** 20;

/**
 * Deletes the oldest rows of a table, as many as one mutation may: those made from `from` on, and before `before`.
 * Gives when the last of them was made, which is where to go on `from` (the rows deleted are still passed over, one by
 * one, by a query that starts before them), or undefined if there was none left.
 */
export async function deleteBatch(db: DatabaseWriter, table: TableNames, { from = 0, before = Infinity }: { from?: number; before?: number }): Promise<number | undefined> {
  let [rows, bytes, last] = [0, 0, undefined as number | undefined];
  for await (const row of db.query(table).withIndex('by_creation_time', (q) => q.gte('_creationTime', from).lt('_creationTime', before))) {
    await db.delete(row._id);
    last = row._creationTime;
    rows += 1;
    bytes += getDocumentSize(row as Record<string, Value>);
    if (rows >= DELETE_MAX_ROWS || bytes >= DELETE_MAX_BYTES) break;
  }
  return last;
}
