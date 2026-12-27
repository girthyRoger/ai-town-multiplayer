// What characters keep in the stores that players put up, as it is saved (town-mzt): a chest of one's own holds without
// limit, and a counter holds goods of several characters. So it is neither in the world document nor in the row of the
// store (placed.ts), which every request reads, but in the table `stored`, of which a request reads only the stores it is
// about (rows.ts). In memory it is with what is in the town's own stores (stores.ts).
//
// A row is the goods of one kind that one character has in one store, or a part of them. Goods of a kind join, so that
// is one entry; but what wears stays an entry for each, and of those a row holds no more than ENTRIES_A_ROW. However much
// is put into a store, no row of it comes near what a document can hold (1 MiB, 8,192 entries of a list).
// A row says how its goods were as of a moment of the town's clock (asOf.ts).

import { Infer, v } from 'convex/values';
import { Carrying } from './stacks';
import { Store, Stores, storeValidator } from './stores';

/** Few enough that a tool put into a full chest writes some 30 KB, and enough that thousands are a few rows to read. */
export const ENTRIES_A_ROW = 500;

export const storedFields = {
  // The store, the character, the kind and the part: "chest:9,19|<character>|bread|0".
  id: v.string(),
  ...storeValidator.fields,
  // Which of the rows of this kind it is, from 0. What has spoiled is with the first.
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
    const kinds = new Map<string, Carrying[]>(spoiled.map((s) => [s.kind, []]));
    for (const item of items) {
      const alike = kinds.get(item.kind);
      if (alike) alike.push(item);
      else kinds.set(item.kind, [item]);
    }
    for (const [kind, all] of kinds) {
      const gone = spoiled.filter((s) => s.kind === kind);
      for (let part = 0; part === 0 || part * ENTRIES_A_ROW < all.length; part++) {
        const here = all.slice(part * ENTRIES_A_ROW, (part + 1) * ENTRIES_A_ROW);
        rows.push({ id: [store, character, kind, part].join(SEPARATOR), store, character, items: here, ...(part === 0 && gone.length ? { spoiled: gone } : {}), part, asOf });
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
