// What a character has to trade with (town-3fb.14): what is in their arms and in their own stores together, wherever the
// two of them stand, so that a trade is not held to an armful. What they give leaves the arms first; what they get goes
// into the arms, where those are free or hold that kind, and what the arms can't take goes into a store.
//
// The rules here work on plain data and change nothing: a plan holds what is left where, and `applySwap` sets it.
import type { Actor } from './actor';
import { STORES, Stores, setStored, storeHolds, storedIn } from './stores';
import { Carrying, stackLimit, together } from './stacks';

/** What they have of a kind: how many, and as one stack of so many of it (`part`), taken from the arms first. */
const inStores = (stores: Stores, who: Actor, kind: string) =>
  Object.keys(STORES).flatMap((store) => {
    const item = storedIn(stores, store, who.human, kind);
    return item ? [{ store, item }] : [];
  });
export const countHeld = (stores: Stores, who: Actor, kind: string) =>
  (who.carrying?.kind === kind ? who.carrying.count : 0) + inStores(stores, who, kind).reduce((sum, { item }) => sum + item.count, 0);

/** What someone has once `count` of a kind has left them, and that as one stack. They have as many. */
function without(stores: Stores, who: Actor, kind: string, count: number) {
  let left = count;
  const parts: Carrying[] = [];
  const cut = (item: Carrying): Carrying | undefined => {
    const n = Math.min(left, item.count);
    if (n) parts.push({ ...item, count: n });
    left -= n;
    return item.count > n ? { ...item, count: item.count - n } : undefined;
  };
  const carrying = who.carrying?.kind === kind ? cut(who.carrying) : who.carrying;
  const stored = inStores(stores, who, kind).map(({ store, item }) => ({ store, kind, item: cut(item) }));
  return { carrying, stored, part: together(kind, ...parts) };
}
/** So many of a kind as they would hand it over, as one stack: its age is that of what leaves them. */
export const partOf = (stores: Stores, who: Actor, { kind, count }: Carrying): Carrying => without(stores, who, kind, count).part;

/** What someone has after a trade: their arms, what changed in their stores, and what went into those of what they got. */
export type Swap = { carrying?: Carrying; stored: Array<{ store: string; kind: string; item?: Carrying }>; intoStore?: { kind: string; count: number } };

/** What giving and getting would leave them with; undefined: they have no room for what they get. */
export function planSwap(stores: Stores, who: Actor, gives: Carrying | undefined, gets: Carrying | undefined): Swap | undefined {
  const { carrying, stored } = gives ? without(stores, who, gives.kind, gives.count) : { carrying: who.carrying, stored: [] };
  if (!gets) return { carrying, stored };
  const { kind } = gets;
  const inArms = !carrying || carrying.kind === kind ? Math.min(gets.count, Math.max(0, stackLimit(kind) - (carrying?.count ?? 0))) : 0;
  const after: Swap = { carrying: inArms ? together(kind, carrying, { ...gets, count: inArms }) : carrying, stored };
  let left = gets.count - inArms;
  if (left) after.intoStore = { kind, count: left };
  for (const store of who.human ? Object.keys(STORES) : []) {
    const changed = after.stored.find((s) => s.store === store && s.kind === kind);
    const there = changed ? changed.item : storedIn(stores, store, who.human, kind);
    const put = Math.min(left, Math.max(0, storeHolds(store, kind) - (there?.count ?? 0)));
    if (!put) continue;
    left -= put;
    after.stored = [...after.stored.filter((s) => s !== changed), { store, kind, item: together(kind, there, { ...gets, count: put }) }];
  }
  return left ? undefined : after;
}

/** Does it. */
export function applySwap(stores: Stores, who: Actor, { carrying, stored }: Swap) {
  if (carrying) who.carrying = carrying;
  else delete who.carrying;
  for (const { store, kind, item } of stored) setStored(stores, store, who.human!, kind, item);
}
