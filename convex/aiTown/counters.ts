// Counters (town-beo.21): where a character sells goods and asks for goods, whether they are in the town or away. One comes with
// every building that players put up, and is its owner's; the one in the public building is a market, on which every character
// has a part of their own. What one character has on one counter is a `Shelf`:
//
// - wares, goods of a kind at a price each: anyone in reach buys them, and the coins are the seller's;
// - orders, for goods of a kind at a price each: the coins for all of an order are set aside as it is given, so that whoever
//   brings them is paid at once;
// - what waits there for its character to collect: what was brought for their orders, and wares that they took off sale.
//
// Food spoils on a counter as in a room. Tools keep their wear, each its own, and are sold one at a time, the least worn first.
//
// How a shelf is saved, and how it ages, is in shelves.ts. The rules here work on plain data, as in stores.ts, so the engine and
// the player API decide in the same way. The commands are in counterCommands.ts, and what players are told of counters is in
// counterWords.ts.
import type { Actor } from './actor';
import { NoRoom, Taking, roomFor, take, taking } from './belt';
import { thingsInReach } from './containers';
import { COUNTER } from './fittings';
import { Collecting, planCollecting } from './kept';
import type { Placed } from './placed';
import { isPrice, ownerOf } from './rents';
import { Shelf, Shelves, countFor, goodsOn, saveShelf, setAside, shelfKey, shelvesOf } from './shelves';
import type { Who } from './soil';
import { Carrying, freshness, spills, stackLimit } from './stacks';
import { addTo, countOf, leastWorn, takeFrom } from './tally';
import type { ThingDef } from './things';

// Trial numbers.
/** How many kinds a character has for sale, and how many orders, on a counter of their own and on the market's. */
const PLACES = { own: 3, market: 1 };
/** How much of a kind is on a shelf at most, for sale and waiting, and is ordered: so many times what the arms hold. */
const TIMES_THE_ARMS = 10;
export const shelfHolds = (kind: string) => TIMES_THE_ARMS * stackLimit(kind);

// ---------------------------------------------------------------------------
// Whose counter it is
// ---------------------------------------------------------------------------

/** What is planned on. `counters`: the shelves. */
export type Market = { things: ThingDef[]; placed: ReadonlyMap<string, Placed>; counters: Shelves };

export const countersInReach = (things: ThingDef[], who: Actor) => thingsInReach(things, who, (kind) => kind === COUNTER);
/** Whether everyone has a shelf there: at a counter of the map's own, which is nobody's. */
export const isMarket = (placed: ReadonlyMap<string, Placed>, { id }: Pick<ThingDef, 'id'>) => !placed.has(id);
/** Whose a counter is; undefined: nobody's, as a market, or as its building is abandoned. */
export function keeperOf(placed: ReadonlyMap<string, Placed>, { id }: Pick<ThingDef, 'id'>): Who | undefined {
  const row = placed.get(id);
  return row && ownerOf(placed, row);
}

type NoShelf = { ok: false; reason: 'noCounter' | 'abandoned' } | { ok: false; reason: 'notYours'; owner: Who };
/** Where someone may put up wares and orders: the nearest counter in reach that is theirs, or a market. */
function shelfFor({ things, placed, counters }: Market, who: Actor): { ok: true; shelf: Shelf; places: number } | NoShelf {
  const reach = countersInReach(things, who);
  if (!reach.length) return { ok: false, reason: 'noCounter' };
  for (const { id } of reach) {
    const market = isMarket(placed, { id });
    if (!market && keeperOf(placed, { id })?.character !== who.human) continue;
    const shelf = counters.get(shelfKey(id, who.human!)) ?? { counter: id, who: { character: who.human!, name: '' }, wares: [], orders: [], waiting: [] };
    return { ok: true, shelf, places: market ? PLACES.market : PLACES.own };
  }
  const owner = keeperOf(placed, reach[0]);
  return owner ? { ok: false, reason: 'notYours', owner } : { ok: false, reason: 'abandoned' };
}

// ---------------------------------------------------------------------------
// Wares and orders of one's own
// ---------------------------------------------------------------------------

/** `list` with one for a kind, in the place of the one there was, or after the others. */
const withKind = <T extends { kind: string }>(list: T[], one: T): T[] => (list.some((x) => x.kind === one.kind) ? list.map((x) => (x.kind === one.kind ? one : x)) : [...list, one]);
const isCount = (count: number) => Number.isSafeInteger(count) && count >= 1;

// In each plan `shelf` is as it is then.
export type StockPlan =
  | { ok: true; shelf: Shelf; kind: string; count: number; price: number; holding?: Carrying }
  // Why not: nothing is carried; it can't lie on a counter, as water; it is no price; more was offered than is carried; as many
  // kinds as there are places for are for sale; there is room for only so many more.
  | NoShelf
  | { ok: false; reason: 'empty' | 'badPrice' }
  | { ok: false; reason: 'spills' | 'tooMany'; holding: Carrying }
  | { ok: false; reason: 'places'; places: number }
  | { ok: false; reason: 'full'; kind: string; room: number };

/** What putting `count` of what is carried up for sale would do, at a price each: with what is there of the kind, which is at that price from now on. */
export function planStock(market: Market, who: Actor, count: number, price: number): StockPlan {
  const mine = shelfFor(market, who);
  if (!mine.ok) return mine;
  const holding = who.carrying;
  if (!holding) return { ok: false, reason: 'empty' };
  const { kind } = holding;
  if (spills(kind)) return { ok: false, reason: 'spills', holding };
  if (!isPrice(price)) return { ok: false, reason: 'badPrice' };
  if (!isCount(count) || count > holding.count) return { ok: false, reason: 'tooMany', holding };
  const { shelf, places } = mine;
  const there = shelf.wares.find((w) => w.kind === kind);
  if (!there && shelf.wares.length >= places) return { ok: false, reason: 'places', places };
  const room = shelfHolds(kind) - countOf(goodsOn(shelf), kind);
  if (count > room) return { ok: false, reason: 'full', kind, room: Math.max(0, room) };
  const ware = { kind, price, items: addTo(there?.items ?? [], { ...holding, count }) };
  const left = holding.count - count;
  return { ok: true, shelf: { ...shelf, wares: withKind(shelf.wares, ware) }, kind, count, price, ...(left ? { holding: { ...holding, count: left } } : {}) };
}

/** `name`: what who does it is called. */
export function applyStock({ counters }: Market, who: Actor, name: string, { shelf, holding }: StockPlan & { ok: true }) {
  saveShelf(counters, { ...shelf, who: { character: who.human!, name } });
  if (holding) who.carrying = holding;
  else delete who.carrying;
}

export type UnstockPlan = { ok: true; shelf: Shelf; items: Carrying[] } | NoShelf | { ok: false; reason: 'nothing' };
/** What taking all their wares off sale would do: they wait at the counter. */
export function planUnstock(market: Market, who: Actor): UnstockPlan {
  const mine = shelfFor(market, who);
  if (!mine.ok) return mine;
  const { shelf } = mine;
  if (!shelf.wares.length) return { ok: false, reason: 'nothing' };
  const items = shelf.wares.flatMap((w) => w.items);
  return { ok: true, shelf: { ...shelf, wares: [], waiting: items.reduce(addTo, shelf.waiting) }, items };
}
export const applyUnstock = ({ counters }: Market, { shelf }: UnstockPlan & { ok: true }) => saveShelf(counters, shelf);

export type WantPlan =
  // `cost`: the coins for all of it; `back`: those that were set aside for the order it takes the place of.
  | { ok: true; shelf: Shelf; kind: string; count: number; price: number; cost: number; back: number }
  | NoShelf
  | { ok: false; reason: 'badPrice' | 'badCount' }
  | { ok: false; reason: 'spills'; kind: string }
  | { ok: false; reason: 'places'; places: number }
  | { ok: false; reason: 'full'; kind: string; room: number }
  | { ok: false; reason: 'coins'; cost: number; coins: number };

/** What asking for `count` of a kind at a price each would do: in place of their order for that kind, if there is one. */
export function planWant(market: Market, who: Actor, kind: string, count: number, price: number): WantPlan {
  const mine = shelfFor(market, who);
  if (!mine.ok) return mine;
  if (spills(kind)) return { ok: false, reason: 'spills', kind };
  if (!isCount(count)) return { ok: false, reason: 'badCount' };
  if (!isPrice(price)) return { ok: false, reason: 'badPrice' };
  const { shelf, places } = mine;
  const there = shelf.orders.find((o) => o.kind === kind);
  if (!there && shelf.orders.length >= places) return { ok: false, reason: 'places', places };
  const room = shelfHolds(kind) - countOf(shelf.waiting, kind);
  if (count > room) return { ok: false, reason: 'full', kind, room: Math.max(0, room) };
  const [cost, back, coins] = [count * price, there ? there.left * there.price : 0, who.coins ?? 0];
  if (cost > coins + back) return { ok: false, reason: 'coins', cost, coins: coins + back };
  return { ok: true, shelf: { ...shelf, orders: withKind(shelf.orders, { kind, price, left: count }) }, kind, count, price, cost, back };
}
export function applyWant({ counters }: Market, who: Actor, name: string, { shelf, cost, back }: WantPlan & { ok: true }) {
  saveShelf(counters, { ...shelf, who: { character: who.human!, name } });
  who.coins = (who.coins ?? 0) + back - cost;
}

export type UnwantPlan = { ok: true; shelf: Shelf; back: number } | NoShelf | { ok: false; reason: 'nothing' };
/** What calling off all their orders would do: the coins that were not spent are theirs again. */
export function planUnwant(market: Market, who: Actor): UnwantPlan {
  const mine = shelfFor(market, who);
  if (!mine.ok) return mine;
  const { shelf } = mine;
  return shelf.orders.length ? { ok: true, shelf: { ...shelf, orders: [] }, back: setAside(shelf) } : { ok: false, reason: 'nothing' };
}
export function applyUnwant({ counters }: Market, who: Actor, { shelf, back }: UnwantPlan & { ok: true }) {
  saveShelf(counters, shelf);
  who.coins = (who.coins ?? 0) + back;
}

/** Whether what is left on a counter is for anyone: its building is abandoned. */
export const isForAnyone = (placed: ReadonlyMap<string, Placed>, counter: Pick<ThingDef, 'id'>) => !isMarket(placed, counter) && !keeperOf(placed, counter);
/** As a building is abandoned, what is on a shelf of its counter waits there for anyone, and nothing is wanted there any more. */
export const abandonShelf = (counters: Shelves, shelf: Shelf) => saveShelf(counters, { ...shelf, wares: [], orders: [], waiting: goodsOn(shelf) });
/** A shelf with goods waiting on it for someone, in reach. */
const waitingFor = ({ things, placed, counters }: Market, who: Actor) =>
  countersInReach(things, who).flatMap(({ id }) => (isForAnyone(placed, { id }) ? shelvesOf(counters, id) : counters.get(shelfKey(id, who.human ?? '')) ?? [])).find((s) => s.waiting.length);
export type FetchPlan = ({ shelf: Shelf } & Collecting & { ok: true }) | (Collecting & { ok: false }) | { ok: false; reason: 'nothing' };
/** What taking what waits for them at a counter in reach would do, as at the board (kept.ts). */
export function planFetch(market: Market, who: Actor, kind?: string, count?: number): FetchPlan {
  const shelf = waitingFor(market, who);
  if (!shelf) return { ok: false, reason: 'nothing' };
  const plan = planCollecting(shelf.waiting, who, kind, count);
  return plan.ok ? { ...plan, shelf: { ...shelf, waiting: takeFrom(shelf.waiting, plan.kind, plan.taken).left } } : plan;
}
export function applyFetch({ counters }: Market, who: Actor, plan: FetchPlan & { ok: true }) {
  saveShelf(counters, plan.shelf);
  take(who, plan);
}

// ---------------------------------------------------------------------------
// Buying from others, and bringing them what they want
// ---------------------------------------------------------------------------

/** The shelves of others on the counters in reach. */
const othersInReach = ({ things, counters }: Market, who: Actor) =>
  countersInReach(things, who).flatMap(({ id }) => shelvesOf(counters, id)).filter((s) => s.who.character !== who.human);

export type BuyPlan =
  | ({ ok: true; shelf: Shelf; kind: string; count: number; price: number; cost: number; left: number } & Taking)
  // Why not: no counter in reach; nobody else sells that there; there are fewer than was asked for; too few coins; no room.
  | { ok: false; reason: 'noCounter' }
  | { ok: false; reason: 'notSold'; kind: string }
  | { ok: false; reason: 'tooMany'; kind: string; there: number }
  | { ok: false; reason: 'coins'; cost: number; coins: number }
  | NoRoom;

/** What buying `count` of a kind would do: from whoever asks the least, as many as there is room for. */
export function planBuy(market: Market, who: Actor, kind: string, count = 1): BuyPlan {
  if (!countersInReach(market.things, who).length) return { ok: false, reason: 'noCounter' };
  const sold = othersInReach(market, who).flatMap((shelf) => shelf.wares.filter((w) => w.kind === kind).map((ware) => ({ shelf, ware })));
  if (!sold.length) return { ok: false, reason: 'notSold', kind };
  const { shelf, ware } = sold.reduce((a, b) => (b.ware.price < a.ware.price ? b : a));
  const there = countFor(ware);
  if (!isCount(count) || count > there) return { ok: false, reason: 'tooMany', kind, there };
  const room = roomFor(who, kind);
  if (!room.ok) return room;
  const { price } = ware;
  const bought = Math.min(count, room.room);
  const [cost, { coins = 0 }] = [bought * price, who];
  if (cost > coins) return { ok: false, reason: 'coins', cost, coins };
  const { left } = takeFrom(ware.items, kind, bought);
  const wares = left.length ? withKind(shelf.wares, { ...ware, items: left }) : shelf.wares.filter((w) => w !== ware);
  const [first] = leastWorn(ware.items);
  return { ok: true, shelf: { ...shelf, wares }, kind, count: bought, price, cost, left: there - bought, ...taking(who, { ...first, count: bought }, room.onto) };
}
/** Does it, but for paying the seller, who may be away (counterCommands.ts). */
export function applyBuy({ counters }: Market, who: Actor, plan: BuyPlan & { ok: true }) {
  saveShelf(counters, plan.shelf);
  who.coins = (who.coins ?? 0) - plan.cost;
  take(who, plan);
}

export type FillPlan =
  // `unsold`: how many of those offered were not wanted.
  | { ok: true; shelf: Shelf; kind: string; count: number; price: number; paid: number; unsold: number; holding?: Carrying }
  // Why not: no counter in reach; nothing is carried; nobody else there wants it; more was offered than is carried; it is stale.
  | { ok: false; reason: 'noCounter' | 'empty' }
  | { ok: false; reason: 'notWanted' | 'tooMany' | 'stale'; holding: Carrying };

/** What bringing `count` of what is carried, or all of it, for an order would do: for the one that pays the most each. */
export function planFill(market: Market, who: Actor, count?: number): FillPlan {
  if (!countersInReach(market.things, who).length) return { ok: false, reason: 'noCounter' };
  const holding = who.carrying;
  if (!holding) return { ok: false, reason: 'empty' };
  const { kind } = holding;
  const wanted = othersInReach(market, who).flatMap((shelf) => shelf.orders.filter((o) => o.kind === kind).map((order) => ({ shelf, order })));
  if (!wanted.length) return { ok: false, reason: 'notWanted', holding };
  const offered = count ?? holding.count;
  if (!isCount(offered) || offered > holding.count) return { ok: false, reason: 'tooMany', holding };
  if (freshness(holding) === 'stale') return { ok: false, reason: 'stale', holding };
  const { shelf, order } = wanted.reduce((a, b) => (b.order.price > a.order.price ? b : a));
  const brought = Math.min(offered, order.left);
  const orders = brought < order.left ? withKind(shelf.orders, { ...order, left: order.left - brought }) : shelf.orders.filter((o) => o !== order);
  const kept = holding.count - brought;
  return {
    ok: true,
    shelf: { ...shelf, orders, waiting: addTo(shelf.waiting, { ...holding, count: brought }) },
    kind, count: brought, price: order.price, paid: brought * order.price, unsold: offered - brought,
    ...(kept ? { holding: { ...holding, count: kept } } : {}),
  };
}
/** Does it: they are paid out of what was set aside. */
export function applyFill({ counters }: Market, who: Actor, { shelf, paid, holding }: FillPlan & { ok: true }) {
  saveShelf(counters, shelf);
  who.coins = (who.coins ?? 0) + paid;
  if (holding) who.carrying = holding;
  else delete who.carrying;
}
