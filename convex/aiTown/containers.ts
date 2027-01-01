// Things that hold something (town-ryd.4, town-ryd.6): a barrel holds water, an oven, a stove and a fire pit what
// something is made of there (town-eno.9; recipeTable.ts), and a fire the wood it burns (town-8lk.3; fires.ts). `put` moves what a player carries into one within reach; `grab` fills their buckets from
// open water (water.ts) or from a barrel. Both take no time. What is in a thing is for whoever may use it to make something of,
// and food among it ages as it does on the ground there; but whoever put it there can take it out again with `grab`, whatever they may use
// by now, and whose the thing is can take out all of it (`mayEmpty`, homes.ts); nobody else can. How much there is is told in words, never in numbers: it is judged by eye. Only the food on a table is counted.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import { FOODS_CONTRACT, knows } from '../contract';
import type { Actor } from './actor';
import { NoRoom, Taking, roomFor, take, taking } from './belt';
import { bring, wantsOf } from './building';
import { BUILDING_SITE, WORKBENCH } from './builds';
import { ANVIL, FURNACE } from './fittings';
import { FIREPLACE, FIRES, FIRE_PIT, MAX_LOGS, OVEN, STOVE, addLogs, burnsLogs, isLit, logsIn } from './fires';
import { CURES, CURES_IN, CURING_HOLDS, PICKLING_BARREL, SALTING_BARREL, curedIn, isCuring, takenByCuring } from './curing';
import { FOODS } from './foods';
import { TABLE } from './furniture';
import { Recipe, madeIn } from './recipeTable';
import { armsHold } from './body';
import { Carrying, SALT, Stack, WATER, WOOD, aged, knowsStack, stacksInReach, together } from './stacks';
import type { ThingDef, ThingState } from './things';
import type { Placed } from './placed';
import type { FeeDue, NotLet, Unpaid } from './rents';
import { PutBy, notePut, noteTaken, takeableOf } from './putBy';
import { withinReach } from './reach';
import { nearestCell } from './vision';

export const BARREL = 'barrel';
export { OVEN };

// How many of each kind a thing holds.
const HOLDS = 25;
const TABLE_HOLDS = 10;
/** Of each kind of goods that something is made of there (recipeTable.ts). */
const goodsFor = (container: string) => Object.fromEntries(madeIn(container).flatMap(([, recipe]) => goodsOf(recipe).map((kind) => [kind, HOLDS])));
/** All that one recipe can be made of: what it takes, and what does as well. */
const goodsOf = ({ takes, accepts = {} }: Recipe) => [...Object.keys(takes), ...Object.values(accepts).flat()];
// What each kind of thing takes and how many of each. Another thing that holds something is a row here.
export const CONTAINERS: Record<string, Record<string, number>> = {
  [BARREL]: { [WATER]: HOLDS },
  [OVEN]: { ...goodsFor(OVEN), [WOOD]: MAX_LOGS },
  [FIRE_PIT]: { ...goodsFor(FIRE_PIT), [WOOD]: MAX_LOGS },
  [FIREPLACE]: { ...goodsFor(FIREPLACE), [WOOD]: MAX_LOGS },
  [STOVE]: { ...goodsFor(STOVE), [WOOD]: MAX_LOGS },
  // Neither burns logs (fires.ts): the wood in them is goods as the rest is.
  [FURNACE]: goodsFor(FURNACE),
  [ANVIL]: goodsFor(ANVIL),
  // What furniture is made of. Tools of wood are made out of the arms.
  [WORKBENCH]: goodsFor(WORKBENCH),
  [SALTING_BARREL]: takenByCuring(SALTING_BARREL),
  [PICKLING_BARREL]: takenByCuring(PICKLING_BARREL),
  // Food set out to be eaten (town-eno.23): so many pieces in all, of whatever kinds, in plain view and for anyone.
  [TABLE]: Object.fromEntries(Object.keys(FOODS).map((kind) => [kind, TABLE_HOLDS])),
};
/** How many pieces of all kinds together a kind of thing holds, where that is what counts. */
export const HOLDS_IN_ALL: Record<string, number> = { [TABLE]: TABLE_HOLDS };
/** How many of a kind of stack a kind of thing holds; 0: it doesn't take it. */
export const capacityOf = (container: string, kind: string) => CONTAINERS[container]?.[kind] ?? 0;
/** Whether a CLI is told that a kind of thing takes a kind of goods: it knows something that is made of them there, or they are for the fire. */
export const knowsTaken = (contract: string | undefined, container: string, kind: string) => {
  const uses = madeIn(container).filter(([, recipe]) => goodsOf(recipe).includes(kind));
  return capacityOf(container, kind) > 0 && (!uses.length || uses.some(([makes]) => knowsStack(contract, makes)));
};

type States = Map<string, ThingState>;
// Flour and water have fields of their own in what is saved, as they had before there was anything else to put in; the rest is in `holds`.
const isOwnField = (kind: string): kind is 'flour' | 'water' => kind === 'flour' || kind === WATER;
/** Whether what is put in is for its fire (fires.ts). */
const isLogs = (container: string, kind: string) => kind === WOOD && burnsLogs(container);
/** Of all but the wood of a fire, which burns down: how much of it there is, is `logsIn` (fires.ts). */
export const heldIn = (states: States, id: string, kind: string) =>
  (isOwnField(kind) ? states.get(id)?.[kind] : states.get(id)?.holds?.find((h) => h.kind === kind)?.count) ?? 0;

/** How old it is, of what spoils (stacks.ts); undefined: it is fresh, or none is there. */
const ageOf = (states: States, id: string, kind: string) => states.get(id)?.holds?.find((h) => h.kind === kind)?.age;

/** Sets how many of a kind a thing holds, and how old they are: as old as those there, if it is not said. A thing that is as the map starts it has no state. */
export function setHeld(states: States, id: string, kind: string, count: number, age = ageOf(states, id, kind)) {
  const next: ThingState = { ...(states.get(id) ?? { id }) };
  if (isOwnField(kind)) {
    if (count > 0) next[kind] = count;
    else delete next[kind];
  } else {
    const others = (next.holds ?? []).filter((h) => h.kind !== kind);
    if (count > 0) next.holds = [...others, { kind, count, ...(age ? { age } : {}) }];
    else if (others.length) next.holds = others;
    else delete next.holds;
  }
  if (Object.keys(next).length > 1) states.set(id, next);
  else states.delete(id);
}
/** Some more of a kind is in a thing, together with what was there, as on the ground. */
function addHeld(states: States, id: string, { kind, count, age }: Carrying) {
  const all = together(kind, { count: heldIn(states, id, kind), age: ageOf(states, id, kind) }, { count, age });
  setHeld(states, id, kind, all.count, all.age ?? 0);
}
/** Of a barrel in which both lie: what is to be salted, and as much salt, are in salt from now on. It answers how many. */
function startCuring(states: States, { id, kind }: Pick<ThingDef, 'id' | 'kind'>): number {
  const makes = curedIn(kind);
  if (!makes) return 0;
  const { of } = CURES[makes];
  const count = Math.min(heldIn(states, id, of), heldIn(states, id, SALT));
  if (!count) return 0;
  for (const used of [of, SALT]) setHeld(states, id, used, heldIn(states, id, used) - count);
  const state = states.get(id) ?? { id };
  states.set(id, { ...state, curing: [...(state.curing ?? []), { makes, count, left: CURES_IN }] });
  return count;
}
/** How many are in salt in a thing. */
export const inSalt = (states: States, id: string) => (states.get(id)?.curing ?? []).reduce((sum, { count }) => sum + count, 0);
/** What is in salt, by who put it in (putBy.ts): it is their own again once it is ready. */
const SALTED_BY = (makes: string) => `${makes} to be`;
/** Game time passes for what is in salt: what is ready lies in there with the rest. */
function tickCuring(states: States, id: string, dt: number, putBy?: PutBy) {
  for (;;) {
    const { curing: [first, ...others] = [], ...state } = states.get(id)!;
    if (!first) return;
    if (first.left > dt) {
      states.set(id, { ...state, curing: [first, ...others].map((b) => ({ ...b, left: b.left - dt })) });
      return;
    }
    const { makes, count } = first;
    if (putBy) notePut(putBy, id, makes, heldIn(states, id, makes), noteTaken(putBy, id, SALTED_BY(makes), inSalt(states, id), count));
    states.set(id, { ...state, ...(others.length ? { curing: others } : {}) });
    setHeld(states, id, makes, heldIn(states, id, makes) + count);
  }
}

/** Game time passes for the food in things, as for what lies on the ground beside them; what has spoiled is gone. `isIndoors`: whether a thing is in a room; `putBy`: whose it is, where that is kept. */
export function tickHeld(states: States, dt: number, isIndoors: (id: string) => boolean, putBy?: PutBy) {
  for (const { id, holds = [], curing } of [...states.values()]) {
    if (curing && dt > 0) tickCuring(states, id, dt, putBy);
    for (const item of holds) {
      const older = aged(item, dt, isIndoors(id));
      if (older !== item) setHeld(states, id, item.kind, older ? item.count : 0, older?.age);
    }
  }
}
/** The kinds of goods that lie in a thing, but for the wood of its fire, as a CLI is told them: never how many. */
export const goodsIn = (states: States, { id, kind: container }: Pick<ThingDef, 'id' | 'kind'>, contract: string | undefined) =>
  Object.keys(CONTAINERS[container] ?? {}).filter((kind) => !isLogs(container, kind) && heldIn(states, id, kind) > 0 && knowsTaken(contract, container, kind));

/** The goods that lie in a thing: not the water, nor the logs of its fire, which burn down. */
export const goodsHeld = (states: States, { id, kind }: Pick<ThingDef, 'id' | 'kind'>) => allIn(states, { id, kind }).filter((g) => g.kind !== WATER && !isLogs(kind, g.kind));
/** How many more of a kind there is room for in a thing. */
function roomIn(states: States, thing: ThingDef, kind: string): number {
  if (isLogs(thing.kind, kind)) return capacityOf(thing.kind, kind) - logsIn(states, thing);
  // All the food in there together, and the salt beside it.
  if (isCuring(thing.kind) && kind !== SALT) return CURING_HOLDS - goodsHeld(states, thing).reduce((sum, g) => sum + (g.kind === SALT ? 0 : g.count), 0);
  const inAll = HOLDS_IN_ALL[thing.kind];
  if (inAll !== undefined) return inAll - allIn(states, thing).reduce((sum, { count }) => sum + count, 0);
  return capacityOf(thing.kind, kind) - heldIn(states, thing.id, kind);
}
/** All that lies in a thing, what is in salt as it went in, and the logs of its fire that do not burn yet. */
export function allIn(states: States, { id, kind }: Pick<ThingDef, 'id' | 'kind'>): Carrying[] {
  const { flour = 0, water = 0, holds = [], curing = [], burnsFor = 0 } = states.get(id) ?? {};
  const logs = burnsLogs(kind) ? Math.floor(burnsFor / FIRES[kind].logMs) : 0;
  return [{ kind: 'flour', count: flour }, { kind: WATER, count: water }, ...holds, ...curing.map(({ makes, count }) => ({ kind: CURES[makes].of, count })), { kind: WOOD, count: logs }].filter(({ count }) => count > 0);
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

/** Whether someone is baking at an oven. What is in it is told beside that (`goodsIn`), and so is whether it is lit (fires.ts). */
export type OvenWord = 'free' | 'baking' | OvenWordBefore;
/** For a CLI from before the foods of town-eno.9, which is told of no `goodsIn`: what is in it, of what bread is made of. Only a lit one is ready. */
type OvenWordBefore = 'empty' | 'has flour, no water' | 'has water, no flour' | 'has flour and water' | 'ready to bake';
export function ovenWord(states: States, id: string, baking: boolean, contract: string | undefined): OvenWord {
  if (baking) return 'baking';
  if (knows(contract, FOODS_CONTRACT)) return 'free';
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
/** Of the things in reach that would do, nearest first, those that they may use (rents.ts); with none, what is in the way at the nearest. */
export function usable(reach: ThingDef[], feeDue: FeeDue): { ok: true; reach: ThingDef[] } | Unpaid | NotLet {
  const open = reach.filter((t) => !feeDue(t));
  return open.length || !reach.length ? { ok: true, reach: open } : feeDue(reach[0])!;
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
  // `built`: what is built at the site that has no use for it.
  | { ok: false; reason: 'wrongKind' | 'full'; holding: Carrying; into: string; built?: string }
  | { ok: false; reason: 'which'; holding: Carrying; kinds: string[] }
  // It is somebody's, and not let to them, or not paid for today.
  | Unpaid
  | NotLet;

/**
 * What a put would do. `into`: the kind of thing meant, needed only when several kinds could take it. `isTaken`: what
 * they are told that a kind of thing takes (`knowsTaken`); the engine leaves nothing out. `placed`: what players put up,
 * for the building sites, which take what they are built of; absent: none is told of, and nothing is put into one. `feeDue`:
 * what is in the way of their using a thing (rents.ts); what the town has itself, all may load.
 */
export function planPut(
  things: ThingDef[],
  states: States,
  who: Actor,
  into?: string,
  count?: number,
  isTaken: (container: string, kind: string) => boolean = (container, kind) => capacityOf(container, kind) > 0,
  placed?: ReadonlyMap<string, Placed>,
  feeDue: FeeDue = () => undefined,
): PutPlan {
  const holding = who.carrying;
  if (!holding) return { ok: false, reason: 'empty' };
  if (count !== undefined && count > holding.count) return { ok: false, reason: 'tooMany', holding };
  const reach = thingsInReach(things, who, (kind) => (into ? kind === into : kind in CONTAINERS || (!!placed && kind === BUILDING_SITE)));
  if (!reach.length) return { ok: false, reason: 'none', holding };
  const wanted = (t: ThingDef) => (t.kind === BUILDING_SITE ? wantsOf(placed?.get(t.id), holding.kind) : undefined);
  const all = reach.filter((t) => wanted(t) ?? isTaken(t.kind, holding.kind));
  if (!all.length) {
    const built = placed?.get(reach[0].id)?.kind;
    return { ok: false, reason: 'wrongKind', holding, into: reach[0].kind, ...(reach[0].kind === BUILDING_SITE && built ? { built } : {}) };
  }
  const takes = all.filter((t) => !feeDue(t)?.owner);
  if (!takes.length) return feeDue(all[0])!;
  const room = (t: ThingDef) => wanted(t) ?? roomIn(states, t, holding.kind);
  const open = takes.filter((t) => room(t) > 0);
  if (!open.length) return { ok: false, reason: 'full', holding, into: takes[0].kind };
  const kinds = [...new Set(open.map((t) => t.kind))];
  if (kinds.length > 1) return { ok: false, reason: 'which', holding, kinds };
  const put = Math.min(count ?? holding.count, room(open[0]));
  const kept = holding.count - put;
  return { ok: true, thing: open[0], kind: holding.kind, put, ...(kept > 0 ? { holding: { ...holding, count: kept } } : {}) };
}

/** Does the put: the thing holds more, the arms less. */
export function applyPut(states: States, who: Actor, plan: PutPlan & { ok: true }, placed: Map<string, Placed>, putBy?: PutBy) {
  const { thing, kind, put } = plan;
  if (thing.kind === BUILDING_SITE) bring(placed, thing.id, kind, put);
  else if (isLogs(thing.kind, kind)) addLogs(states, thing, put);
  else addHeld(states, thing.id, { ...who.carrying!, count: put });
  if (isCuring(thing.kind)) {
    const makes = curedIn(thing.kind)!;
    const { of } = CURES[makes];
    const [there, before] = [heldIn(states, thing.id, of), inSalt(states, thing.id)];
    const started = startCuring(states, thing);
    if (started && putBy) notePut(putBy, thing.id, SALTED_BY(makes), before, noteTaken(putBy, thing.id, of, there, started));
  }
  if (plan.holding) who.carrying = plan.holding;
  else delete who.carrying;
}

// ---------------------------------------------------------------------------
// Taking back
// ---------------------------------------------------------------------------

/** Whether what is put into a thing stays the goods of whoever put it there: not water, which is nobody's, nor logs, which burn, nor what a site is built of. */
export const staysTheirs = (container: string, kind: string) => capacityOf(container, kind) > 0 && kind !== WATER && !isLogs(container, kind);

export type TakeBackPlan =
  // `left`: how many of theirs are in there still.
  | ({ ok: true; from: ThingDef; kind: string; taken: number; left: number } & Taking)
  // Why not: none of it is in anything in reach; what is, others put there; they put in fewer, or, where they may take `all`, there are fewer; there is no room in the arms.
  | { ok: false; reason: 'none'; kind: string }
  | { ok: false; reason: 'notYours'; kind: string; into: string }
  | { ok: false; reason: 'fewer'; kind: string; into: string; left: number; all: boolean }
  | NoRoom;

/**
 * What taking a kind of goods back out of the nearest thing in reach that has some of theirs would do: all that they put in and
 * is still there, or `count` of it, up to what the arms hold. What is let or paid for is not asked: it is theirs. `mayEmpty`:
 * whether all that is in a thing is theirs to take, whoever put it there; what they put in themselves goes first.
 */
export function planTakeBack(things: ThingDef[], states: States, putBy: PutBy, who: Actor, kind: string, count: number | undefined, mayEmpty: (thing: ThingDef) => boolean): TakeBackPlan {
  const holders = thingsInReach(things, who, (container) => staysTheirs(container, kind)).filter((t) => heldIn(states, t.id, kind) > 0);
  if (!holders.length) return { ok: false, reason: 'none', kind };
  const ownIn = (t: ThingDef) => takeableOf(putBy, t.id, kind, heldIn(states, t.id, kind), who.human, mayEmpty(t));
  const from = holders.find(ownIn);
  if (!from) return { ok: false, reason: 'notYours', kind, into: holders[0].kind };
  const own = ownIn(from);
  const age = ageOf(states, from.id, kind);
  if (count !== undefined && count > own) return { ok: false, reason: 'fewer', kind, into: from.kind, left: own, all: mayEmpty(from) };
  const room = roomFor(who, kind);
  if (!room.ok) return room;
  const taken = Math.min(count ?? own, room.room);
  return { ok: true, from, kind, taken, left: own - taken, ...taking(who, { kind, count: taken, ...(age ? { age } : {}) }, room.onto) };
}

/** Does it: the thing holds less, the arms more. */
export function applyTakeBack(states: States, putBy: PutBy, who: Actor, plan: TakeBackPlan & { ok: true }) {
  const { from, kind, taken } = plan;
  const there = heldIn(states, from.id, kind);
  noteTaken(putBy, from.id, kind, there, taken, who.human);
  setHeld(states, from.id, kind, there - taken);
  take(who, plan);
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
  const free = armsHold(who, WATER) - held;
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
