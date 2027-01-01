// Stores (town-3fb.4): what a character keeps out of their arms. A kind of thing that is a store holds
// one for every CLI character, each reaching only their own; now only the chest. A chest that a character built into their
// house (town-mzt) is a store by itself, known by its id, and theirs alone (homes.ts). Next to it `store`
// lists what is in it, `deposit` puts in and `withdraw` takes out; none takes any time. A trade reaches it from
// anywhere (belongings.ts). It takes dry goods,
// so no water. What is in a store stays while its character is away.
//
// Stores are kept in the world by character, not on the player, who comes and goes: bread ages in them
// on the town's time whoever is there. A character with nothing in theirs has no entry.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which answers
// before the engine has applied the command) decide in the same way.

import { Infer, v } from 'convex/values';
import { COINS_CONTRACT, HOMES_CONTRACT, knows } from '../contract';
import type { Actor } from './actor';
import { NoRoom, Taking, roomFor, take, taking } from './belt';
import { answeredAtOnce, doer, handsOf } from './command';
import { thingsInReach } from './containers';
import { Chapter, hasNutrition } from './chapter';
import { isChest } from './furniture';
import { isNourishing } from './nutrients';
import { mayUse, ownerOf, storeCalled } from './homes';
import type { Placed } from './placed';
import { depositRefusal, withdrawRefusal } from './refusals';
import { Carrying, STACK_KINDS, Shown, aged, carryingValidator, isOneThing, shown, spills, spoiledIn, stackLimit } from './stacks';
import { addTo, countOf, eachTold, leastWorn, takeFrom } from './tally';
import type { ThingDef } from './things';
import { usePlaced } from './upkeep';

export const CHEST = 'chest';

// Every kind of thing that is a store: how many of each kind it holds for one character, the first
// contract that is told of it. Another store is a row here, its name in THING_KINDS and its line in the
// player API's EFFECTS. What a chest holds of each kind that is dry goes by what the arms do, so a new kind needs no
// number here (town-3fb.14).
/** How many times what the arms hold: the town's own chest, so that who keeps much builds a house; and one that a character owns, without limit (town-mzt). */
const TIMES_THE_ARMS = { towns: 3, owned: Infinity };
const dryGoods = Object.keys(STACK_KINDS).filter((kind) => !spills(kind));
const holdsOfEach = (whose: keyof typeof TIMES_THE_ARMS): Record<string, number> => Object.fromEntries(dryGoods.map((kind) => [kind, TIMES_THE_ARMS[whose] * stackLimit(kind)]));
export const STORES: Record<string, { holds: Record<string, number>; contract: string }> = {
  [CHEST]: {
    holds: holdsOfEach('towns'),
    contract: COINS_CONTRACT,
  },
};
/** What a chest that a character owns holds, of each kind. */
export const OWNED_CHEST_HOLDS = holdsOfEach('owned');
/** Those, and a chest of any make that a character has (furniture.ts). */
export const isStore = (kind: string) => Object.hasOwn(STORES, kind) || isChest(kind);
/** The kind of thing that a store is: the town's own is known by it, and one that was put up by its id, which begins with it (`placedId`). */
export const storeKind = (store: string) => store.split(':')[0].replaceAll('-', ' ');
/** How many of each kind a store holds for one character. */
export const holdsOf = (store: string): Record<string, number> => (Object.hasOwn(STORES, store) ? STORES[store].holds : isChest(storeKind(store)) ? OWNED_CHEST_HOLDS : {});
/** How many of a kind of stack a store holds for one character; 0: it doesn't take it. */
export const storeHolds = (store: string, kind: string) => (Object.hasOwn(holdsOf(store), kind) ? holdsOf(store)[kind] : 0);

/** What stands where, and what chapter it is: what a house has room for goes by both. */
export type Housed = { placed: ReadonlyMap<string, Placed>; chapterNow?: Chapter };
/** The chests of the house that a chest is in, itself among them; undefined: it is in none. What is kept over a shop, or in the town's chest, is in no house. */
function houseOf(placed: Housed['placed'], store: string): string[] | undefined {
  const area = placed.get(store)?.area;
  return area !== undefined && placed.get(area)?.kind === 'house' ? [...placed.values()].filter((p) => p.area === area && isStore(p.kind) && !p.site).map((p) => p.id) : undefined;
}
/** A store, and those that share its room for food: what is in them is to be read with it. */
export const withHouse = (placed: Housed['placed'], store: string): string[] => houseOf(placed, store) ?? [store];
/** How many of a kind a store holds where it stands: of food, and what it is made of, a house holds one stack of each in all its chests (town-0jt.7), from the first chapter in which what people eat counts. */
export const holdsThere = ({ placed, chapterNow }: Housed, store: string, kind: string) =>
  isNourishing(kind) && chapterNow && hasNutrition(chapterNow) && houseOf(placed, store) ? Math.min(storeHolds(store, kind), stackLimit(kind)) : storeHolds(store, kind);
/** How many more of a kind a character can put into a store; `itemsOf`: what they have in one, where that is not as it is saved. */
export const storeRoom = (at: Housed & { stores: Stores }, store: string, character: string | undefined, kind: string, itemsOf = (s: string) => allStored(at.stores, s, character)) =>
  Math.max(0, holdsThere(at, store, kind) - (holdsThere(at, store, kind) === storeHolds(store, kind) ? [store] : withHouse(at.placed, store)).reduce((sum, s) => sum + countOf(itemsOf(s), kind), 0));

// What one character (`characters` id, a player's `human`) has in one store. `spoiled`: what has
// gone since they were last told, at the store.
export const storeValidator = v.object({
  store: v.string(),
  character: v.string(),
  items: v.array(carryingValidator),
  spoiled: v.optional(v.array(v.object({ kind: v.string(), count: v.number() }))),
});
export type Store = Infer<typeof storeValidator>;
export type Stores = Map<string, Store>;

const keyOf = (store: string, character: string) => `${store}|${character}`;
export const loadStores = (saved: Store[] | undefined): Stores => new Map((saved ?? []).map((s) => [keyOf(s.store, s.character), s]));

/** Who has what is in a chest of an abandoned house (town-beo.5): whoever opens it. */
const ANYONE = '';
/** Whose of a store's goods a character reaches. */
const whoseIn = (stores: Stores, store: string, character: string) => (stores.has(keyOf(store, ANYONE)) ? ANYONE : character);
/** A chest is nobody's from now on: all that is in it, whoever put it there, is for anyone, and so is all that is put into it. */
export function openToAnyone(stores: Stores, store: string) {
  const [first, ...others] = [...stores.values()].filter((s) => s.store === store);
  for (const { character } of [first, ...others].filter(Boolean)) stores.delete(keyOf(store, character));
  save(stores, { store, character: ANYONE, items: others.flatMap((s) => s.items).reduce(addTo, first?.items ?? []) });
}
/** Whether a store is there with nothing in it too: once it is for anyone, it stays so. */
export const staysEmpty = ({ character }: Pick<Store, 'character'>) => character === ANYONE;

/** All that a character has in a store: goods of a kind as one, and each tool or piece of furniture by itself (tally.ts). */
export const allStored = (stores: Stores, store: string, character: string | undefined): Carrying[] => (character === undefined ? undefined : stores.get(keyOf(store, whoseIn(stores, store, character)))?.items) ?? [];
/** How many of a kind a character has in a store. */
export const countStored = (stores: Stores, store: string, character: string | undefined, kind: string) => countOf(allStored(stores, store, character), kind);
/** What comes out first of what a character has of a kind in a store: all of it, or, of tools and furniture, the least worn. */
export const storedIn = (stores: Stores, store: string, character: string | undefined, kind: string): Carrying | undefined =>
  leastWorn(allStored(stores, store, character).filter((i) => i.kind === kind))[0];

function save(stores: Stores, entry: Store) {
  const key = keyOf(entry.store, entry.character);
  if (entry.items.length || entry.spoiled?.length || staysEmpty(entry)) stores.set(key, entry);
  else stores.delete(key);
}

/** Sets all that a character has in a store. */
export function setAllStored(stores: Stores, store: string, character: string, items: Carrying[]) {
  const whose = whoseIn(stores, store, character);
  save(stores, { ...(stores.get(keyOf(store, whose)) ?? { store, character: whose }), items });
}
/** Sets what a character has of a kind in a store, in place of all there is of it, as a host does; undefined: none. */
export function setStored(stores: Stores, store: string, character: string, kind: string, item: Carrying | undefined) {
  const others = allStored(stores, store, character).filter((i) => i.kind !== kind);
  setAllStored(stores, store, character, item ? addTo(others, item) : others);
}

/** Every kind that some store holds, in the order of STACK_KINDS. */
export const STORED_KINDS = Object.keys(STACK_KINDS).filter((kind) => Object.keys(STORES).some((store) => storeHolds(store, kind)));

/** What a player is told of one kind in their store: how many there are, how many it holds at most (absent: it is without limit), and whether what spoils is fresh. */
export type StoredView = Shown & { holds?: number };
/** What a CLI from before houses, which says "3 of 75", is told that a store without limit holds. */
const AS_GOOD_AS_ALL = 1_000_000;
function holdsTold(store: string, kind: string, contract: string | undefined, at?: Housed): { holds?: number } {
  const holds = at ? holdsThere(at, store, kind) : storeHolds(store, kind);
  return Number.isFinite(holds) ? { holds } : knows(contract, HOMES_CONTRACT) ? {} : { holds: AS_GOOD_AS_ALL };
}
export function storedView(stores: Stores, store: string, character: string | undefined, kind: string, contract: string | undefined, at?: Housed): StoredView {
  const item = storedIn(stores, store, character, kind);
  const { freshness: looks, ...goods } = shown(item ?? { kind, count: 0 }, contract);
  if (item && isOneThing(kind)) {
    // `wear` is of the one that comes out first; how many of them are worn is in the words.
    const each = allStored(stores, store, character).filter((i) => i.kind === kind);
    return { ...goods, count: countOf(each, kind), ...(goods.told ? { told: eachTold(each) } : {}), ...holdsTold(store, kind, contract, at) };
  }
  return { ...goods, ...holdsTold(store, kind, contract, at), ...(item && looks ? { freshness: looks } : {}) };
}
/** Of every kind it holds, those there are none of too; of one without limit, only what is there, but to a CLI from before houses. */
export const storeView = (stores: Stores, store: string, character: string | undefined, contract: string | undefined, at?: Housed) =>
  Object.keys(holdsOf(store)).map((kind) => storedView(stores, store, character, kind, contract, at)).filter(({ kind, count }) => count > 0 || holdsTold(store, kind, contract).holds !== undefined);

/** Game time passes in every store as in a room; what has spoiled is gone, and noted for its character. */
export function tickStores(stores: Stores, dt: number) {
  if (dt <= 0) return;
  for (const entry of stores.values()) {
    if (!entry.items.some((i) => aged(i, dt, true) !== i)) continue;
    const items: Carrying[] = [];
    let { spoiled } = entry;
    for (const item of entry.items) {
      const older = aged(item, dt, true);
      if (older) items.push(older);
      else {
        const before = spoiled?.find((s) => s.kind === item.kind)?.count ?? 0;
        spoiled = [...(spoiled ?? []).filter((s) => s.kind !== item.kind), { kind: item.kind, count: before + item.count }];
      }
    }
    save(stores, { ...entry, items, ...(spoiled ? { spoiled } : {}) });
  }
}

/** What has spoiled in a character's store since they were last told, which they are now. */
export function takeSpoiled(stores: Stores, store: string, character: string) {
  const entry = stores.get(keyOf(store, character));
  if (!entry?.spoiled) return [];
  const { spoiled, ...rest } = entry;
  save(stores, rest);
  return spoiled;
}

export const spoiledText = (kind: string, count: number) => spoiledIn('in your store', kind, count);

type AllPlaced = ReadonlyMap<string, Placed>;
/** The stores within a player's reach that are for them, nearest first: the town's, and those they had built. */
export const storesInReach = (things: ThingDef[], placed: AllPlaced, who: Actor) => [
  ...new Set(thingsInReach(things, who, isStore).flatMap((t) => (!placed.has(t.id) ? [t.kind] : mayUse(placed, t, who) ? [t.id] : []))),
];
/** All of the stores that someone has, wherever they are: the town's first. One that is for anyone is nobody's to trade or to pay out of. */
export const storesOf = (placed: AllPlaced, who: Pick<Actor, 'human'>): string[] =>
  who.human ? [...Object.keys(STORES), ...[...placed.values()].filter((p) => isStore(p.kind) && !p.site && ownerOf(placed, p)?.character === who.human).map((p) => p.id)] : [];

export type DepositPlan =
  // `unstored`: how many of those offered don't fit, and stay in the arms.
  | { ok: true; store: string; kind: string; put: number; unstored: number; holding?: Carrying }
  // Why not: no store in reach; nothing carried; no store in reach takes that; more was offered than is
  // carried; it is full of that.
  | { ok: false; reason: 'noStore' | 'empty' }
  | { ok: false; reason: 'tooMany'; holding: Carrying }
  | { ok: false; reason: 'wrongKind'; holding: Carrying; store: string }
  // `holds`: as much as it holds; `house`: all the chests of its house together.
  | { ok: false; reason: 'full'; holding: Carrying; store: string; holds: number; house?: true };

/**
 * What putting all that is carried, or `count` of it, into a character's own store would do. `inReach`: the
 * stores within their reach, nearest first; the first with room for it is meant. `at`: where they stand.
 */
export function planDeposit(inReach: string[], stores: Stores, who: Actor, count?: number, at: Housed = { placed: new Map() }): DepositPlan {
  if (!who.human || !inReach.length) return { ok: false, reason: 'noStore' };
  const holding = who.carrying;
  if (!holding) return { ok: false, reason: 'empty' };
  const { kind } = holding;
  const takes = inReach.filter((s) => storeHolds(s, kind) > 0);
  if (!takes.length) return { ok: false, reason: 'wrongKind', holding, store: inReach[0] };
  if (count !== undefined && count > holding.count) return { ok: false, reason: 'tooMany', holding };
  const room = (s: string) => storeRoom({ ...at, stores }, s, who.human, kind);
  const store = takes.find((s) => room(s) > 0);
  if (!store) return { ok: false, reason: 'full', holding, store: takes[0], holds: holdsThere(at, takes[0], kind), ...(holdsThere(at, takes[0], kind) < storeHolds(takes[0], kind) ? { house: true as const } : {}) };
  const offered = count ?? holding.count;
  const put = Math.min(offered, room(store));
  const kept = holding.count - put;
  return { ok: true, store, kind, put, unstored: offered - put, ...(kept > 0 ? { holding: { ...holding, count: kept } } : {}) };
}

/** Does it: the store holds more, put together with what was there but for tools and furniture, and the arms less. */
export function applyDeposit(stores: Stores, who: Actor, plan: DepositPlan & { ok: true }) {
  const { store, put } = plan;
  setAllStored(stores, store, who.human!, addTo(allStored(stores, store, who.human), { ...who.carrying!, count: put }));
  if (plan.holding) who.carrying = plan.holding;
  else delete who.carrying;
}

export type WithdrawPlan =
  | ({ ok: true; store: string; kind: string; taken: number; left: number } & Taking)
  // Why not: no store in reach; none of that kind in it; the arms hold another kind; they are full, or of a tool the belt too; more
  // was asked for than is there.
  | { ok: false; reason: 'noStore' }
  | { ok: false; reason: 'none'; store: string }
  | NoRoom
  | { ok: false; reason: 'tooMany'; store: string; there: number };

/**
 * What taking `kind` from a character's own store would do: all of it, or `count`, up to what the arms
 * hold; of tools and furniture one, the least worn. `inReach`: the stores within their reach, nearest first; the first that has some is meant.
 */
export function planWithdraw(inReach: string[], stores: Stores, who: Actor, kind: string, count?: number): WithdrawPlan {
  if (!who.human || !inReach.length) return { ok: false, reason: 'noStore' };
  const store = inReach.find((s) => storedIn(stores, s, who.human, kind));
  if (!store) return { ok: false, reason: 'none', store: inReach[0] };
  const there = countStored(stores, store, who.human, kind);
  const room = roomFor(who, kind);
  if (!room.ok) return room;
  if (count !== undefined && count > there) return { ok: false, reason: 'tooMany', store, there };
  const taken = Math.min(count ?? there, room.room);
  return { ok: true, store, kind, taken, left: there - taken, ...taking(who, { ...storedIn(stores, store, who.human, kind)!, count: taken }, room.onto) };
}

/** Does it: the store holds less, the arms or the belt more. */
export function applyWithdraw(stores: Stores, who: Actor, plan: WithdrawPlan & { ok: true }) {
  setAllStored(stores, plan.store, who.human!, takeFrom(allStored(stores, plan.store, who.human), plan.kind, plan.taken).left);
  take(who, plan);
}

// Into and out of a character's own store within reach; neither takes any time. `store`: which (`storesInReach`). It goes into the history, told to nobody.
export const storeCommands = {
  deposit: answeredAtOnce({
    args: { playerId: v.string(), store: v.string(), count: v.optional(v.number()) },
    stores: ({ world }, { store }) => withHouse(world.placed, store),
    plan: (town, { playerId, store, count }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const near = storesInReach(town.things, town.world.placed, hands.who).filter((s) => s === store);
      return planDeposit(near, town.world.stores, hands.who, count, town.world);
    },
    apply: ({ world, playerOf }, { playerId }, plan) => {
      applyDeposit(world.stores, playerOf(playerId)!, plan);
      usePlaced(world, plan.store);
    },
    applied: (game, { playerId }, { store, kind, put }) => game.log({ kind: 'storePut', ...doer(game, playerId), store, what: kind, count: put }),
    refusal: (_, plan) => depositRefusal(plan),
  }),
  withdraw: answeredAtOnce({
    args: { playerId: v.string(), store: v.string(), kind: v.string(), count: v.optional(v.number()) },
    stores: (_, { store }) => [store],
    plan: (town, { playerId, store, kind, count }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const near = storesInReach(town.things, town.world.placed, hands.who).filter((s) => s === store);
      return planWithdraw(near, town.world.stores, hands.who, kind, count);
    },
    apply: ({ world, playerOf }, { playerId }, plan) => {
      applyWithdraw(world.stores, playerOf(playerId)!, plan);
      usePlaced(world, plan.store);
    },
    applied: (game, { playerId }, { store, kind, taken }) => game.log({ kind: 'storeTaken', ...doer(game, playerId), store, what: kind, count: taken }),
    refusal: ({ kind, store }, plan, { world }) => withdrawRefusal(plan, kind, storeCalled(world.placed, store)),
  }),
};
