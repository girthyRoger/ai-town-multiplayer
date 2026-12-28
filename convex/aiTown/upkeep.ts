// The life of what stands (epics town-beo and town-b4k): it wears with use, is repaired, and is given up when nobody uses it
// for long. Equipment wears by each thing made at it, and a building by each town day on which something in it is used:
// never by time alone (town-8lk.36). It works as well as new until it is worn out, and then not at all until it is
// repaired, but it never falls down from wear.
//
// How much of something is used up is its `wear`, with the states of things (things.ts), of what the map has as of what
// players built. How long nobody has used it is `idleFor` (placed.ts). Neither number is told: the word for wear is (wear.ts).
//
// The rules here work on plain data, as in building.ts, so the engine and the player API decide in the same way. The
// commands are in upkeepCommands.ts, and what the engine does in upkeepWork.ts.
import type { Actor } from './actor';
import { toolFor } from './belt';

import { BUILDS, Lapsed, WORKBENCH } from './builds';
import { Clock, DAY_MS, timeOfDay } from './clock';
import { thingsInReach } from './containers';
import { FIRE_PIT, OVEN, STOVE } from './fires';
import { ANVIL, FURNACE, MILLSTONE, SAW_BENCH } from './fittings';
import type { Placed } from './placed';
import { BOARDED_HOUSE, BOARDS_WOOD, PUBLIC_HOUSE_ID } from './publicHouse';
import { WOOD } from './stacks';
import type { ThingDef, ThingState } from './things';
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

/** What about a thing is worn out, so that it can't be used: it, or the building that it is in; undefined: neither. */
export function wornOutAt(states: ReadonlyMap<string, ThingState>, { id, area, near }: Pick<ThingDef, 'id' | 'area' | 'near'>): 'thing' | 'building' | undefined {
  if (wearOf(states, id) >= WORN_OUT) return 'thing';
  // `near`: what is fitted under a building's roof, and not into a room, is by that building (mapNow.ts).
  // The public house is boarded up, and not worn out: there is nobody in it (publicHouse.ts).
  return [area, near].some((building) => building !== undefined && building !== PUBLIC_HOUSE_ID && wearOf(states, building) >= WORN_OUT) ? 'building' : undefined;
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
const REPAIR_SHARE = 0.5;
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
 * sawmill's blade too (the owner's decision, town-beo.1), of an odd number the greater half. As the arms hold goods of one kind,
 * each kind is worked in by itself, in any order.
 */
export function repairOf(kind: string): Repair | undefined {
  if (kind === FIRE_PIT) return undefined;
  // Told in full wherever it is told, so it is in no book (`repairs`).
  if (kind === BOARDED_HOUSE) return { takes: { [WOOD]: BOARDS_WOOD } };
  const built = BUILDS[kind];
  if (!built) return EQUIPMENT()[kind];
  return { takes: Object.fromEntries(Object.entries(built.takes).map(([goods, count]) => [goods, Math.ceil(count * REPAIR_SHARE)])), ...(built.tool ? { tool: built.tool } : {}) };
}
/** Every kind that wears, with what repairs it. The public house does not: it is mended once. */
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
/** What someone would repair: the public house, while it is boarded up; else of what wears in reach the most worn that they can, the nearest of those as worn. */
export function planRepair(things: ThingDef[], states: ReadonlyMap<string, ThingState>, who: Actor): RepairPlan {
  // More than anything can be worn.
  const wants = ({ id, kind }: ThingDef) => (kind === BOARDED_HOUSE ? WORN_OUT + 1 : wearOf(states, id));
  const worn = thingsInReach(things, who, (kind) => !!repairOf(kind)).sort((a, b) => wants(b) - wants(a));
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
export const UNUSED: Record<'workbench' | 'building', { ms: number; now: Exclude<Lapsed, 'gone' | 'pulledDown'> }> = {
  workbench: { ms: 3 * DAY_MS, now: 'anyones' },
  building: { ms: 7 * DAY_MS, now: 'abandoned' },
};
export const unusedOf = (kind: string) => (kind === WORKBENCH ? UNUSED.workbench : BUILDS[kind]?.classId ? UNUSED.building : undefined);
/** By kind of what is built: how long it stands unused before anyone may take it down. For the books. */
export const unusedMs = (): Record<string, number> => Object.fromEntries(Object.keys(BUILDS).flatMap((kind) => (unusedOf(kind) ? [[kind, unusedOf(kind)!.ms]] : [])));
/** What something that stands, and has an owner, is as nobody has used it for so long; undefined: still theirs. */
export function givenUp({ kind, site, owner, idleFor }: Pick<Placed, 'kind' | 'site' | 'owner' | 'idleFor'>): (typeof UNUSED)['building']['now'] | undefined {
  const unused = unusedOf(kind);
  return !site && owner && unused && idleFor >= unused.ms ? unused.now : undefined;
}
