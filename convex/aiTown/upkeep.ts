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
import { bodyOf } from './building';
import { BUILDS, Lapsed, WORKBENCH } from './builds';
import { Clock, DAY_MS, timeOfDay } from './clock';
import { thingsInReach } from './containers';
import { FIRE_PIT, OVEN, STOVE } from './fires';
import { ANVIL, FURNACE, MILLSTONE, SAW_BENCH } from './fittings';
import type { Placed } from './placed';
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
/** The public building's stove as the town starts, in percent: it works, and wants repair (town-b4k.10). A trial number. */
export const STOVE_WORN = 50;
/** From here on the public building is drawn run-down, and below it mended: by its stove, which is all there that wears. */
export const RUN_DOWN = 50;
/** Whether the public building is run-down. `states`: of the things of the world; `things`: those of the map. For the page, which draws it so. */
export const isRunDown = (states: Iterable<ThingState>, things: Iterable<Pick<ThingDef, 'id' | 'kind'>>): boolean => {
  const stoves = new Set([...things].filter((t) => t.kind === STOVE).map((t) => t.id));
  return [...states].some(({ id, wear = 0 }) => stoves.has(id) && wear >= RUN_DOWN);
};

export const wearOf = (states: ReadonlyMap<string, ThingState>, id: string) => states.get(id)?.wear ?? 0;

/** Sets how worn something is; one that is as new has no wear, and with nothing else to say no state. */
function setWear(states: States, id: string, wear: number) {
  const { wear: _, ...rest } = states.get(id) ?? { id };
  // What is left of thirds and the like is none.
  if (wear > 1e-6) states.set(id, { ...rest, wear: Math.min(WORN_OUT, wear) });
  else if (Object.keys(rest).length > 1) states.set(id, rest);
  else states.delete(id);
}

/** Something was made at a thing. A campfire, and what else is not repaired, does not wear. */
export function wearByMaking(states: States, { id, kind }: Pick<ThingDef, 'id' | 'kind'>) {
  if (repairOf(kind)) setWear(states, id, wearOf(states, id) + WEARS.make);
}

/** What about a thing is worn out, so that it can't be used: it, or the building that it is in; undefined: neither. */
export function wornOutAt(states: ReadonlyMap<string, ThingState>, { id, area, near }: Pick<ThingDef, 'id' | 'area' | 'near'>): 'thing' | 'building' | undefined {
  if (wearOf(states, id) >= WORN_OUT) return 'thing';
  // `near`: what is fitted under a building's roof, and not into a room, is by that building (mapNow.ts).
  return [area, near].some((building) => building !== undefined && wearOf(states, building) >= WORN_OUT) ? 'building' : undefined;
}

/** Nobody has left a thing now, nor the building it is in. */
export function careFor(placed: AllPlaced, id: string) {
  for (const each of [id, placed.get(id)?.area]) if (each !== undefined && placed.has(each)) placed.set(each, { ...placed.get(each)!, idleFor: 0 });
}

/**
 * Someone used a thing: made something at it, slept in it, put goods into it or took them out. Whatever lets players use a
 * thing calls this, of a thing of the map too, for which it does nothing. Nobody has left it now, nor the building it is in,
 * which wears by it, once a town day.
 */
export function usePlaced({ placed, things, clock }: { placed: AllPlaced; things: States; clock?: Clock }, id: string) {
  careFor(placed, id);
  const building = placed.get(placed.get(id)?.area ?? '');
  const { day } = timeOfDay(clock);
  if (!building || building.usedDay === day) return;
  setWear(things, building.id, wearOf(things, building.id) + WEARS.day);
  placed.set(building.id, { ...building, usedDay: day });
}

// ---------------------------------------------------------------------------
// Repair
// ---------------------------------------------------------------------------

/** Of what something is built of, this share repairs it from worn out to as new (town-beo.1). */
const REPAIR_SHARE = 0.5;
/** What repairs a thing from worn out to as new: so many of one kind of goods. `tool`: only with a hammer; absent: with bare hands. */
export type Repair = { material: string; count: number; tool?: 'hammer' };
// Of what comes with a building, or with the town, and was never built by itself. Trial numbers.
const LOGS: Repair = { material: WOOD, count: 10, tool: 'hammer' };
const PLANKS: Repair = { material: 'plank', count: 10, tool: 'hammer' };
const EQUIPMENT = (): Record<string, Repair> => ({
  [STOVE]: { material: WOOD, count: 10 },
  [FURNACE]: LOGS,
  [ANVIL]: LOGS,
  [SAW_BENCH]: LOGS,
  [MILLSTONE]: PLANKS,
  [OVEN]: PLANKS,
});

/**
 * How a kind of thing is repaired; undefined: it does not wear. A building takes half the logs or planks it is built of. Its
 * nails, and a sawmill's blade, hold: wear is one number, and what repairs it is of one kind, as the arms hold one.
 */
export function repairOf(kind: string): Repair | undefined {
  if (kind === FIRE_PIT) return undefined;
  const built = BUILDS[kind];
  if (!built) return EQUIPMENT()[kind];
  const { kind: material, count } = bodyOf(kind);
  return { material, count: Math.ceil(count * REPAIR_SHARE), ...(built.tool ? { tool: built.tool } : {}) };
}
/** Every kind that wears, with what repairs it. */
export const repairs = (): Record<string, Repair> => Object.fromEntries([...Object.keys(BUILDS), ...Object.keys(EQUIPMENT())].flatMap((kind) => (repairOf(kind) ? [[kind, repairOf(kind)!]] : [])));

/** How much of its wear one piece takes off. */
const byPiece = (kind: string) => WORN_OUT / repairOf(kind)!.count;
/** Whether it is worn by as much as a piece takes off, so that none of it is wasted. */
export const wantsPiece = (states: ReadonlyMap<string, ThingState>, { id, kind }: Pick<ThingDef, 'id' | 'kind'>) => !!repairOf(kind) && wearOf(states, id) >= byPiece(kind) - 1e-6;

/** Why someone can't work on the repair of a thing; undefined: they can. */
export function whyNoRepair(states: ReadonlyMap<string, ThingState>, { id, kind }: Pick<ThingDef, 'id' | 'kind'>, who: Pick<Actor, 'belt' | 'carrying'>): 'notWorn' | 'noMaterials' | 'noHammer' | undefined {
  const { material, tool } = repairOf(kind)!;
  if (!wearOf(states, id)) return 'notWorn';
  if (who.carrying?.kind !== material) return 'noMaterials';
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

/** A piece out of the arms is worked in: it is less worn, or, by the last, as new. */
export function repairPiece(states: States, { id, kind }: Pick<ThingDef, 'id' | 'kind'>, who: Actor) {
  const { carrying } = who;
  if (carrying!.count > 1) who.carrying = { ...carrying!, count: carrying!.count - 1 };
  else delete who.carrying;
  setWear(states, id, wearOf(states, id) - byPiece(kind));
}

// ---------------------------------------------------------------------------
// Given up
// ---------------------------------------------------------------------------

/** Game time that nobody uses something of someone's until it is nobody's, and what it is then. Trial numbers (town-p59.4, town-b4k.8). */
export const UNUSED: Record<'workbench' | 'building', { ms: number; now: Exclude<Lapsed, 'gone'> }> = {
  workbench: { ms: 3 * DAY_MS, now: 'anyones' },
  building: { ms: 7 * DAY_MS, now: 'abandoned' },
};
const unusedOf = (kind: string) => (kind === WORKBENCH ? UNUSED.workbench : BUILDS[kind]?.classId ? UNUSED.building : undefined);
/** By kind of what is built: how long it stands unused before anyone may take it down. For the books. */
export const unusedMs = (): Record<string, number> => Object.fromEntries(Object.keys(BUILDS).flatMap((kind) => (unusedOf(kind) ? [[kind, unusedOf(kind)!.ms]] : [])));
/** What something that stands, and has an owner, is as nobody has used it for so long; undefined: still theirs. */
export function givenUp({ kind, site, owner, idleFor }: Pick<Placed, 'kind' | 'site' | 'owner' | 'idleFor'>): Exclude<Lapsed, 'gone'> | undefined {
  const unused = unusedOf(kind);
  return !site && owner && unused && idleFor >= unused.ms ? unused.now : undefined;
}
