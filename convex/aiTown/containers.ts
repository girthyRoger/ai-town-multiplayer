// Things that hold something (town-ryd.4, town-ryd.6): a barrel holds water, an oven flour and
// water, and a fire the wood it burns (town-8lk.3; fires.ts). `put` moves what a player carries into one within reach; `grab` fills their buckets from
// open water (water.ts) or from a barrel. Both take no time. What is in a thing belongs to nobody
// and stays as it is, also while the town is empty. How much there is is told in words, never in
// numbers: it is judged by eye.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import type { Actor } from './actor';
import { FIRE_PIT, MAX_LOGS, OVEN, addLogs, isLit, logsIn } from './fires';
import { Carrying, Stack, WATER, WOOD, stackLimit, stacksInReach } from './stacks';
import type { ThingDef, ThingState } from './things';
import { withinReach } from './reach';
import { nearestCell } from './vision';

export const BARREL = 'barrel';
export { OVEN };

type Held = 'water' | 'flour';
// What each kind of thing takes and how many of each. Another thing that holds something is a row here.
export const CONTAINERS: Record<string, Partial<Record<Held | typeof WOOD, number>>> = {
  [BARREL]: { water: 25 },
  [OVEN]: { flour: 25, water: 25, [WOOD]: MAX_LOGS },
  [FIRE_PIT]: { [WOOD]: MAX_LOGS },
};
/** How many of a kind of stack a kind of thing holds; 0: it doesn't take it. */
export const capacityOf = (container: string, kind: string) => CONTAINERS[container]?.[kind as Held] ?? 0;

type States = Map<string, ThingState>;
/** Of flour and water: wood burns down, so how much of it there is, is `logsIn` (fires.ts). */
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

/** What is in an oven; whether it is lit is told besides (fires.ts). Only a lit one is ready. */
export type OvenWord = 'empty' | 'has flour, no water' | 'has water, no flour' | 'has flour and water' | 'ready to bake' | 'baking';
export function ovenWord(states: States, id: string, baking: boolean): OvenWord {
  if (baking) return 'baking';
  const flour = heldIn(states, id, 'flour') > 0;
  const water = heldIn(states, id, WATER) > 0;
  return flour && water ? (isLit(states, { id, kind: OVEN }) ? 'ready to bake' : 'has flour and water') : flour ? 'has flour, no water' : water ? 'has water, no flour' : 'empty';
}

type Cell = { x: number; y: number };
type Near = { distance: number; cell: Cell };
// Nearest first, ties north first.
const nearer = (a: Near, b: Near) => a.distance - b.distance || a.cell.y - b.cell.y || a.cell.x - b.cell.x;

/** The things within a player's reach (reach.ts) that are of a kind wanted, nearest first, ties north first. */
export function thingsInReach(things: ThingDef[], who: Actor, wanted: (kind: string) => boolean): ThingDef[] {
  return things
    .filter((t) => wanted(t.kind) && t.area === who.inside && withinReach(who.position, t))
    .map((thing) => ({ thing, ...nearestCell(thing, who.position) }))
    .sort(nearer)
    .map(({ thing }) => thing);
}

// ---------------------------------------------------------------------------
// Put
// ---------------------------------------------------------------------------

export type PutPlan =
  | { ok: true; thing: ThingDef; kind: string; put: number; holding?: Carrying }
  // Why not: nothing carried; more was asked for than is carried; nothing (of that kind) in reach
  // that holds anything; what is in reach doesn't take this; it is full; more than one kind of
  // thing could take it, and none was named.
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'tooMany' | 'none'; holding: Carrying }
  | { ok: false; reason: 'wrongKind' | 'full'; holding: Carrying; into: string }
  | { ok: false; reason: 'which'; holding: Carrying; kinds: string[] };

/** What a put would do. `into`: the kind of thing meant, needed only when several kinds could take it. */
export function planPut(things: ThingDef[], states: States, who: Actor, into?: string, count?: number): PutPlan {
  const holding = who.carrying;
  if (!holding) return { ok: false, reason: 'empty' };
  if (count !== undefined && count > holding.count) return { ok: false, reason: 'tooMany', holding };
  const reach = thingsInReach(things, who, (kind) => (into ? kind === into : kind in CONTAINERS));
  if (!reach.length) return { ok: false, reason: 'none', holding };
  const takes = reach.filter((t) => capacityOf(t.kind, holding.kind) > 0);
  if (!takes.length) return { ok: false, reason: 'wrongKind', holding, into: reach[0].kind };
  const room = (t: ThingDef) => capacityOf(t.kind, holding.kind) - (holding.kind === WOOD ? logsIn(states, t) : heldIn(states, t.id, holding.kind));
  const open = takes.filter((t) => room(t) > 0);
  if (!open.length) return { ok: false, reason: 'full', holding, into: takes[0].kind };
  const kinds = [...new Set(open.map((t) => t.kind))];
  if (kinds.length > 1) return { ok: false, reason: 'which', holding, kinds };
  const put = Math.min(count ?? holding.count, room(open[0]));
  const kept = holding.count - put;
  return { ok: true, thing: open[0], kind: holding.kind, put, ...(kept > 0 ? { holding: { ...holding, count: kept } } : {}) };
}

/** Does the put: the thing holds more, the arms less. */
export function applyPut(states: States, who: Actor, plan: PutPlan & { ok: true }) {
  const { thing, kind, put } = plan;
  if (kind === WOOD) addLogs(states, thing, put);
  else setHeld(states, thing.id, kind, heldIn(states, thing.id, kind) + put);
  if (plan.holding) who.carrying = plan.holding;
  else delete who.carrying;
}

// ---------------------------------------------------------------------------
// Filling buckets
// ---------------------------------------------------------------------------

// Where a player would fill their buckets: a barrel, or open water, which never runs out.
export type WaterSource = { barrel?: ThingDef };

/** The nearest water within reach, ties north first; `open`: the nearest tile of open water there. */
export function waterSource(things: ThingDef[], states: States, who: Actor, open: Cell | undefined): WaterSource | undefined {
  const barrel = thingsInReach(things, who, (kind) => kind === BARREL).find((t) => heldIn(states, t.id, WATER) > 0);
  if (!barrel || !open) return barrel ? { barrel } : open && {};
  const from = nearestCell({ cells: [[open.x, open.y]] }, who.position);
  return nearer(nearestCell(barrel, who.position), from) < 0 ? { barrel } : {};
}

/**
 * Whether a grab is for water rather than for a stack: water was named, or no kind was and water is
 * what is there to take, for one who carries water already or has empty hands and no stack in reach.
 */
export function meansWater(kind: string | undefined, stacks: Iterable<Stack>, who: Actor, source: WaterSource | undefined): boolean {
  if (kind || !source) return kind === WATER;
  return who.carrying ? who.carrying.kind === WATER : !stacksInReach(stacks, who).length;
}

export type FillPlan =
  | { ok: true; source: WaterSource; taken: number; holding: Carrying }
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying };

/** What filling the buckets would do: every free hand, or `count`, or as many as the barrel holds. */
export function planFill(states: States, who: Actor, source: WaterSource | undefined, count?: number): FillPlan {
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
export function applyFill(states: States, who: Actor, plan: FillPlan & { ok: true }) {
  const { barrel } = plan.source;
  if (barrel) setHeld(states, barrel.id, WATER, heldIn(states, barrel.id, WATER) - plan.taken);
  who.carrying = plan.holding;
}
