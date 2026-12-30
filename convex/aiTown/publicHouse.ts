// The building in the town that is open to everyone. What every sentence calls it: by its name on the map, as `look` tells it
// (town-b4k.9). And how a new town has it (town-eno.42): run-down, so that it holds no heat, until players have repaired it together.
//
// It is open all the while, with all that is in it. What is still wanted is its own state, by the id of its place, among the states of
// things (things.ts): its `wear`, which goes down with each piece of wood as with any repair (upkeep.ts). While it has one it is
// run-down, however little is left; with the last piece the state is gone, for good: nothing makes another but a host (testing.ts).
// It never wears. The stove in it does, as ever, and is repaired by itself.
//
// How much wood it takes is told in full, and not kept for the books.
import { PLACES } from '../../data/places';
import { capital } from './names';
import type { ThingState } from './things';
import { WORN_OUT } from './wear';
import type { SerializedWorldMap } from './worldMap';

/** Its id as a place, as the area of its room, and as the thing that stands there while it is run-down. */
export const PUBLIC_HOUSE_ID = 'public-house';
export const PUBLIC_HOUSE = PLACES.find((p) => p.id === PUBLIC_HOUSE_ID)!.name;
/** The kind of thing that it is while it is run-down (mapNow.ts): what is repaired there. */
export const RUN_DOWN_HOUSE = 'public house';
/** The wood that repairs it, from all players together. A trial number. */
export const HOUSE_WOOD = 30;

type States = ReadonlyMap<string, ThingState>;
/** Its state as a town begins, or as a host has it run down. */
export const runDownState = (): ThingState => ({ id: PUBLIC_HOUSE_ID, wear: WORN_OUT });
export const isRunDown = (states: States) => states.has(PUBLIC_HOUSE_ID);
/** How much wood it still wants. Thirds and the like add up to a little more or less than a whole piece. */
export const woodWanted = (states: States) => Math.ceil(((states.get(PUBLIC_HOUSE_ID)?.wear ?? 0) / WORN_OUT) * HOUSE_WOOD - 1e-6);

/** The map while it is run-down: with the building as a thing that can be repaired, on the cells of its place. The same map otherwise. */
export function withRunDown<Saved extends SerializedWorldMap>(map: Saved, states: States): Saved {
  const place = isRunDown(states) ? map.places?.find((p) => p.id === PUBLIC_HOUSE_ID) : undefined;
  return place ? { ...map, things: [...(map.things ?? []), { id: PUBLIC_HOUSE_ID, kind: RUN_DOWN_HOUSE, cells: place.cells.map(([x, y]) => [x, y]) }] } : map;
}

/** All that there is to say of it while it is run-down, wherever that is told: on the board, as it is seen, and to whoever is in it. */
export const runDownText = (states: States) =>
  `${capital(PUBLIC_HOUSE)} is run-down, and holds no heat until it is repaired. Anyone can repair it from outside with wood and bare hands: ${HOUSE_WOOD} in all, ${woodWanted(states)} still wanted.`;
/** What someone's work on it came to. */
export const houseWorkText = (count: number, states: States) => {
  const wanted = woodWanted(states);
  const now = wanted ? `${wanted} still wanted` : 'it is repaired, and holds the heat of its stove';
  return `${count ? `You worked ${count} wood into ${PUBLIC_HOUSE}` : `You are no longer repairing ${PUBLIC_HOUSE}`}: ${now}.`;
};
