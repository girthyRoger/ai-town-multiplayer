// What was put up is taken down (town-beo): by whoever may, or as there is no ground for it on a new map. The rules here work
// on plain data, so that the command does it in the engine and in the player API's replay alike.
//
// Whose it is empties it first (the owner's decision of 2026-12-27): as long as anything is in what is someone's (`insideOf`),
// nobody takes it down, not a new map either, so nothing has to be moved out or kept. What was abandoned is anyone's with all that
// is in it, and what is still there as it goes is lost, but for the furniture that others brought into it (putAway.ts). So are its rows, in batches (Game.takeChangedRows).
//
// It goes in this order, so that at every step whoever was in it is somewhere they can be: whoever is inside stops, wakes and is
// put out in front of the door, with what they were at; then the thing goes, and what is fitted into it, and with them its room;
// and what is left of its materials lies where it stood, or as near as there is ground.

import type { Point } from '../util/types';
import type { Actor } from './actor';
import { buildingOf, isUpstairs } from './areas';
import { BUILDS } from './builds';
import { cellText } from './cells';
import type { Town } from './command';
import { allIn, goodsHeld } from './containers';
import { workOf } from './crafting';
import { FITTINGS } from './fittings';
import { isFurniture } from './furniture';
import type { Happened, PutOut } from './happenings';
import { guestOf } from './guests';
import { ownerOf } from './homes';
import { nearestWalkable, openGround } from './mapRefresh';
import { Placed, fittingsOf, removePlaced } from './placed';
import { isPutAway, putAway } from './putAway';
import { Share, layDown, takeUp } from './putBy';
import { goodsOn, setAside, shelvesOf } from './shelves';
import { Carrying, spills } from './stacks';
import { bedOf } from './rest';
import { giveBack } from './refunds';
import { wearCarried } from './upkeep';
import { SALVAGE } from './wear';
import { putDownFood, putDownWork, standStill } from './work';

/** What is left of a part; `worn`: how a piece of furniture has worn. `newMap`: it goes for no fault of its owner's, who has all of it back, and their furniture whole (`owned`). */
function salvageOf({ kind, site }: Placed, worn: Pick<Carrying, 'wear' | 'mended'>, newMap: boolean, owned: boolean): Carrying[] {
  if (site) return site.brought;
  // Of its own accord nobody takes a building down with their furniture in it; what was left in an abandoned one is lost as all in it is.
  if (isFurniture(kind)) return newMap && owned ? [{ kind, count: 1, ...worn }] : [];
  const share = newMap ? 1 : SALVAGE;
  // Of a fitting that a later release put in, this one can't say (mapNow.ts).
  const { takes = {} } = BUILDS[kind] ?? FITTINGS[kind] ?? {};
  return Object.entries(takes).map(([material, count]) => ({ kind: material, count: Math.floor(count * share) }));
}

/** What it is called: its name, or "the workbench at (4, 5)". */
export const nameOf = ({ map }: Town, { id, kind, x, y }: Placed) =>
  map?.places?.find((p) => p.id === id)?.name ?? `the ${BUILDS[kind]?.names[0] ?? kind} at ${cellText({ x, y })}`;

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The cell in front of its door; of what has none, its own. */
function frontOf({ kind, x, y }: Placed) {
  const { size: [, h] = [0, 0], door: [column] = [] } = BUILDS[kind] ?? {};
  return column === undefined ? { x, y } : { x: x + column, y: y + h };
}

/** Whoever was on either floor is in front of the door, awake, and at nothing. */
function putOut(town: Town, id: string, front: { x: number; y: number }): PutOut[] {
  const out: PutOut[] = [];
  const parts = new Set([id, ...fittingsOf(town.world.placed, id).map((p) => p.id)]);
  for (const who of town.players()) {
    // Out in the town nobody is inside a lean-to, but for whoever sleeps in it.
    if (buildingOf(who.inside) !== id && !parts.has(bedOf(who) ?? '')) continue;
    standStill(who);
    const eating = putDownFood(who);
    const was = { ...(eating ? { eating } : {}), ...putDownWork(who, { stacks: town.world.stacks, canLie: town.canLie }) };
    delete who.sleep;
    if (who.collapsed) who.collapsed = { since: who.collapsed.since };
    delete who.seat;
    delete who.commitment;
    const others = [...town.players()].filter((p) => p !== who).map((p) => p.position);
    const spot = town.map && nearestWalkable(town.map, front, others);
    who.position = spot ?? { ...front };
    delete who.inside;
    out.push({ what: 'putOut', playerId: who.id, now: town.now, was });
  }
  return out;
}

/** Whether someone but `playerId` sleeps or works in what stands, or at it: then it can't be taken down (town-beo.5). A site can. */
export function isInUse(town: Town, id: string, playerId: string): boolean {
  const { placed } = town.world;
  if (placed.get(id)?.site) return false;
  const all = new Set([id, ...fittingsOf(placed, id).map((p) => p.id)]);
  const isAtIt = ({ inside, sleep, crafting, ...at }: Actor) => (buildingOf(inside) === id && (!!sleep || !!workOf({ crafting, ...at }))) || (!!crafting && 'thingId' in crafting && crafting.thingId !== undefined && all.has(crafting.thingId));
  return [...town.players()].some((p) => p.id !== playerId && (isAtIt(p) || all.has(bedOf(p) ?? '')));
}

/** Something that is still in a building: goods of these kinds in, on or at a fitting, or on the floor of either storey; coins set aside at its counter; or a bed that somebody has for the night; or other furniture that is placed there. */
export type Inside = { at: string; what: string[] } | { coins: number } | { guest: true } | { furniture: string[] };
/** The parts of what stands, in an order that is the same whichever way the town was loaded: the engine and the replay do all in the same one. */
const partsOf = (placed: Town['world']['placed'], thing: Placed) => [thing, ...fittingsOf(placed, thing.id)].sort((a, b) => byText(a.id, b.id));
/** All that whose it is has to see to before it can be taken down; of a place where something is being built, nothing. Water, and the logs of a fire, are no goods. */
export function insideOf({ world }: Pick<Town, 'world'>, id: string): Inside[] {
  const thing = world.placed.get(id)!;
  if (thing.site) return [];
  const goods = (at: string, items: Iterable<{ kind: string }>): Inside[] => {
    const what = [...new Set([...items].map((i) => i.kind))].sort(byText);
    return what.length ? [{ at, what }] : [];
  };
  const hasGuest = (part: Placed) => {
    const guest = guestOf(part, world.clock);
    return guest !== undefined && guest !== ownerOf(world.placed, part)?.character;
  };
  const parts = partsOf(world.placed, thing).flatMap((part): Inside[] => {
    const shelves = shelvesOf(world.counters, part.id);
    const coins = shelves.reduce((sum, shelf) => sum + setAside(shelf), 0);
    return [
      ...goods(part.kind, [...world.stores.values()].filter((s) => s.store === part.id).flatMap((s) => s.items)),
      ...goods(part.kind, goodsHeld(world.things, part)),
      ...goods(part.kind, shelves.flatMap(goodsOn)),
      ...(coins ? [{ coins }] : []),
      ...(hasGuest(part) ? [{ guest: true as const }] : []),
    ];
  });
  const floorOf = (upper: boolean) => [...world.stacks.values()].filter((s) => buildingOf(s.area) === id && isUpstairs(s.area) === upper);
  const furniture = partsOf(world.placed, thing).filter((p) => !p.site && isFurniture(p.kind) && !hasGuest(p)).map((p) => p.kind);
  return [...parts, ...(furniture.length ? [{ furniture }] : []), ...goods('floor', floorOf(false)), ...goods('floor upstairs', floorOf(true))];
}
/** What keeps something of someone's from being taken down; what is nobody's goes with all that is in it. */
export const mustEmpty = (town: Pick<Town, 'world'>, id: string): Inside[] => (ownerOf(town.world.placed, { id }) ? insideOf(town, id) : []);

/** Takes down what is placed, standing or being built, or a fitting by itself, of which nothing `mustEmpty`; `newMap`: a new map has no ground for it. */
export function takeDown(town: Town, id: string, newMap = false): Happened[] {
  const { world } = town;
  const thing = world.placed.get(id)!;
  const building = thing.area === undefined ? undefined : world.placed.get(thing.area);
  const owner = ownerOf(world.placed, thing)?.character;
  // A campfire is never anyone's, and was not abandoned: what is on it stays.
  const abandoned = !thing.site && owner === undefined && !!BUILDS[(building ?? thing).kind]?.owned;
  const name = nameOf(town, thing);
  const front = frontOf(thing);
  const onFloor = () => [...world.stacks.values()].filter((stack) => buildingOf(stack.area) === id);
  if (abandoned) for (const stack of onFloor()) world.stacks.delete(stack.id);
  const happened: Happened[] = [...giveBack(town, id), ...putOut(town, id, front)];
  for (const part of partsOf(world.placed, thing)) if (isPutAway(part)) happened.push(putAway(town, part));

  // What a fitting leaves stays in the room that it stood in.
  const inRoom = building?.room === undefined ? undefined : building.id;
  const groundIn = (area: string | undefined) => (town.map ? openGround(town.map, area) : town.canLie({ inside: area }));
  /** Lays it as near as there is ground, or, with none near, further off. */
  const lay = (goods: Carrying, from: Point, sharesOf: (laid: number) => Share[]) => {
    if (spills(goods.kind) || !goods.count) return;
    const rest = goods.count - layDown(world, goods, from, inRoom, groundIn(inRoom), sharesOf);
    if (!rest) return;
    const outside = frontOf(building ?? thing);
    layDown(world, { ...goods, count: rest }, (town.map && nearestWalkable(town.map, outside)) ?? outside, undefined, groundIn(undefined), sharesOf, Infinity);
  };
  const nobodys = (count: number) => [{ count }];

  // What whoever was put out had been making something of.
  for (const stack of onFloor()) lay(stack, front, takeUp(world, stack));
  const all = partsOf(world.placed, thing);
  if (!abandoned) for (const holder of all) for (const goods of allIn(world.things, holder)) lay(goods, front, nobodys);
  for (const { id: counter } of all) for (const [key, shelf] of world.counters) if (shelf.counter === counter) world.counters.delete(key);

  const left = all.flatMap((part) => salvageOf(part, wearCarried(world.things, part.id), newMap, !abandoned));
  removePlaced(world, id);
  town.rejoin('opened');
  // There is new ground, where it stood.
  for (const material of left) lay(material, thing, nobodys);
  if (newMap && owner !== undefined) happened.push({ what: 'takenDown', name, owner });
  return happened;
}
