// What players put into the world, a thing a row of the table `placed` (epics town-p59 to town-mzt): a campfire, a building
// or the place where one is to stand, what is fitted into its room. The things of the map are not here (things.ts). A row
// is written only as something happens to its thing, and says how it stood as of a moment of the town's clock (asOf.ts).
//
// In memory a row is taken apart (`unpack`), so that every rule works on it as on a thing of the map: its fire and
// what it holds with the world's states, by its id. The goods stored in it are in rows of their own (stored.ts), and with
// the stores in memory, under its id.

import { Infer, v } from 'convex/values';
import { BUILDS, LEAN_TO, spotsOf } from './builds';
import { tickHeld } from './containers';
import { tickFires } from './fires';
import { FITTINGS } from './fittings';
import type { Rents } from './rents';
import { freeSlot, slotCorner } from './rooms';
import { whoValidator } from './soil';
import type { Stores } from './stores';
import { roofOver } from './shelter';
import { ThingState, thingState } from './things';

// The state of a thing (things.ts); of which, the row says.
const { id: _id, ...stateFields } = thingState.fields;

export const placedFields = {
  // From its kind and its cell, never from a counter, so that the engine and the player API name it alike: "fire-pit:31,28". It stays
  // as it is where the thing is moved (`addUpstairs`): all that is kept of it goes by it.
  id: v.string(),
  kind: v.string(),
  // Its top left cell; in a room too, a cell of the whole grid.
  x: v.number(),
  y: v.number(),
  // The building it is fitted into, by its id.
  area: v.optional(v.string()),
  // Absent: nobody's. Of what stands in a building, the building says whose it is.
  owner: v.optional(whoValidator),
  // The character whose it was until it was given up (upkeepWork.ts), who is told as it is taken down.
  formerly: v.optional(v.string()),
  // Which it is of those of its owner that are called alike (`numberOf`): "Bram's second smithy". Absent: the first.
  nth: v.optional(v.number()),
  // Which room is this building's; absent until it is finished.
  room: v.optional(v.number()),
  // Which is the floor above it, of a building that has one; absent too where it has stood since before there were any (`addUpstairs`).
  upper: v.optional(v.number()),
  // It is being built: what was brought so far, and the pieces worked. Absent: it stands.
  site: v.optional(v.object({ brought: v.array(v.object({ kind: v.string(), count: v.number() })), done: v.number() })),
  // The last town day its wear was counted.
  usedDay: v.optional(v.number()),
  // Game time since anyone used it, worked on it or lit it.
  idleFor: v.number(),
  // What its owner asks for the use of it.
  price: v.optional(v.number()),
  // Of a bed: who has paid for the night (guests.ts), and until when, by the town's clock.
  guest: v.optional(v.object({ character: v.string(), until: v.number(), coins: v.optional(v.number()) })),
  state: v.optional(v.object(stateFields)),
  // The town's clock when all of this was so.
  asOf: v.number(),
};
const placedValidator = v.object(placedFields);
export type PlacedRow = Infer<typeof placedValidator>;
/** A thing that was put down, as the rules have it: what is in it is with the states. */
export type Placed = Omit<PlacedRow, 'asOf' | 'state'>;

/** Rows as the rules work on them. All of it is copied: a change to it leaves the rows as they are. */
export function unpack(rows: PlacedRow[]): { placed: Map<string, Placed>; states: ThingState[] } {
  const [placed, states]: [Map<string, Placed>, ThingState[]] = [new Map(), []];
  for (const { asOf: _, state, ...thing } of structuredClone(rows)) {
    placed.set(thing.id, thing);
    if (state) states.push({ id: thing.id, ...state });
  }
  return { placed, states };
}

/** The row of a thing. One that is as it was put down has no state. */
function rowOf(thing: Placed, state: ThingState | undefined, asOf: number): PlacedRow {
  const { id: _, ...fields } = state ?? { id: thing.id };
  return { ...thing, ...(Object.keys(fields).length ? { state: fields } : {}), asOf };
}

/** The rows of what is placed, as it stands now. */
export const pack = (placed: Map<string, Placed>, states: Map<string, ThingState>, asOf: number): PlacedRow[] =>
  structuredClone([...placed.values()].map((thing) => rowOf(thing, states.get(thing.id), asOf)));

/** A row after `ms` in which nothing happened to its thing. It shares with the row it was what time does not change. */
export function passRow({ asOf, state, ...thing }: PlacedRow, ms: number): PlacedRow {
  const placed = new Map([[thing.id, thing]]);
  const states = new Map(state ? [[thing.id, { id: thing.id, ...state }]] : []);
  tickPlaced(placed, ms, states);
  tickFires(states, ms);
  tickHeld(states, ms, () => thing.area !== undefined);
  return rowOf(thing, states.get(thing.id), asOf + ms);
}

/**
 * Game time passing for what is placed; what is in it ages with all else of its kind (`World.tickThings`). A fire that burns is
 * in use, so this comes before `tickFires`: of a time in which one goes out, only what is after that counts.
 */
export function tickPlaced(placed: Map<string, Placed>, dt: number, states: ReadonlyMap<string, ThingState>) {
  for (const thing of placed.values()) {
    const lit = Math.min(dt, states.get(thing.id)?.burnsFor ?? 0);
    thing.idleFor = lit > 0 ? dt - lit : thing.idleFor + dt;
  }
}

/**
 * Which it is of the buildings of a kind that one player has, those standing and those being built each by themselves: the lowest
 * number that no other has. A name goes by it (mapNow.ts), so it is given as a building begins to be called so, and stays. Of
 * the first, and of what has no name, undefined.
 */
export function numberOf(placed: Iterable<Placed>, { id, kind, owner, site }: Omit<Placed, 'idleFor'>): number | undefined {
  if (!BUILDS[kind]?.classId) return undefined;
  const taken = new Set<number>();
  for (const p of placed) if (p.id !== id && p.kind === kind && p.owner?.name === owner?.name && !p.site === !site) taken.add(p.nth ?? 1);
  let nth = 1;
  while (taken.has(nth)) nth++;
  return nth > 1 ? nth : undefined;
}

/** The id of a thing by its kind and its top left cell. */
export const placedId = (kind: string, x: number, y: number) => `${kind.replaceAll(' ', '-')}:${x},${y}`;

// ---------------------------------------------------------------------------
// Putting up, and what is kept by the id of a thing
// ---------------------------------------------------------------------------
// Whoever calls one of these has the map joined again (`Town.rejoin`), once they are done.

/** Where things are kept, and what is kept elsewhere by their ids. */
type Kept = { placed: Map<string, Placed>; things: Map<string, ThingState>; stores: Stores; rents?: Rents };

/** A thing is there from now on, or the place where one is to be built (`site`). It has just been used. */
export function addPlaced({ placed }: Pick<Kept, 'placed'>, thing: Omit<Placed, 'id' | 'idleFor'>): Placed {
  const put = { id: placedId(thing.kind, thing.x, thing.y), ...thing };
  const nth = numberOf(placed.values(), put);
  const added = { ...put, ...(nth === undefined ? {} : { nth }), idleFor: 0 };
  placed.set(added.id, added);
  return added;
}

/** It is built, and stands: a building has its room from now on, and what comes with it; and a lean-to the straw that it is over. */
export function finishPlaced(world: Pick<Kept, 'placed'>, id: string) {
  const { site: _, nth: __, ...thing } = world.placed.get(id)!;
  const nth = numberOf(world.placed.values(), thing);
  const slot = BUILDS[thing.kind]?.room && freeSlot(world.placed.values());
  world.placed.set(id, { ...thing, ...(nth === undefined ? {} : { nth }), ...(slot === undefined ? {} : { room: slot }), idleFor: 0 });
  if (!BUILDS[thing.kind]) return;
  if (thing.kind === LEAN_TO) roofOver(world.placed, thing);
  giveUpstairs(world.placed, id);
  const from = slot === undefined ? thing : slotCorner(slot);
  for (const { kind, at: [dx, dy] } of spotsOf(thing.kind)) {
    if (Object.hasOwn(FITTINGS, kind) && !FITTINGS[kind].goes) addPlaced(world, { kind, x: from.x + dx, y: from.y + dy, area: id });
  }
}

/** A building with a room has the floor above it from now on, if its kind has one and it has none yet. Returns whether it was given it. */
function giveUpstairs(placed: Map<string, Placed>, id: string): boolean {
  const thing = placed.get(id)!;
  if (!BUILDS[thing.kind]?.upper || thing.room === undefined || thing.upper !== undefined) return false;
  placed.set(id, { ...thing, upper: freeSlot(placed.values()) });
  return true;
}

/**
 * Those that have stood since before there was an upstairs (town-1cf.1) are given it, once each, and what came with them goes to its place
 * in the room as it is laid out now: the counter, for the stairs need its cell. It is the same row by the same id, so all that is on
 * it stays there. Returns whether there were any.
 */
export function addUpstairs(placed: Map<string, Placed>): boolean {
  const given = [...placed.keys()].filter((id) => giveUpstairs(placed, id));
  for (const id of given) {
    const { kind, room } = placed.get(id)!;
    const corner = slotCorner(room!);
    for (const fitting of fittingsOf(placed, id)) {
      const spot = spotsOf(kind).find((s) => s.kind === fitting.kind);
      if (spot) placed.set(fitting.id, { ...fitting, x: corner.x + spot.at[0], y: corner.y + spot.at[1] });
    }
  }
  return given.length > 0;
}

export const fittingsOf = (placed: ReadonlyMap<string, Placed>, id: string) => [...placed.values()].filter((p) => p.area === id);

/** It is gone, with what is fitted into it, and all that is kept by its id: what it holds, what is stored in it, who has paid for it. */
export function removePlaced(world: Kept, id: string) {
  const { placed, things, stores } = world;
  for (const fitting of fittingsOf(placed, id)) removePlaced(world, fitting.id);
  placed.delete(id);
  things.delete(id);
  for (const [key, { store }] of stores) if (store === id) stores.delete(key);
  if (world.rents) world.rents = { ...world.rents, paid: world.rents.paid.filter((p) => p.thing !== id) };
}
