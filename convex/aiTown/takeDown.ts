// What was put up is taken down (town-beo): by whoever may, or as there is no room for it on a new map. The rules here work
// on plain data, so that the command does it in the engine and in the player API's replay alike.
//
// It goes in this order, so that at every step whoever and whatever was in it is somewhere they can be: whoever is
// inside stops, wakes and is put out in front of the door; then the goods inside, on the floor and stored; then the thing goes,
// and what is fitted into it, and with them its room; and what is left of its materials lies where it stood.

import { BUILDS } from './builds';
import type { Town } from './command';
import { FITTINGS } from './fittings';
import type { PutOut } from './happenings';
import { nearestWalkable } from './mapRefresh';
import { Placed, fittingsOf, removePlaced } from './placed';
import { layDown, moveStack } from './putBy';
import { putDownFood, putDownWork, standStill } from './work';

// Of the materials of what stands, this share is left, rounded down for each kind; of what is being built, all that was brought.
const SALVAGE = 0.5;

function salvageOf({ kind, site }: Placed): Array<{ kind: string; count: number }> {
  if (site) return site.brought;
  const { takes = {} } = BUILDS[kind] ?? FITTINGS[kind];
  return Object.entries(takes).map(([material, count]) => ({ kind: material, count: Math.floor(count * SALVAGE) }));
}

/** The cell in front of its door; of what has none, its own. */
function frontOf({ kind, x, y }: Placed) {
  const { size: [, h] = [0, 0], door: [column] = [] } = BUILDS[kind] ?? {};
  return column === undefined ? { x, y } : { x: x + column, y: y + h };
}

/** Whoever was in the room is in front of the door, awake, and at nothing. */
function putOut(town: Town, id: string, front: { x: number; y: number }): PutOut[] {
  const out: PutOut[] = [];
  for (const who of town.players()) {
    if (who.inside !== id) continue;
    standStill(who);
    const eating = putDownFood(who);
    const was = { ...(eating ? { eating } : {}), ...putDownWork(who, { stacks: town.world.stacks, canLie: town.canLie }) };
    delete who.sleep;
    delete who.commitment;
    const others = [...town.players()].filter((p) => p !== who).map((p) => p.position);
    const spot = town.map && nearestWalkable(town.map, front, others);
    if (spot) who.position = spot;
    delete who.inside;
    out.push({ what: 'putOut', playerId: who.id, now: town.now, was });
  }
  return out;
}

/** Takes down what is placed, standing or being built, or a fitting by itself. */
export function takeDown(town: Town, id: string): PutOut[] {
  const { world } = town;
  const thing = world.placed.get(id)!;
  const front = frontOf(thing);
  const happened = putOut(town, id, front);
  // A fitting's goods stay in the room that it stood in.
  const inRoom = thing.area !== undefined && world.placed.get(thing.area)?.room !== undefined ? thing.area : undefined;
  const canLie = town.canLie({ inside: inRoom });
  for (const stack of [...world.stacks.values()]) {
    if (stack.area !== id) continue;
    moveStack(world, stack, front, undefined, canLie);
    // Where there is no ground left for it, it is lost: its room is gone.
    if (world.stacks.get(stack.id)?.area === id) world.stacks.delete(stack.id);
  }
  const ids = new Set([id, ...fittingsOf(world.placed, id).map((p) => p.id)]);
  for (const { store, character, items } of [...world.stores.values()]) {
    if (ids.has(store)) for (const item of items) layDown(world, item, front, inRoom, canLie, (count) => [{ character, count }]);
  }
  removePlaced(world, id);
  town.rejoin();
  for (const { kind, count } of salvageOf(thing)) if (count) layDown(world, { kind, count }, thing, inRoom, town.canLie({ inside: inRoom }), (laid) => [{ count: laid }]);
  return happened;
}
