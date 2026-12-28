// What characters have on counters (town-beo.21, counters.ts), as plain data: a `Shelf` is what one character has on one counter.
// Each is a row of its own in the table `counters` (asOf.ts), which every request reads: so how much one holds is limited.
import { Infer, v } from 'convex/values';
import { whoValidator } from './soil';
import { Carrying, aged, carryingValidator, spoiledIn } from './stacks';
import { countOf } from './tally';

const wareValidator = v.object({ kind: v.string(), price: v.number(), items: v.array(carryingValidator) });
/** Goods of a kind for sale. */
export type Ware = Infer<typeof wareValidator>;
// `left`: how many are still to be brought; the coins for them are set aside.
const orderValidator = v.object({ kind: v.string(), price: v.number(), left: v.number() });
export type Order = Infer<typeof orderValidator>;

const shelfFields = {
  /** The counter, by its id. */
  counter: v.string(),
  who: whoValidator,
  wares: v.array(wareValidator),
  orders: v.array(orderValidator),
  waiting: v.array(carryingValidator),
  // What has gone since its character was last told, at the counter.
  spoiled: v.optional(v.array(v.object({ kind: v.string(), count: v.number() }))),
};
/** As it is saved: `id` is the counter and the character, `asOf` the town's clock when all of this was so. */
export const counterFields = { id: v.string(), ...shelfFields, asOf: v.number() };
const shelfValidator = v.object(shelfFields);
export type Shelf = Infer<typeof shelfValidator>;
const counterRowValidator = v.object(counterFields);
export type CounterRow = Infer<typeof counterRowValidator>;
/** By `shelfKey`. */
export type Shelves = Map<string, Shelf>;

export const shelfKey = (counter: string, character: string) => `${counter}|${character}`;
export const counterRows = (shelves: Shelves, asOf: number): CounterRow[] => [...shelves].map(([id, shelf]) => ({ id, ...shelf, asOf }));
export const loadShelves = (rows: CounterRow[]): Shelves => new Map(rows.map(({ id, asOf: _, ...shelf }) => [id, shelf]));

/** Saves a shelf, in place of what it was; with nothing on it there is none. */
export function saveShelf(shelves: Shelves, { spoiled = [], ...shelf }: Shelf) {
  const key = shelfKey(shelf.counter, shelf.who.character);
  if (shelf.wares.length || shelf.orders.length || shelf.waiting.length || spoiled.length) shelves.set(key, { ...shelf, ...(spoiled.length ? { spoiled } : {}) });
  else shelves.delete(key);
}

/** The shelves of a counter, in the order they were begun. */
export const shelvesOf = (shelves: Shelves, counter: string) => [...shelves.values()].filter((s) => s.counter === counter);
/** All that lies on it: what is for sale, and what waits. */
export const goodsOn = ({ wares, waiting }: Pick<Shelf, 'wares' | 'waiting'>): Carrying[] => [...wares.flatMap((w) => w.items), ...waiting];
/** The coins that are set aside for its orders. */
export const setAside = ({ orders }: Pick<Shelf, 'orders'>) => orders.reduce((sum, { left, price }) => sum + left * price, 0);
export const countFor = ({ items, kind }: Ware) => countOf(items, kind);

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

/** A shelf after `dt` of game time, as in a room: what has spoiled is gone, and noted; the very same one if nothing on it ages. */
export function passedShelf<S extends Shelf>(shelf: S, dt: number): S {
  if (dt <= 0 || goodsOn(shelf).every((i) => aged(i, dt, true) === i)) return shelf;
  let spoiled = shelf.spoiled ?? [];
  const older = (items: Carrying[]) =>
    items.flatMap((item) => {
      const later = aged(item, dt, true);
      if (later) return [later];
      const { kind, count } = item;
      spoiled = [...spoiled.filter((s) => s.kind !== kind), { kind, count: count + (spoiled.find((s) => s.kind === kind)?.count ?? 0) }];
      return [];
    });
  const wares = shelf.wares.map((w) => ({ ...w, items: older(w.items) })).filter((w) => w.items.length);
  const waiting = older(shelf.waiting);
  return { ...shelf, wares, waiting, ...(spoiled.length ? { spoiled } : {}) };
}
export function tickShelves(shelves: Shelves, dt: number) {
  for (const [key, shelf] of shelves) shelves.set(key, passedShelf(shelf, dt));
}

/** What has spoiled on their shelf of a counter since they were last told, which they are now. */
export function takeSpoiledOn(shelves: Shelves, counter: string, character: string) {
  const shelf = shelves.get(shelfKey(counter, character));
  if (!shelf?.spoiled) return [];
  saveShelf(shelves, { ...shelf, spoiled: [] });
  return shelf.spoiled;
}
export const counterSpoiledText = (kind: string, count: number) => spoiledIn('on the counter', kind, count);

/** Every order is over, as a chapter begins: the coins that were set aside are of the one before, and gone as all others are. */
export function endOrders(shelves: Shelves) {
  for (const shelf of [...shelves.values()]) if (shelf.orders.length) saveShelf(shelves, { ...shelf, orders: [] });
}
