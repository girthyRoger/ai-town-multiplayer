// What players put into the world, a thing a row of the table `placed` (epics town-p59 to town-mzt): a campfire, a building
// or the place where one is to stand, what is fitted into its room. The things of the map are not here (things.ts). A row
// is written only as something happens to its thing, and says how it stood as of a moment of the town's clock (asOf.ts).
//
// In memory a row is taken apart (`unpack`), so that every rule works on it as on a thing of the map: its fire and
// what it holds with the world's states, by its id, and the goods stored in it with the stores, under its id.

import { Infer, v } from 'convex/values';
import { BUILDS, spotsOf } from './builds';
import { FITTINGS } from './fittings';
import type { Rents } from './rents';
import { freeSlot, slotCorner } from './rooms';
import { whoValidator } from './soil';
import { Store, Stores, storeValidator } from './stores';
import { ThingState, thingState } from './things';

// The state of a thing (things.ts); of which, the row says.
const { id: _id, ...stateFields } = thingState.fields;
// What a character has in a store (stores.ts); in which, the row says.
const { store: _store, ...storedFields } = storeValidator.fields;

export const placedFields = {
  // From its kind and its cell, never from a counter, so that the engine and the player API name it alike: "fire-pit:31,28".
  id: v.string(),
  kind: v.string(),
  // Its top left cell; in a room too, a cell of the whole grid.
  x: v.number(),
  y: v.number(),
  // The building it is fitted into, by its id.
  area: v.optional(v.string()),
  // Absent: nobody's. Of what stands in a building, the building says whose it is.
  owner: v.optional(whoValidator),
  // Which room is this building's; absent until it is finished.
  room: v.optional(v.number()),
  // It is being built: what was brought so far, and the pieces worked. Absent: it stands.
  site: v.optional(v.object({ brought: v.array(v.object({ kind: v.string(), count: v.number() })), done: v.number() })),
  // The last town day its wear was counted.
  usedDay: v.optional(v.number()),
  // Game time since anyone used it, worked on it or lit it.
  idleFor: v.number(),
  // What its owner asks for the use of it.
  price: v.optional(v.number()),
  state: v.optional(v.object(stateFields)),
  // What is in a chest of someone's own, and has spoiled there since they were told. Only one character has a store in it, who
  // is named here because `owner` is not on what stands in a building.
  stored: v.optional(v.object(storedFields)),
  // The town's clock when all of this was so.
  asOf: v.number(),
};
const placedValidator = v.object(placedFields);
export type PlacedRow = Infer<typeof placedValidator>;
/** A thing that was put down, as the rules have it: what is in it is with the states and the stores. */
export type Placed = Omit<PlacedRow, 'asOf' | 'state' | 'stored'>;

/** Rows as the rules work on them. All of it is copied: a change to it leaves the rows as they are. */
export function unpack(rows: PlacedRow[]): { placed: Map<string, Placed>; states: ThingState[]; stores: Store[] } {
  const [placed, states, stores]: [Map<string, Placed>, ThingState[], Store[]] = [new Map(), [], []];
  for (const { asOf: _, state, stored, ...thing } of structuredClone(rows)) {
    placed.set(thing.id, thing);
    if (state) states.push({ id: thing.id, ...state });
    if (stored) stores.push({ store: thing.id, ...stored });
  }
  return { placed, states, stores };
}

/** The rows of what is placed, as it stands now. */
export function pack(placed: Map<string, Placed>, states: Map<string, ThingState>, stores: Stores, asOf: number): PlacedRow[] {
  if (!placed.size) return [];
  const storedIn = new Map([...stores.values()].map((s) => [s.store, s]));
  const row = (thing: Placed): PlacedRow => {
    const { id: _, ...state } = states.get(thing.id) ?? { id: thing.id };
    const { store: __, ...stored } = storedIn.get(thing.id) ?? { store: thing.id };
    return { ...thing, ...(Object.keys(state).length ? { state } : {}), ...('items' in stored ? { stored } : {}), asOf };
  };
  return structuredClone([...placed.values()].map(row));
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
  const added = { id: placedId(thing.kind, thing.x, thing.y), ...thing, idleFor: 0 };
  placed.set(added.id, added);
  return added;
}

/** It is built, and stands: a building has its room from now on, and what comes with it. */
export function finishPlaced(world: Pick<Kept, 'placed'>, id: string) {
  const { site: _, ...thing } = world.placed.get(id)!;
  const slot = BUILDS[thing.kind]?.room && freeSlot(world.placed.values());
  world.placed.set(id, { ...thing, ...(slot === undefined ? {} : { room: slot }), idleFor: 0 });
  if (!BUILDS[thing.kind]) return;
  const from = slot === undefined ? thing : slotCorner(slot);
  for (const { kind, at: [dx, dy] } of spotsOf(thing.kind)) {
    if (!FITTINGS[kind].takes) addPlaced(world, { kind, x: from.x + dx, y: from.y + dy, area: id });
  }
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
