// Stores (town-3fb.4): what a character keeps out of their arms. A kind of thing that is a store holds
// one for every CLI character, each reaching only their own; now only the chest. `put` and `grab` next
// to it put in and take out, and take no time. What is in a store stays while its character is away.
//
// Stores are kept in the world by character, not on the player, who comes and goes: bread ages in them
// on the town's time whoever is there. A character with nothing in theirs has no entry.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which answers
// before the engine has applied the command) decide in the same way.

import { Infer, v } from 'convex/values';
import { COINS_CONTRACT } from '../contract';
import type { Point } from '../util/types';
import { BREAD, Carrying, aged, carryingValidator, shown, stackLimit, together } from './stacks';

export const CHEST = 'chest';

// Every kind of thing that is a store: how many of each kind it holds for one character, the first
// contract that is told of it. Another store is a row here, its name in THING_KINDS and its line in the
// player API's EFFECTS. The chest holds three times what the arms do; the numbers are placeholders for
// the trials to set (town-3fb.10).
export const STORES: Record<string, { holds: Record<string, number>; contract: string }> = {
  [CHEST]: {
    holds: { wheat: 3 * stackLimit('wheat'), flour: 3 * stackLimit('flour'), [BREAD]: 3 * stackLimit(BREAD) },
    contract: COINS_CONTRACT,
  },
};
export const isStore = (kind: string) => Object.hasOwn(STORES, kind);
/** How many of a kind of stack a store holds for one character; 0: it doesn't take it. */
export const storeHolds = (store: string, kind: string) => (isStore(store) && Object.hasOwn(STORES[store].holds, kind) ? STORES[store].holds[kind] : 0);

// What one character (`characters` id, a player's `human`) has in one kind of store. `spoiled`: what has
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

export const storedIn = (stores: Stores, store: string, character: string | undefined, kind: string): Carrying | undefined =>
  character === undefined ? undefined : stores.get(keyOf(store, character))?.items.find((i) => i.kind === kind);

function save(stores: Stores, entry: Store) {
  const key = keyOf(entry.store, entry.character);
  if (entry.items.length || entry.spoiled?.length) stores.set(key, entry);
  else stores.delete(key);
}

/** Sets what a character has of a kind in a store, in place of what is there; undefined: none. */
export function setStored(stores: Stores, store: string, character: string, kind: string, item: Carrying | undefined) {
  const entry = stores.get(keyOf(store, character)) ?? { store, character, items: [] };
  const others = entry.items.filter((i) => i.kind !== kind);
  save(stores, { ...entry, items: item ? [...others, item] : others });
}

/** What a player is told of their store: how many of each kind, and whether what spoils is fresh. */
export const storeView = (stores: Stores, store: string, character: string | undefined) =>
  Object.keys(STORES[store].holds).flatMap((kind) => {
    const item = storedIn(stores, store, character, kind);
    return item ? [shown(item)] : [];
  });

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

export const spoiledText = (kind: string, count: number) => `${count} ${kind} in your store has spoiled.`;

type Who = { position: Point; inside?: string; carrying?: Carrying; human?: string };

export type TakePlan =
  | { ok: true; store: string; kind: string; taken: number; left: number; holding: Carrying }
  // Why not: no store in reach; none of that kind in it; the arms hold another kind; they are full; more
  // was asked for than is there.
  | { ok: false; reason: 'noStore' }
  | { ok: false; reason: 'none'; store: string }
  | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying }
  | { ok: false; reason: 'tooMany'; there: number };

/**
 * What taking `kind` from a character's own store would do: all of it, or `count`, up to what the arms
 * hold. `inReach`: the kinds of store within their reach, nearest first; the first that has some is meant.
 */
export function planTake(inReach: string[], stores: Stores, who: Who, kind: string, count?: number): TakePlan {
  if (!who.human || !inReach.length) return { ok: false, reason: 'noStore' };
  const store = inReach.find((s) => storedIn(stores, s, who.human, kind));
  if (!store) return { ok: false, reason: 'none', store: inReach[0] };
  const there = storedIn(stores, store, who.human, kind)!;
  const holding = who.carrying;
  if (holding && holding.kind !== kind) return { ok: false, reason: 'otherKind', holding };
  const room = stackLimit(kind) - (holding?.count ?? 0);
  if (holding && room <= 0) return { ok: false, reason: 'full', holding };
  if (count !== undefined && count > there.count) return { ok: false, reason: 'tooMany', there: there.count };
  const taken = Math.min(count ?? there.count, room);
  return { ok: true, store, kind, taken, left: there.count - taken, holding: together(kind, (holding?.count ?? 0) + taken, holding?.age, there.age) };
}

/** Does it: the store holds less, the arms more. */
export function applyTake(stores: Stores, who: Who, plan: TakePlan & { ok: true }) {
  const there = storedIn(stores, plan.store, who.human, plan.kind)!;
  setStored(stores, plan.store, who.human!, plan.kind, plan.left > 0 ? { ...there, count: plan.left } : undefined);
  who.carrying = plan.holding;
}

/** Puts some of what someone carries in their store, with what is there: as old as the older of them. */
export function addStored(stores: Stores, store: string, character: string, item: Carrying) {
  const there = storedIn(stores, store, character, item.kind);
  setStored(stores, store, character, item.kind, together(item.kind, (there?.count ?? 0) + item.count, there?.age, item.age));
}
