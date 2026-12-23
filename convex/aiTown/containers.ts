// Things that hold something (town-ryd.4, town-ryd.6): a barrel holds water, an oven flour and
// water. `put` moves what a player carries into one within reach; `grab` fills their buckets from
// open water (water.ts) or from a barrel. `put` also puts into the player's own store (stores.ts).
// Both take no time. What is in a thing belongs to nobody
// and stays as it is, also while the town is empty. How much there is is told in words, never in
// numbers: it is judged by eye.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import { Point } from '../util/types';
import { Carrying, Stack, WATER, stackLimit, stacksInReach } from './stacks';
import type { ThingDef, ThingState } from './things';
import { Stores, addStored, isStore, storeHolds, storedIn } from './stores';
import { nearestCell } from './vision';

export const BARREL = 'barrel';
export const OVEN = 'oven';

type Held = 'water' | 'flour';
// What each kind of thing takes and how many of each. Another thing that holds something is a row here.
export const CONTAINERS: Record<string, Partial<Record<Held, number>>> = {
  [BARREL]: { water: 25 },
  [OVEN]: { flour: 25, water: 25 },
};
/** How many of a kind of stack a kind of thing holds; 0: it doesn't take it. */
export const capacityOf = (container: string, kind: string) => CONTAINERS[container]?.[kind as Held] ?? 0;

type States = Map<string, ThingState>;
export const heldIn = (states: States, id: string, kind: string) => states.get(id)?.[kind as Held] ?? 0;

/** Sets how many of a kind a thing holds. A thing that is as the map starts it has no state. */
export function setHeld(states: States, id: string, kind: string, count: number) {
  const { [kind as Held]: _, ...rest } = states.get(id) ?? { id };
  const next = count > 0 ? { ...rest, [kind]: count } : rest;
  if (Object.keys(next).length > 1) states.set(id, next);
  else states.delete(id);
}

// How full a barrel looks, each word from this share of what it holds.
export const LEVELS = [
  { word: 'full', from: 1 },
  { word: 'nearly full', from: 0.8 },
  { word: 'half full', from: 0.4 },
  { word: 'some water', from: 0 },
] as const;
export type BarrelWord = 'empty' | (typeof LEVELS)[number]['word'];
export const barrelWord = (states: States, id: string): BarrelWord => {
  const share = heldIn(states, id, WATER) / capacityOf(BARREL, WATER);
  return share <= 0 ? 'empty' : LEVELS.find((l) => share >= l.from)!.word;
};

export type OvenWord = 'empty' | 'has flour, no water' | 'has water, no flour' | 'ready to bake' | 'baking';
export function ovenWord(states: States, id: string, baking: boolean): OvenWord {
  if (baking) return 'baking';
  const flour = heldIn(states, id, 'flour') > 0;
  const water = heldIn(states, id, WATER) > 0;
  return flour && water ? 'ready to bake' : flour ? 'has flour, no water' : water ? 'has water, no flour' : 'empty';
}

// `human`: their character, whose store is meant.
type Who = { position: Point; inside?: string; carrying?: Carrying; human?: string };
type Cell = { x: number; y: number };
type Near = { distance: number; cell: Cell };
// Nearest first, ties north first.
const nearer = (a: Near, b: Near) => a.distance - b.distance || a.cell.y - b.cell.y || a.cell.x - b.cell.x;

/** The things a player is next to (or on) that are of a kind wanted, nearest first, ties north first. */
export function thingsInReach(things: ThingDef[], who: Who, wanted: (kind: string) => boolean): ThingDef[] {
  const x = Math.round(who.position.x);
  const y = Math.round(who.position.y);
  return things
    .filter((t) => wanted(t.kind) && t.area === who.inside && t.cells.some(([cx, cy]) => Math.abs(cx - x) <= 1 && Math.abs(cy - y) <= 1))
    .map((thing) => ({ thing, ...nearestCell(thing, who.position) }))
    .sort(nearer)
    .map(({ thing }) => thing);
}

// ---------------------------------------------------------------------------
// Put
// ---------------------------------------------------------------------------

export type PutPlan =
  | { ok: true; thing: ThingDef; put: number; holding?: Carrying }
  // Why not: nothing carried; more was asked for than is carried; nothing (of that kind) in reach
  // that holds anything; what is in reach doesn't take this; it is full; more than one kind of
  // thing could take it, and none was named.
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'tooMany' | 'none'; holding: Carrying }
  | { ok: false; reason: 'wrongKind' | 'full'; holding: Carrying; into: string }
  | { ok: false; reason: 'which'; holding: Carrying; kinds: string[] };

/** How many of a kind of stack a thing takes, and how many more: a store, for this player. */
const takesOf = (thing: ThingDef, kind: string) => capacityOf(thing.kind, kind) || storeHolds(thing.kind, kind);
const heldBy = (thing: ThingDef, states: States, stores: Stores, who: Who, kind: string) =>
  isStore(thing.kind) ? storedIn(stores, thing.kind, who.human, kind)?.count ?? 0 : heldIn(states, thing.id, kind);

/**
 * What a put would do. `into`: the kind of thing meant, needed only when several kinds could take it.
 * `stores`: absent, the player knows of none (an older CLI).
 */
export function planPut(things: ThingDef[], states: States, who: Who, into?: string, count?: number, stores?: Stores): PutPlan {
  const holding = who.carrying;
  if (!holding) return { ok: false, reason: 'empty' };
  if (count !== undefined && count > holding.count) return { ok: false, reason: 'tooMany', holding };
  const holds = (kind: string) => kind in CONTAINERS || (!!stores && !!who.human && isStore(kind));
  const reach = thingsInReach(things, who, (kind) => holds(kind) && (!into || kind === into));
  if (!reach.length) return { ok: false, reason: 'none', holding };
  const takes = reach.filter((t) => takesOf(t, holding.kind) > 0);
  if (!takes.length) return { ok: false, reason: 'wrongKind', holding, into: reach[0].kind };
  const room = (t: ThingDef) => takesOf(t, holding.kind) - heldBy(t, states, stores ?? new Map(), who, holding.kind);
  const open = takes.filter((t) => room(t) > 0);
  if (!open.length) return { ok: false, reason: 'full', holding, into: takes[0].kind };
  const kinds = [...new Set(open.map((t) => t.kind))];
  if (kinds.length > 1) return { ok: false, reason: 'which', holding, kinds };
  const put = Math.min(count ?? holding.count, room(open[0]));
  const kept = holding.count - put;
  return { ok: true, thing: open[0], put, ...(kept > 0 ? { holding: { ...holding, count: kept } } : {}) };
}

/** Does the put: the thing holds more, the arms less. */
export function applyPut(states: States, who: Who, plan: PutPlan & { ok: true }, stores: Stores) {
  const { kind } = who.carrying!;
  if (isStore(plan.thing.kind)) addStored(stores, plan.thing.kind, who.human!, { ...who.carrying!, count: plan.put });
  else setHeld(states, plan.thing.id, kind, heldIn(states, plan.thing.id, kind) + plan.put);
  if (plan.holding) who.carrying = plan.holding;
  else delete who.carrying;
}

/** The kinds of store within a player's reach, nearest first. */
export const storesInReach = (things: ThingDef[], who: Who) => [...new Set(thingsInReach(things, who, isStore).map((t) => t.kind))];

// ---------------------------------------------------------------------------
// Filling buckets
// ---------------------------------------------------------------------------

// Where a player would fill their buckets: a barrel, or open water, which never runs out.
export type WaterSource = { barrel?: ThingDef };

/** The nearest water within reach, ties north first; `open`: the nearest tile of open water there. */
export function waterSource(things: ThingDef[], states: States, who: Who, open: Cell | undefined): WaterSource | undefined {
  const barrel = thingsInReach(things, who, (kind) => kind === BARREL).find((t) => heldIn(states, t.id, WATER) > 0);
  if (!barrel || !open) return barrel ? { barrel } : open && {};
  const from = nearestCell({ cells: [[open.x, open.y]] }, who.position);
  return nearer(nearestCell(barrel, who.position), from) < 0 ? { barrel } : {};
}

/**
 * Whether a grab is for water rather than for a stack: water was named, or no kind was and water is
 * what is there to take, for one who carries water already or has empty hands and no stack in reach.
 */
export function meansWater(kind: string | undefined, stacks: Iterable<Stack>, who: Who, source: WaterSource | undefined): boolean {
  if (kind || !source) return kind === WATER;
  return who.carrying ? who.carrying.kind === WATER : !stacksInReach(stacks, who).length;
}

export type FillPlan =
  | { ok: true; source: WaterSource; taken: number; holding: Carrying }
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying };

/** What filling the buckets would do: every free hand, or `count`, or as many as the barrel holds. */
export function planFill(states: States, who: Who, source: WaterSource | undefined, count?: number): FillPlan {
  const holding = who.carrying;
  if (holding && holding.kind !== WATER) return { ok: false, reason: 'otherKind', holding };
  if (!source) return { ok: false, reason: 'none' };
  const held = holding?.count ?? 0;
  const free = stackLimit(WATER) - held;
  if (holding && free <= 0) return { ok: false, reason: 'full', holding };
  const taken = Math.min(count ?? free, free, source.barrel ? heldIn(states, source.barrel.id, WATER) : Infinity);
  return { ok: true, source, taken, holding: { kind: WATER, count: held + taken } };
}

/** Does it: the buckets fill, a barrel holds less. */
export function applyFill(states: States, who: Who, plan: FillPlan & { ok: true }) {
  const { barrel } = plan.source;
  if (barrel) setHeld(states, barrel.id, WATER, heldIn(states, barrel.id, WATER) - plan.taken);
  who.carrying = plan.holding;
}
