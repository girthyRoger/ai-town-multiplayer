// For tests only (not deployed, as its name has more than one dot): what one function of Convex reads and writes of the
// in-memory database, counted as Convex counts it for the limits that it has for each transaction.
import { getConvexSize } from 'convex/values';

const MiB = 1024 * 1024;
/** Of one transaction, but for the last two, which are of one document (docs.convex.dev/production/state/limits). */
export const LIMITS = { rowsRead: 32_000, bytesRead: 16 * MiB, ranges: 4_096, rowsWritten: 16_000, bytesWritten: 16 * MiB, largest: MiB, longest: 8_192 };
export type Counted = Record<keyof typeof LIMITS, number>;

const longestList = (value: unknown): number =>
  Array.isArray(value) ? Math.max(value.length, ...value.map(longestList)) : value && typeof value === 'object' ? Math.max(0, ...Object.values(value).map(longestList)) : 0;
// Absent fields are not saved.
const saved = (doc: unknown) => JSON.parse(JSON.stringify(doc));

/** The database, counting. `counts()`: since it was last asked for. */
export function countDb(db: any) {
  const none = (): Counted => ({ rowsRead: 0, bytesRead: 0, ranges: 0, rowsWritten: 0, bytesWritten: 0, largest: 0, longest: 0 });
  let now = none();
  const measure = (doc: unknown) => {
    const plain = saved(doc);
    const size = getConvexSize(plain);
    now.largest = Math.max(now.largest, size);
    now.longest = Math.max(now.longest, longestList(plain));
    return size;
  };
  const read = <T,>(found: T): T => {
    for (const doc of Array.isArray(found) ? found : found ? [found] : []) {
      now.rowsRead++;
      now.bytesRead += measure(doc);
    }
    return found;
  };
  const wrote = async (id: string) => {
    now.rowsWritten++;
    const doc = await db.get(id);
    if (doc) now.bytesWritten += measure(doc);
  };
  const chained = (chain: any): any =>
    new Proxy(chain, {
      get: (of, key) => {
        const own = of[key];
        if (typeof own !== 'function') return own;
        if (['first', 'unique', 'take', 'collect'].includes(key as string)) return async (...args: unknown[]) => (now.ranges++, read(await own(...args)));
        if (key === 'paginate') return async (...args: unknown[]) => {
          const page = await own(...args);
          now.ranges++;
          read(page.page);
          return page;
        };
        return (...args: unknown[]) => chained(own(...args));
      },
    });
  const counting = {
    ...db,
    get: async (id: string) => (now.ranges++, read(await db.get(id))),
    query: (table: string) => chained(db.query(table)),
    insert: async (table: string, doc: unknown) => {
      const id = await db.insert(table, doc);
      await wrote(id);
      return id;
    },
    patch: async (id: string, fields: unknown) => (await db.patch(id, fields), wrote(id)),
    replace: async (id: string, doc: unknown) => (await db.replace(id, doc), wrote(id)),
    delete: async (id: string) => (await db.delete(id), void now.rowsWritten++),
  };
  const counts = () => {
    const was = now;
    now = none();
    return was;
  };
  return { db: counting, counts };
}
