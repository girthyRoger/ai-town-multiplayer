// What characters keep in the stores that players put up, as it is saved (town-mzt): a chest of one's own holds without
// limit, and a counter holds goods of several characters. So it is neither in the world document nor in the row of the
// store (placed.ts), which every request reads, but in the table `stored`, of which a request reads only the stores it is
// about (rows.ts). In memory it is with what is in the town's own stores (stores.ts).
//
// A row is what one character has in one store. Goods of a kind join, so that is an entry for each kind at most. But what
// wears stays an entry for each, however many there are: a kind with several has rows of its own, of no more than ENTRIES_A_ROW.
// So however much is put into a store, no row of it comes near what a document can hold (1 MiB, 8,192 entries of a list); and
// there are few rows, for all of them are one list as the engine loads them. A row says how its goods were as of a moment
// of the town's clock (asOf.ts).

import { Infer, v } from 'convex/values';
import { Carrying } from './stacks';
import { Store, Stores, staysEmpty, storeValidator } from './stores';

/** Few enough that a tool put into a full chest writes some 30 KB, and enough that thousands are a few rows to read. */
export const ENTRIES_A_ROW = 500;
/** How many rows of stores that are taken down one step of the engine deletes: some 2 MB, of which a mutation reads and deletes a row at a time (util/deleteBatch.ts). */
export const GONE_A_STEP = 40;

export const storedFields = {
  // The store and the character: "chest:9,19|<character>"; of a kind with rows of its own, that and the part too:
  // "chest:9,19|<character>|mallet|0".
  id: v.string(),
  ...storeValidator.fields,
  // Which of the rows of such a kind it is, from 0.
  part: v.number(),
  // The town's clock when all of this was so.
  asOf: v.number(),
};
const storedValidator = v.object(storedFields);
export type StoredRow = Infer<typeof storedValidator>;

const SEPARATOR = '|';
/** The store that a row is of, by the row's id. */
export const storeOfRow = (id: string) => id.slice(0, id.indexOf(SEPARATOR));

/** The rows of some stores, as they are now. They share the goods with them: goods are replaced, and never changed in place. */
export function storedRows(stores: Iterable<Store>, asOf: number): StoredRow[] {
  const rows: StoredRow[] = [];
  for (const { store, character, items, spoiled = [] } of stores) {
    const kinds = new Map<string, Carrying[]>();
    for (const item of items) {
      const alike = kinds.get(item.kind);
      if (alike) alike.push(item);
      else kinds.set(item.kind, [item]);
    }
    const single = [...kinds.values()].flatMap((all) => (all.length === 1 ? all : []));
    const id = [store, character].join(SEPARATOR);
    if (single.length || spoiled.length || staysEmpty({ character })) rows.push({ id, store, character, items: single, ...(spoiled.length ? { spoiled } : {}), part: 0, asOf });
    for (const [kind, all] of kinds) {
      if (all.length === 1) continue;
      for (let part = 0; part * ENTRIES_A_ROW < all.length; part++) {
        rows.push({ id: [id, kind, part].join(SEPARATOR), store, character, items: all.slice(part * ENTRIES_A_ROW, (part + 1) * ENTRIES_A_ROW), part, asOf });
      }
    }
  }
  return rows;
}

/** The stores that some rows are of, all of the rows of each being among them. */
export function storesOfRows(rows: StoredRow[]): Store[] {
  const stores: Stores = new Map();
  for (const { store, character, items, spoiled } of [...rows].sort((a, b) => a.part - b.part)) {
    const key = [store, character].join(SEPARATOR);
    const entry = stores.get(key) ?? { store, character, items: [] };
    stores.set(key, entry);
    entry.items.push(...items);
    if (spoiled) entry.spoiled = [...(entry.spoiled ?? []), ...spoiled];
  }
  return [...stores.values()];
}
