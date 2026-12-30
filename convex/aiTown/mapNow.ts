// The map as it is now: the one that is saved, with what players have put on it (placed.ts) joined in and the felled trees
// taken out (trees.ts), and the public house as a thing to repair while it is run-down (publicHouse.ts). The engine, the player API and the page all read this one, and none of it is ever stored: the
// rooms of players' buildings are in columns east of the saved map, which exist only here; and the flowers and the stumps on
// the ground of what they put up are missing only here, and so are there again once it is gone (town-beo).
//
// What is worked out from a map (mapRefresh.ts, water.ts) is kept by its `objectTiles`. So what does not differ is the
// saved map's own, column by column, and what does is new: nothing is ever written into an array that was given.

import type { Point } from '../util/types';
import type { Cells } from './cells';
import { BUILDING_SITE, BUILDS, Floor, closedBy, floorAt, floorsOf, footprint } from './builds';
import { FITTINGS, Faces } from './fittings';
import { FURNITURE, TABLE } from './furniture';
import { standOn, thingsStanding } from './merchantPlace';
import { aThing } from './names';
import type { Placed } from './placed';
import { PUBLIC_HOUSE_ID, withRunDown } from './publicHouse';
import { Layout, ROOM_LAYER, ROOM_VOID, roomRect, slotCorner } from './rooms';
import { isUnderRoof } from './shelter';
import { DOOR, STAIRS, ThingDef, ThingState } from './things';
import { classProps, isFlowers } from './tileClasses';
import { isFelled, isTree, openedTiles } from './trees';
import type { AreaDef, Place, SerializedWorldMap, TileLayer } from './worldMap';

/** Whether this release has a row for it and for the building it is in: one that a later release put up is saved on, and not there. */
export const isKnown = (placed: ReadonlyMap<string, Placed>, { kind, area }: Placed): boolean =>
  (Object.hasOwn(BUILDS, kind) || Object.hasOwn(FITTINGS, kind)) && (area === undefined || Object.hasOwn(BUILDS, placed.get(area)?.kind ?? ''));

// Tall enough to be seen from as far as a person.
const SITE_HEIGHT = 1;

// A cell of the layers that is open, and one that is closed: 0, as in the saved map, for the page draws them too and
// that is the atlas's empty tile.
const OPEN = -1;
const CLOSED = 0;

/** Whether the state of a thing is one that the map is put together from. All others may change with the map as it was. */
export const showsOnMap = ({ id, felledFor }: ThingState) => felledFor !== undefined || id === PUBLIC_HOUSE_ID;

type Room = Pick<Floor, 'slot' | 'layout'>;

/** The map as it is now; the very same one while there is nothing to join. `visitor`: where the merchant stands (merchantPlace.ts), if they do. */
export function mapNow<Saved extends SerializedWorldMap>(map: Saved, placed: ReadonlyMap<string, Placed>, states: Map<string, ThingState>, visitor?: Point): Saved {
  const now = joined(withRunDown(map, states), placed, states);
  return visitor ? { ...now, things: [...(now.things ?? []), ...thingsStanding(visitor)], objectTiles: withClosed(now.objectTiles, standOn(visitor)) } : now;
}
function joined<Saved extends SerializedWorldMap>(map: Saved, placed: ReadonlyMap<string, Placed>, states: Map<string, ThingState>): Saved {
  const opened = openedTiles(map.objectTiles, map.things ?? [], states);
  if (!placed.size) return opened === map.objectTiles ? map : { ...map, objectTiles: opened };
  const covered = [...placed.values()].filter((p) => p.area === undefined && isKnown(placed, p)).flatMap(footprint);
  const things = withoutStumps(map.things ?? [], covered, states);
  const areas: AreaDef[] = [...(map.areas ?? [])];
  const rooms: Room[] = [];
  const closed: Array<Cells[number]> = [];
  const places = placesOf(placed);
  const seatsOf = seatsIn(placed);
  for (const thing of placed.values()) {
    if (!isKnown(placed, thing) || isUnderRoof(thing)) continue;
    const building = thing.area === undefined ? undefined : placed.get(thing.area);
    const floor = building && floorAt(building, thing);
    things.push({ id: thing.id, kind: thing.site ? BUILDING_SITE : thing.kind, cells: cellsOf(footprint(thing)), ...(floor ? { area: floor.area } : thing.area === undefined ? {} : { near: thing.area }), ...(floor && !thing.site && thing.kind === TABLE ? { seats: seatsOf(thing, floor) } : {}) });
    if (thing.site) continue;
    closed.push(...closedBy(thing));
    const [room, upper] = floorsOf(thing);
    if (!room) continue;
    rooms.push(room);
    things.push(...doorsOf(thing, room));
    const { name } = places.get(thing.id)!;
    areas.push({ id: thing.id, name, rect: roomRect(room.slot, room.layout), void: ROOM_VOID });
    if (!upper) continue;
    rooms.push(upper);
    things.push(...stairsOf(thing.id, room, upper));
    areas.push({ id: upper.area, name: `the upstairs of ${name}`, rect: roomRect(upper.slot, upper.layout), void: ROOM_VOID });
  }
  const width = Math.max(map.width, ...rooms.map(({ slot, layout }) => roomRect(slot, layout)[2] + 1));
  return {
    ...map,
    width,
    things,
    areas,
    places: [...(map.places ?? []), ...places.values()],
    objectTiles: withClosed(widened(opened, width, map.height, 0, CLOSED, rooms, floorOf), closed),
    bgTiles: widened(withoutFlowers(map.bgTiles, covered), width, map.height, ROOM_LAYER, OPEN, rooms, ({ tiles }) => tiles),
  };
}

const tall = (classId: string) => {
  const { height, blocksSight } = classProps(classId);
  return { height, blocksSight };
};
const cellsOf = (cells: Cells) => cells.map(([x, y]) => [x, y]);
/** A cell of a room, as the grid has it. */
const inRoom = ({ slot }: Room, [dx, dy]: number[]) => {
  const { x, y } = slotCorner(slot);
  return [x + dx, y + dy];
};

const FACING: Record<Faces, { dx: number; dy: number }> = { up: { dx: 0, dy: -1 }, down: { dx: 0, dy: 1 }, left: { dx: -1, dy: 0 }, right: { dx: 1, dy: 0 } };
/** The places for chairs that are right beside a table, in the order of its floor, and null for one where no chair stands. */
function seatsIn(placed: ReadonlyMap<string, Placed>) {
  const chairs = new Set([...placed.values()].filter((p) => !p.site && FURNITURE[p.kind]?.goes === 'chair').map(({ x, y }) => `${x},${y}`));
  return (table: Placed, { slot, layout }: Floor): NonNullable<ThingDef['seats']> => {
    const corner = slotCorner(slot);
    const cells = footprint(table);
    return layout.spots.flatMap(({ kind: goes, at, faces = 'down' }) => {
      const [x, y] = [corner.x + at[0], corner.y + at[1]];
      if (goes !== 'chair' || !cells.some(([cx, cy]) => Math.abs(cx - x) + Math.abs(cy - y) === 1)) return [];
      return [chairs.has(`${x},${y}`) ? { x, y, ...FACING[faces] } : null];
    });
  };
}

/** The way in, on its doorstep, and the way out, to the cell in front. */
function doorsOf({ id, kind, x, y }: Placed, room: Room): ThingDef[] {
  const { size: [, h], door = [] } = BUILDS[kind];
  const { entry, exit } = room.layout;
  return [
    { id: `door:${id}:in`, kind: DOOR, cells: door.map((dx) => [x + dx, y + h - 1]), to: inRoom(room, entry!), leads: id },
    { id: `door:${id}:out`, kind: DOOR, cells: [inRoom(room, exit!)], to: [x + door[0], y + h], area: id },
  ];
}

/** The stairs as each floor has them, which lead to where one comes out of them on the other. */
function stairsOf(id: string, room: Floor, upper: Floor): ThingDef[] {
  const flight = (way: 'up' | 'down', from: Floor, to: Floor): ThingDef => ({
    id: `stairs:${id}:${way}`, kind: STAIRS, cells: from.layout.stairs!.cells.map((cell) => inRoom(from, cell)), to: inRoom(to, to.layout.stairs!.end),
    area: from.area, leads: to.area,
  });
  return [flight('up', room, upper), flight('down', upper, room)];
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

// What goes before the name of each of several that are called alike; from the eleventh on, in figures.
const ORDINALS = ['', 'second ', 'third ', 'fourth ', 'fifth ', 'sixth ', 'seventh ', 'eighth ', 'ninth ', 'tenth '];
const ENDINGS = ['th', 'st', 'nd', 'rd'];
/** "", "second ", "11th ", "21st ", "111th " */
const ordinal = (nth: number) => ORDINALS[nth - 1] ?? `${nth}${(Math.floor(nth / 10) % 10 !== 1 && ENDINGS[nth % 10]) || 'th'} `;

/**
 * The buildings among what is placed, and those being built, as named places: "Bram's smithy", "Bram's second smithy",
 * "Bram's building site (a smithy)", "an abandoned smithy". No two are named alike: which is the second is in its row (`numberOf`).
 */
function placesOf(placed: ReadonlyMap<string, Placed>): Map<string, Place> {
  const places = new Map<string, Place>();
  for (const thing of placed.values()) {
    const { id, kind, owner, site, nth = 1 } = thing;
    const { classId, names: [is] = [] } = BUILDS[kind] ?? {};
    if (!classId || !is) continue;
    const what = site ? `${BUILDING_SITE} (${aThing(is)})` : is;

    places.set(id, {
      id,
      name: owner ? `${owner.name}'s ${ordinal(nth)}${what}` : aThing(`${ordinal(nth)}abandoned ${what}`),
      classId,
      description: site ? `Where ${aThing(is)} is being built.` : owner ? `The ${is} that ${owner.name} built.` : `A building that nobody looks after: ${aThing(is)}.`,
      cells: cellsOf(footprint(thing)),
      ...(site ? { height: SITE_HEIGHT, blocksSight: false } : tall(classId)),
    });
  }
  return places;
}

// ---------------------------------------------------------------------------
// Layers
// ---------------------------------------------------------------------------

/** Of a room, which cells are open. */
function floorOf({ w, h, floor }: Layout): TileLayer {
  const cells = Array.from({ length: w }, () => Array<number>(h).fill(CLOSED));
  for (const [x, y] of floor) cells[x][y] = OPEN;
  return cells;
}

/**
 * Layers of the map made wide enough for the rooms, which are drawn into one of them, `into`. Every other column out there is
 * one and the same, of `outside` in that layer and empty in the rest. With no rooms, the same layers.
 */
function widened(layers: TileLayer[], width: number, height: number, into: number, outside: number, rooms: Room[], cellsIn: (layout: Layout) => TileLayer): TileLayer[] {
  if (!rooms.length) return layers;
  return layers.map((layer, l) => {
    const nothing = Array<number>(height).fill(l === into ? outside : OPEN);
    const wide = [...layer, ...Array<number[]>(width - layer.length).fill(nothing)];
    if (l !== into) return wide;
    for (const { slot, layout } of rooms) {
      const { x, y } = slotCorner(slot);
      cellsIn(layout).forEach((column, dx) => {
        const beside = wide[x + dx];
        wide[x + dx] = [...beside.slice(0, y), ...column, ...beside.slice(y + column.length)];
      });
    }
    return wide;
  });
}

/** A layer with one and the same tile on these cells; the same layer if there are none. */
function withTile(layer: TileLayer, cells: Cells, tile: number): TileLayer {
  if (!cells.length) return layer;
  const rows = new Map<number, Set<number>>();
  for (const [x, y] of cells) rows.set(x, (rows.get(x) ?? new Set()).add(y));
  return layer.map((column, x) => (rows.has(x) ? column.map((was, y) => (rows.get(x)!.has(y) ? tile : was)) : column));
}

/** The layers with these cells closed; the same ones if there are none. */
const withClosed = (layers: TileLayer[], cells: Cells) => (cells.length ? layers.map((layer, l) => (l === 0 ? withTile(layer, cells, CLOSED) : layer)) : layers);

/** The layers with no flowers on these cells, only the ground that they grow in; the same ones if there are none. */
function withoutFlowers(layers: TileLayer[], cells: Cells): TileLayer[] {
  const without = layers.map((layer) => withTile(layer, cells.filter(([x, y]) => isFlowers(layer[x]?.[y])), OPEN));
  return without.some((layer, l) => layer !== layers[l]) ? without : layers;
}

/** The things of the map, a felled tree with those of its cells alone that are none of these, and not there if all of them are. */
function withoutStumps(things: ThingDef[], cells: Cells, states: Map<string, ThingState>): ThingDef[] {
  const isCovered = new Set(cells.map(String));
  return things.flatMap((thing) => {
    if (!isTree(thing) || !isFelled(states, thing.id)) return [thing];
    const left = thing.cells.filter((cell) => !isCovered.has(String(cell)));
    return left.length === thing.cells.length ? [thing] : left.length ? [{ ...thing, cells: left }] : [];
  });
}
