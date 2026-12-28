// The building in the town that is open to everyone. What every sentence calls it: by its name on the map, as `look` tells it
// (town-b4k.9). And how a new town has it: boarded up, so that nobody can go in, until players have mended it together.
//
// What is still wanted is its own state, by the id of its place, among the states of things (things.ts): its `wear`, which goes down with
// each piece of wood as with any repair (upkeep.ts). While it has one it is boarded up, however little is left; with the last piece
// the state is gone, and it is open for good: nothing makes another but a host (testing.ts). It never wears. What stands in it does,
// as ever, and the building does not follow that.
//
// How much wood it takes is told in full, with the campfire's the only amount that is: the books, which tell the rest, are inside.
import { PLACES } from '../../data/places';
import { TOOLS_CONTRACT, knows } from '../contract';
import type { ThingDef, ThingState } from './things';
import type { SerializedWorldMap } from './worldMap';
import { WORN_OUT } from './wear';

/** Its id as a place, as the area of its room, and as the thing that stands there while it is boarded up. */
export const PUBLIC_HOUSE_ID = 'public-house';
export const PUBLIC_HOUSE = PLACES.find((p) => p.id === PUBLIC_HOUSE_ID)!.name;
/** The kind of thing that it is while it is boarded up (mapNow.ts): what is repaired there. */
export const BOARDED_HOUSE = 'public house';
/** The wood that opens it, from all players together. A trial number, the owner's. */
export const BOARDS_WOOD = 30;

type States = ReadonlyMap<string, ThingState>;
/** Its state as a town begins, or as a host boards it up. */
export const boardedState = (): ThingState => ({ id: PUBLIC_HOUSE_ID, wear: WORN_OUT });
export const isBoarded = (states: States) => states.has(PUBLIC_HOUSE_ID);
/** How much wood it still wants. Thirds and the like add up to a little more or less than a whole piece. */
export const woodWanted = (states: States) => Math.ceil(((states.get(PUBLIC_HOUSE_ID)?.wear ?? 0) / WORN_OUT) * BOARDS_WOOD - 1e-6);
/** Whether a door leads into it while nobody can go in. */
export const isBoardedDoor = ({ leads }: Pick<ThingDef, 'leads'>, states: States) => leads === PUBLIC_HOUSE_ID && isBoarded(states);

/** Why a host can't have it boarded up now (testing:boardUp); undefined: they can. */
export function whyNotBoarded(states: States, players: Iterable<{ id: string; inside?: string }>, nameOf: (playerId: string) => string): string | undefined {
  if (isBoarded(states)) return `The public house is boarded up already: ${woodWanted(states)} wood still wanted`;
  const inside = [...players].filter((p) => p.inside === PUBLIC_HOUSE_ID).map((p) => nameOf(p.id));
  return inside.length ? `Still in the public house: ${inside.join(', ')}. Have them come out first (town door), and run this again` : undefined;
}

const BOARDED_PLACE = 'Boarded up: nobody can go in until it is mended with wood.';
/** The map while it is boarded up: with the building as a thing that can be repaired, on the cells of its place, which is told as it is. The same map otherwise. */
export function withBoards<Saved extends SerializedWorldMap>(map: Saved, states: States): Saved {
  const place = isBoarded(states) ? map.places?.find((p) => p.id === PUBLIC_HOUSE_ID) : undefined;
  if (!place) return map;
  return {
    ...map,
    things: [...(map.things ?? []), { id: PUBLIC_HOUSE_ID, kind: BOARDED_HOUSE, cells: place.cells.map(([x, y]) => [x, y]) }],
    places: map.places!.map((p) => (p === place ? { ...p, description: BOARDED_PLACE } : p)),
  };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const BOARDED_UP = 'boarded up';
/** All that there is to say of it while it is boarded up, wherever that is told. A CLI that can't repair is told that a newer one can. */
export const boardedText = (states: States, contract: string | undefined) =>
  `The public house is ${BOARDED_UP}. Anyone can mend it with wood: ${BOARDS_WOOD} in all, ${woodWanted(states)} still wanted. ${
    knows(contract, TOOLS_CONTRACT) ? 'By its door, town repair works in the wood you carry.' : 'That needs a newer town CLI. Update the town CLI.'
  }`;

/** How whoever is sent to something inside is told so, after where that is: what is still wanted is told by the house itself. */
export const ONCE_OPEN = `once it is open: it is ${BOARDED_UP}, and ${BOARDS_WOOD} wood mend it`;

const nailed = (count: number, wanted: number) => `${count} wood to ${PUBLIC_HOUSE}: ${wanted ? `${wanted} still wanted` : 'it is mended, and open to everyone'}.`;
/** What someone gave is told to them, and to whoever sees it. `wanted`: how much it wants after it. */
export const gaveText = (count: number, wanted: number) => `You nailed ${nailed(count, wanted)}`;
export const seenGivingText = (who: string, count: number, wanted: number) => `${who} nails ${nailed(count, wanted)}`;
/** To everyone, as the last piece is in, or as they come back. */
export const OPENED = 'The public house is mended: its boards are gone, and it is open to everyone, for good. Go in by its door.';
