import { getDocumentSize } from 'convex/values';
import { deleteBatch } from './deleteBatch';
import { memoryDb } from './memoryDb.forTests';

const MIB = 2 ** 20;
// What the backend we pin allows one transaction, and one document (crates/common/src/knobs.rs).
const LIMITS = { ranges: 4096, rowsRead: 32_000, bytesRead: 16 * MIB, rowsWritten: 16_000 };
const LARGEST_ROW = MIB;

/** A database that refuses what the backend would in one transaction. A delete reads the row again, by its id. */
function oneTransaction(db: any) {
  const used = { ranges: 0, rowsRead: 0, bytesRead: 0, rowsWritten: 0 };
  const use = (more: Partial<typeof used>) => {
    for (const [k, n] of Object.entries(more) as Array<[keyof typeof used, number]>) {
      used[k] += n;
      if (used[k] > LIMITS[k]) throw new Error(`Too many ${k}: ${used[k]}`);
    }
  };
  const read = (row: any) => use({ rowsRead: 1, bytesRead: getDocumentSize(row) });
  const query = (table: string) => ({
    withIndex: (index: string, range: any) => ({
      async *[Symbol.asyncIterator]() {
        use({ ranges: 1 });
        for await (const row of db.query(table).withIndex(index, range)) {
          read(row);
          yield row;
        }
      },
    }),
  });
  const remove = async (id: string) => {
    use({ ranges: 1, rowsWritten: 1 });
    read(await db.get(id));
    await db.delete(id);
  };
  return { db: { query, delete: remove } as any, used };
}

const filled = (bytes: number) => ({ text: 'x'.repeat(bytes) });
/** A row as large as a document can be. */
const largest = () => filled(LARGEST_ROW - getDocumentSize({ _id: 'gameEvents:1', _creationTime: 1, ...filled(0) }) - 8);

test.each([
  ['as large as a row can be', 20, largest],
  // The last one of a batch goes over what the batch is to take by the most it can.
  ['small ones and then the largest', 40, (i: number) => (i % 2 ? largest() : filled(1000))],
  ['the size of a memory with its embedding', 1500, () => ({ embedding: Array.from({ length: 1024 }, () => 0.5) })],
  ['small', 4200, () => ({ at: 1 })],
])('rows %s are deleted within what one mutation may do, until none is left', async (_, count, row) => {
  const { db, rows } = memoryDb();
  for (let i = 0; i < count; i++) await db.insert('gameEvents', { _creationTime: i, ...row(i) });
  let [from, batches] = [undefined as number | undefined, 0];
  do {
    const { db: limited } = oneTransaction(db);
    from = await deleteBatch(limited, 'gameEvents', { from });
    batches += 1;
  } while (from !== undefined);
  expect(rows('gameEvents')).toEqual([]);
  // The last finds nothing; and the others take a good part of what they may.
  expect(batches - 1).toBeLessThanOrEqual(Math.ceil(count / 100) + 3);
}, 60_000);

test('only the rows of the time asked for go', async () => {
  const { db, rows } = memoryDb();
  for (let i = 0; i < 6; i++) await db.insert('gameEvents', { _creationTime: i });
  expect(await deleteBatch(db as any, 'gameEvents', { from: 1, before: 4 })).toBe(3);
  expect(rows('gameEvents').map((r) => r._creationTime)).toEqual([0, 4, 5]);
  expect(await deleteBatch(db as any, 'gameEvents', { from: 3, before: 4 })).toBeUndefined();
});
