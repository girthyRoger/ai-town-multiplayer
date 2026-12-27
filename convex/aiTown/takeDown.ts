// What was put up is taken down (town-beo): by whoever may, or as there is no ground for it on a new map. The rules here work
// on plain data, so that the command does it in the engine and in the player API's replay alike.
//
// It goes in this order, so that at every step whoever and whatever was in it is somewhere they can be: whoever is
// inside stops, wakes and is put out in front of the door; then the goods inside, on the floor, stored, in the oven and on the
// fire; then the thing goes, and what is fitted into it, and with them its room; and what is left of its materials lies where
// it stood.
//
// Of the goods nothing is lost, but for water, which is spilled. They lie where players can get to them, and what finds no
// ground near is kept (kept.ts) for whoever stored it, or else for whose the building is; if it is nobody's, it lies further off.

import type { Point } from '../util/types';
import type { Actor } from './actor';
import { BUILDS } from './builds';
import { cellText } from './cells';
import type { Town } from './command';
import { clearCounter } from './counterCommands';
import { allIn } from './containers';
import { workOf } from './crafting';
import { FITTINGS } from './fittings';
import type { Happened, PutOut } from './happenings';
import { keepGoods } from './kept';
import { nearestWalkable, openGround } from './mapRefresh';
import { Placed, fittingsOf, removePlaced } from './placed';
import { Share, layDown, takeUp } from './putBy';
import { Carrying, spills } from './stacks';
import { SALVAGE } from './wear';
import { putDownFood, putDownWork, standStill } from './work';

function salvageOf({ kind, site }: Placed, share: number): Carrying[] {
  if (site) return site.brought;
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
  const isAtIt = ({ inside, sleep, crafting, ...at }: Actor) => (inside === id && (!!sleep || !!workOf({ crafting, ...at }))) || (!!crafting && 'thingId' in crafting && crafting.thingId !== undefined && all.has(crafting.thingId));
  return [...town.players()].some((p) => p.id !== playerId && isAtIt(p));
}

/** Takes down what is placed, standing or being built, or a fitting by itself; `newMap`: a new map has no ground for it. */
export function takeDown(town: Town, id: string, newMap = false): Happened[] {
  const { world } = town;
  const thing = world.placed.get(id)!;
  const building = thing.area === undefined ? undefined : world.placed.get(thing.area);
  const owner = (thing.owner ?? building?.owner)?.character;
  const name = nameOf(town, thing);
  const front = frontOf(thing);
  const happened: Happened[] = putOut(town, id, front);

  // A fitting's goods stay in the room that it stood in.
  const inRoom = building?.room === undefined ? undefined : building.id;
  const groundIn = (area: string | undefined) => (town.map ? openGround(town.map, area) : town.canLie({ inside: area }));
  const keptFor = new Set<string>();
  // The kinds that found no ground near: thousands of a kind that do not join are not each to look for it again.
  const full = new Set<string>();
  const lay = (goods: Carrying, from: Point, keeper: string | undefined, sharesOf: (laid: number) => Share[]) => {
    if (spills(goods.kind) || !goods.count) return;
    const laid = full.has(goods.kind) ? 0 : layDown(world, goods, from, inRoom, groundIn(inRoom), sharesOf);
    const rest = { ...goods, count: goods.count - laid };
    if (!rest.count) return;
    if (keeper === undefined) {
      const outside = frontOf(building ?? thing);
      layDown(world, rest, (town.map && nearestWalkable(town.map, outside)) ?? outside, undefined, groundIn(undefined), sharesOf, Infinity);
      return;
    }
    full.add(goods.kind);
    keepGoods(world.kept, keeper, rest);
    keptFor.add(keeper);
  };
  const nobodys = (count: number) => [{ count }];

  for (const stack of [...world.stacks.values()]) if (stack.area === id) lay(stack, front, owner, takeUp(world, stack));
  // In an order that is the same whichever way the town was loaded: the engine and the replay lay each on the same cell.
  const all = [thing, ...fittingsOf(world.placed, id)].sort((a, b) => byText(a.id, b.id));
  const ids = new Set(all.map((p) => p.id));
  const stores = [...world.stores.values()].filter((s) => ids.has(s.store)).sort((a, b) => byText(a.store, b.store) || byText(a.character, b.character));
  for (const { character, items } of stores) {
    for (const item of [...items].sort((a, b) => byText(a.kind, b.kind))) lay(item, front, character, (count) => [{ character, count }]);
  }
  // What was on a counter is kept: it was for sale, and is not to be had by who comes first.
  for (const { id: counter } of all) for (const character of clearCounter(town, counter)) keptFor.add(character);
  for (const holder of all) for (const goods of allIn(world.things, holder)) lay(goods, front, owner, nobodys);

  removePlaced(world, id);
  town.rejoin('opened');
  // There is new ground, where it stood.
  full.clear();
  for (const part of all) for (const material of salvageOf(part, newMap ? 1 : SALVAGE)) lay(material, thing, owner, nobodys);
  if (keptFor.size || newMap) happened.push({ what: 'takenDown', name, ...(owner === undefined ? {} : { owner }), newMap, keptFor: [...keptFor] });
  return happened;
}
