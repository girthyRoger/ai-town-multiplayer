// The life of what stands (epics town-beo and town-b4k): it wears with use, is repaired, and is given up when nobody uses it
// for long. Equipment wears by each thing made at it, a building by each town day on which something in it is used, and
// furniture by each on which someone sleeps in that home (town-eno.28), which takes its wear along as it is carried:
// never by time alone (town-8lk.36). It works as well as new until it is worn out, and then not at all until it is
// repaired, but it never falls down from wear.
//
// How much of something is used up is its `wear`, with the states of things (things.ts), of what the map has as of what
// players built. How long nobody has used it is `idleFor` (placed.ts). Neither number is told: the word for wear is (wear.ts).
//
// The rules here work on plain data, as in building.ts, so the engine and the player API decide in the same way. The
// commands are in upkeepCommands.ts, and what the engine does in upkeepWork.ts.
import type { Actor } from './actor';
import { buildingOf } from './areas';
import { toolFor } from './belt';

import { isCuring } from './curing';
import { BUILDS, LEAN_TO, Lapsed, STRAW_BED, WORKBENCH } from './builds';
import { Clock, DAY_MS, timeOfDay } from './clock';
import { thingsInReach } from './containers';
import { FIRE_PIT, OVEN, STOVE } from './fires';
import { ANVIL, FURNACE, MILLSTONE, SAW_BENCH } from './fittings';
import { LASTS, isBetter, isFurniture } from './furniture';
import type { Placed } from './placed';
import { HOUSE_WOOD, PUBLIC_HOUSE_ID, RUN_DOWN_HOUSE } from './publicHouse';
import { RECIPES } from './recipeTable';
import { Carrying, WOOD } from './stacks';
import type { ThingDef, ThingState } from './things';
import { isShelter } from './shelter';
import { WORN_OUT } from './wear';

type States = Map<string, ThingState>;
type AllPlaced = Map<string, Placed>;

// ---------------------------------------------------------------------------
// Wear
// ---------------------------------------------------------------------------

/** How much of equipment one thing made at it uses up, and of a building one town day on which something in it is used, in percent. Trial numbers (town-beo.2). */
export const WEARS = { make: 1, day: 1 };

export const wearOf = (states: ReadonlyMap<string, ThingState>, id: string) => states.get(id)?.wear ?? 0;

type Worn = Pick<ThingDef, 'id' | 'kind'>;
/** How worn something is in each kind of goods that it is repaired with. It is as worn as what is worn the most. */
const wearIn = (states: ReadonlyMap<string, ThingState>, { id, kind }: Worn): Record<string, number> => {
  const { wear = 0, mended = [] } = states.get(id) ?? {};
  return Object.fromEntries(Object.keys(repairOf(kind)?.takes ?? {}).map((goods) => [goods, mended.find((m) => m.kind === goods)?.wear ?? wear]));
};

/** Sets how worn something is, by the kinds of goods; one that is as new has no wear, and with nothing else to say no state. */
function setWear(states: States, id: string, by: Record<string, number>) {
  const { wear: _, mended: __, ...rest } = states.get(id) ?? { id };
  // What is left of thirds and the like is none.
  const each = Object.entries(by).map(([kind, wear]) => ({ kind, wear: wear > 1e-6 ? Math.min(WORN_OUT, wear) : 0 }));
  const wear = Math.max(0, ...each.map((e) => e.wear));
  const mended = each.filter((e) => e.wear < wear);
  if (wear) states.set(id, { ...rest, wear, ...(mended.length ? { mended } : {}) });
  else if (Object.keys(rest).length > 1) states.set(id, rest);
  else states.delete(id);
}
/** It is used up by so much more, in all that it is built of. */
const wearBy = (states: States, thing: Worn, more: number) =>
  setWear(states, thing.id, Object.fromEntries(Object.entries(wearIn(states, thing)).map(([goods, wear]) => [goods, wear + more])));

/** Something was made at a thing. A campfire, and what else is not repaired, does not wear. */
export function wearByMaking(states: States, thing: Worn) {
  if (repairOf(thing.kind)) wearBy(states, thing, WEARS.make);
}

/** Someone lies down in a building: each piece of furniture that is placed there wears by it, once a town day (town-eno.28). */
export function wearFurniture({ placed, things, clock }: { placed: AllPlaced; things: States; clock?: Clock }, building: string | undefined) {
  if (building === undefined) return;
  const { day } = timeOfDay(clock);
  for (const piece of [...placed.values()]) {
    if (piece.area !== building || piece.site || !isFurniture(piece.kind) || piece.usedDay === day) continue;
    wearBy(things, piece, WORN_OUT / LASTS[isBetter(piece.kind) ? 'better' : 'simple']);
    placed.set(piece.id, { ...piece, usedDay: day });
  }
}
/** How a placed piece has worn, as it is carried: `wear` and `mended` of goods (stacks.ts). */
export function wearCarried(states: ReadonlyMap<string, ThingState>, id: string): Pick<Carrying, 'wear' | 'mended'> {
  const { wear, mended } = states.get(id) ?? {};
  return { ...(wear ? { wear } : {}), ...(mended ? { mended } : {}) };
}
/** A piece that was carried is placed, as worn as it was. */
export function setWearCarried(states: States, id: string, { wear, mended }: Carrying) {
  if (wear) states.set(id, { ...(states.get(id) ?? { id }), wear, ...(mended ? { mended } : {}) });
}

/** What about a thing is worn out, so that it can't be used: it, or the building that it is in; undefined: neither. Furniture is used all the same, and only does no more for the home (comfort.ts). */
export function wornOutAt(states: ReadonlyMap<string, ThingState>, { id, kind, area, near }: Pick<ThingDef, 'id' | 'kind' | 'area' | 'near'>): 'thing' | 'building' | undefined {
  if (!isFurniture(kind) && wearOf(states, id) >= WORN_OUT) return 'thing';
  // `near`: what is fitted under a building's roof, and not into a room, is by that building (mapNow.ts).
  // The public house while it is run-down is used all the same (publicHouse.ts).
  return [buildingOf(area), near].some((building) => building !== undefined && building !== PUBLIC_HOUSE_ID && wearOf(states, building) >= WORN_OUT) ? 'building' : undefined;
}

/** Nobody has left a thing now, nor the building it is in. */
export function careFor(placed: AllPlaced, id: string) {
  for (const each of [id, placed.get(id)?.area]) if (each !== undefined && placed.has(each)) placed.set(each, { ...placed.get(each)!, idleFor: 0 });
}

/**
 * Someone used a thing: made something at it, slept in it, put goods into it or took them out, dealt at it. Whatever lets players use a
 * thing calls this, of a thing of the map too, for which it does nothing. Nobody has left it now, nor the building it is in,
 * which wears by it, once a town day.
 */
export function usePlaced({ placed, things, clock }: { placed: AllPlaced; things: States; clock?: Clock }, id: string) {
  careFor(placed, id);
  const building = placed.get(placed.get(id)?.area ?? '');
  const { day } = timeOfDay(clock);
  if (!building || building.usedDay === day) return;
  wearBy(things, building, WEARS.day);
  placed.set(building.id, { ...building, usedDay: day });
}

// ---------------------------------------------------------------------------
// Repair
// ---------------------------------------------------------------------------

/** Of what something is built of, this share repairs it from worn out to as new (town-beo.1). */
export const REPAIR_SHARE = 0.5;
/** What repairs a thing from worn out to as new: so many of each kind of goods. `tool`: only with a hammer; absent: with bare hands. */
export type Repair = { takes: Record<string, number>; tool?: 'hammer' };
// Of what comes with a building, or with the town, and was never built by itself. Trial numbers.
const LOGS: Repair = { takes: { [WOOD]: 10 }, tool: 'hammer' };
const PLANKS: Repair = { takes: { plank: 10 }, tool: 'hammer' };
const EQUIPMENT = (): Record<string, Repair> => ({
  [STOVE]: { takes: { [WOOD]: 10 } },
  [FURNACE]: LOGS,
  [ANVIL]: LOGS,
  [SAW_BENCH]: LOGS,
  [MILLSTONE]: PLANKS,
  [OVEN]: PLANKS,
});

/**
 * How a kind of thing is repaired; undefined: it does not wear. A building takes half of all that it is built of, its nails and a
 * sawmill's blade too (the owner's decision, town-beo.1), of an odd number the greater half; and so does furniture of what it is made
 * of. As the arms hold goods of one kind, each kind is worked in by itself, in any order.
 */
export function repairOf(kind: string): Repair | undefined {
  // Straw is laid anew, and what is over it never wears; nor does a barrel in which food is put by.
  if (kind === FIRE_PIT || isShelter(kind) || isCuring(kind)) return undefined;
  // Told in full wherever it is told, so it is in no book (`repairs`).
  if (kind === RUN_DOWN_HOUSE) return { takes: { [WOOD]: HOUSE_WOOD } };
  const built = isFurniture(kind) ? { takes: RECIPES[kind].takes, tool: 'hammer' as const } : BUILDS[kind];
  if (!built) return EQUIPMENT()[kind];
  return { takes: Object.fromEntries(Object.entries(built.takes).map(([goods, count]) => [goods, Math.ceil(count * REPAIR_SHARE)])), ...(built.tool ? { tool: built.tool } : {}) };
}
/** Every kind that wears, with what repairs it, but for furniture, of which the share is told. */
export const repairs = (): Record<string, Repair> => Object.fromEntries([...Object.keys(BUILDS), ...Object.keys(EQUIPMENT())].flatMap((kind) => (repairOf(kind) ? [[kind, repairOf(kind)!]] : [])));

/** How much of its wear, in goods of a kind, one of them takes off. */
const byPiece = (kind: string, goods: string) => WORN_OUT / repairOf(kind)!.takes[goods];
/** Whether it is worn by as much as one of these goods takes off, so that none of it is wasted. */
export const wantsPiece = (states: ReadonlyMap<string, ThingState>, thing: Worn, goods: string | undefined) => {
  const worn = goods === undefined ? undefined : wearIn(states, thing)[goods];
  return worn !== undefined && worn >= byPiece(thing.kind, goods!) - 1e-6;
};

/** Why someone can't work on the repair of a thing; undefined: they can. */
export function whyNoRepair(states: ReadonlyMap<string, ThingState>, thing: Worn, who: Pick<Actor, 'belt' | 'carrying'>): 'notWorn' | 'noMaterials' | 'enough' | 'noHammer' | undefined {
  const { tool } = repairOf(thing.kind)!;
  if (!wearOf(states, thing.id)) return 'notWorn';
  const worn = wearIn(states, thing)[who.carrying?.kind ?? ''];
  if (worn === undefined) return 'noMaterials';
  // As new in that, and not in the rest.
  if (!worn) return 'enough';
  return tool && !toolFor(who, 'hammering') ? 'noHammer' : undefined;
}

export type RepairRefused = { reason: 'already' | 'talking' | 'none' } | { reason: NonNullable<ReturnType<typeof whyNoRepair>>; kind: string };
export type RepairPlan = { ok: true; thing: ThingDef } | ({ ok: false } & RepairRefused);
/** What someone would repair: of what wears in reach the most worn that they can, the nearest of those as worn. */
export function planRepair(things: ThingDef[], states: ReadonlyMap<string, ThingState>, who: Actor): RepairPlan {
  const worn = thingsInReach(things, who, (kind) => !!repairOf(kind)).sort((a, b) => wearOf(states, b.id) - wearOf(states, a.id));
  if (!worn.length) return { ok: false, reason: 'none' };
  const why = worn.map((thing) => whyNoRepair(states, thing, who));
  const first = why.indexOf(undefined);
  return first < 0 ? { ok: false, reason: why[0]!, kind: worn[0].kind } : { ok: true, thing: worn[first] };
}

/** A piece out of the arms is worked in: it is less worn in goods of that kind, or, by the last, as new. */
export function repairPiece(states: States, thing: Worn, who: Actor) {
  const { kind, count } = who.carrying!;
  if (count > 1) who.carrying = { ...who.carrying!, count: count - 1 };
  else delete who.carrying;
  const worn = wearIn(states, thing);
  setWear(states, thing.id, { ...worn, [kind]: worn[kind] - byPiece(thing.kind, kind) });
}

// ---------------------------------------------------------------------------
// Given up
// ---------------------------------------------------------------------------

/** Game time that nobody uses something of someone's until it is nobody's, and what it is then. Trial numbers (town-p59.4, town-b4k.8). */
export const UNUSED: Record<'workbench' | 'barrel' | 'building', { ms: number; now: 'anyones' | 'abandoned' }> = {
  workbench: { ms: 3 * DAY_MS, now: 'anyones' },
  // What is put by in one is for later, as for a whole winter.
  barrel: { ms: 28 * DAY_MS, now: 'anyones' },
  building: { ms: 7 * DAY_MS, now: 'abandoned' },
};
export const unusedOf = (kind: string) => (kind === WORKBENCH || kind === STRAW_BED ? UNUSED.workbench : isCuring(kind) ? UNUSED.barrel : BUILDS[kind]?.classId || kind === LEAN_TO ? UNUSED.building : undefined);
/** By kind of what is built: how long it stands unused before anyone may take it down. For the books. */
export const unusedMs = (): Record<string, number> => Object.fromEntries(Object.keys(BUILDS).flatMap((kind) => (unusedOf(kind) ? [[kind, unusedOf(kind)!.ms]] : [])));
/** What something that stands, and has an owner, is as nobody has used it for so long; undefined: still theirs. */
export function givenUp({ kind, site, owner, idleFor }: Pick<Placed, 'kind' | 'site' | 'owner' | 'idleFor'>): (typeof UNUSED)['building']['now'] | undefined {
  const unused = unusedOf(kind);
  return !site && owner && unused && idleFor >= unused.ms ? unused.now : undefined;
}
