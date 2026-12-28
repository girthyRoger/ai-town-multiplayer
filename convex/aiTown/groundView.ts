// What `look` sends a CLI that knows the ground (contract 0.4.18, epic town-zy8): every person, thing and place by its cells
// in place of how far off it is and which way; the character's own property, wherever they are; and the water, the trees and
// the open ground about them. What is in view, and in which order, is the same for every CLI (vision.ts, things.ts).
import { VISION } from '../constants';
import { SERVED_CONTRACTS } from '../contract';
import { distance } from '../util/geometry';
import type { Point } from '../util/types';
import type { Actor } from './actor';
import { floorOf, insideText, townWidth } from './areas';
import { Cells, boxCells, cellText, shapeText, whereText } from './cells';
import { MAY_WORK, Soil, cellOf, fieldName, ownFieldText, partsByCells, reaches, unnamedFieldText } from './fields';
import { GroundTown, openPatches } from './ground';
import type { Placed } from './placed';
import { placedName, propertyOf, propertyWhere } from './property';
import { withinReach } from './reach';
import type { Route, RouteStop } from './routes';
import { kindName } from './telling';
import { DOOR, ThingInView, ThingState } from './things';
import { tileProps, topTile } from './tileClasses';
import { handsReach } from './trades';
import { isFelled, isTree } from './trees';
import { PlaceInView, PlayerInView, nearestCell } from './vision';
import type { Place, SerializedWorldMap } from './worldMap';

/** Who looks, and the town as the commands they have sent leave it. */
export type GroundLook = {
  me: Actor;
  map: SerializedWorldMap;
  soil: Soil;
  placed: ReadonlyMap<string, Placed>;
  states: Map<string, ThingState>;
};

const isNear = (from: Point) => ([x, y]: readonly number[]) => distance(from, { x, y }) <= VISION.playerRange;

/** What is told of a person, a thing or a place whatever the CLI, without what only an older one is told. */
function withoutAway<T extends { distance: number; direction: unknown }>({ distance: _, direction: __, ...told }: T) {
  return told;
}

export function playerByCells(p: PlayerInView, me: Actor, them: Actor | undefined) {
  return { ...withoutAway(p), where: cellText(p.position), ...(them && handsReach(me, them) ? { inReach: true } : {}) };
}

/** A thing, with all its cells; a field of one's own by what grows where in it. `name`: what it is called, where that is not its kind, which is already the one that the CLI knows. */
export function thingByCells(thing: ThingInView, { me, map, soil, placed }: GroundLook) {
  const { nearest: _, near: __, ...told } = withoutAway(thing);
  const field = soil.fieldOf(thing.id);
  const built = placed.get(thing.id);
  const name = field ? fieldName(field, me) : built?.owner ? placedName(built, me, map.places ?? []) : kindName(SERVED_CONTRACTS[0], thing.kind);
  return {
    ...told,
    ...(name === thing.kind ? {} : { name }),
    where: whereText(thing.cells),
    ...(withinReach(me.position, thing) ? { inReach: true } : {}),
    ...(field && (thing.mine ? { text: ownFieldText(field), parts: partsByCells(field, me).map(({ text, cells }) => ({ text, where: whereText(cells) })) } : { text: `${unnamedFieldText(field, me)}${thing.allowed ? MAY_WORK : ''}` })),
  };
}

// A building is told whole. Of ground, water, woods and rock, which can run on across the map, what is as near as a person is seen.
const isBuilding = ({ classId }: Pick<Place, 'classId'>) => classId.startsWith('structure.');
/** Where a place is. `far`: it is in view, and none of it is so near: the nearest cell of it. */
function placeWhere(place: Place, from: Point): { where: string; far?: true } {
  const cells = isBuilding(place) ? place.cells : place.cells.filter(isNear(from));
  return cells.length ? { where: whereText(cells) } : { where: cellText(nearestCell(place, from).cell), far: true };
}

export function placeByCells(shown: PlaceInView, { me: { position }, map: { places = [] } }: GroundLook) {
  const { nearest: _, route, ...told } = withoutAway(shown);
  const placeOf = (id: string) => places.find((p) => p.id === id)!;
  const place = placeOf(shown.id);
  const stop = (s: RouteStop) => ({ ...s, where: placeWhere(placeOf(s.id), position).where });
  const byCells = ({ ways, ...more }: Route) => ({ ...more, ways: ways.map((way) => ({ ...way, past: way.past.map(stop), to: way.to && stop(way.to) })) });
  return {
    ...told,
    ...(route ? { route: byCells(route) } : {}),
    ...placeWhere(place, position),
    ...(place.cells.some(([x, y]) => reaches(position, { x, y })) ? { inReach: true } : {}),
  };
}

/** The cells round someone, those they see a person on, that are of some sort. */
function cellsNear(from: Point, map: SerializedWorldMap, is: (x: number, y: number) => boolean): Cells {
  const view = viewBox(from);
  const box = { x0: Math.max(view.x0, 0), y0: Math.max(view.y0, 0), x1: Math.min(view.x1, townWidth(map) - 1), y1: Math.min(view.y1, map.height - 1) };
  return boxCells(box).filter((cell) => isNear(from)(cell) && is(cell[0], cell[1]));
}
function viewBox(from: Point) {
  const { x, y } = cellOf(from);
  return { x0: x - VISION.playerRange, y0: y - VISION.playerRange, x1: x + VISION.playerRange, y1: y + VISION.playerRange };
}

/** A character's own property, wherever they are, in the town or out of it. */
export const mineTold = (town: { soil: Soil; placed: ReadonlyMap<string, Placed> }, who: Pick<Actor, 'human'>, places: Place[]) =>
  propertyOf(town, who, places).map((own) => ({ what: own.what, where: propertyWhere(own) }));

/** Besides who and what is in view: out in the town the ground about them, or in a room which it is. */
export function surroundings({ me: { position, inside }, map, soil, states }: Omit<GroundLook, 'placed'>) {
  if (inside) {
    const out = map.things?.find((t) => t.kind === DOOR && t.area === inside)?.to;
    const floor = floorOf(map.areas, inside);
    const ways = [...(out ? [`its door leads out to ${cellText({ x: out[0], y: out[1] })}`] : []), ...(floor ? [`its stairs lead ${floor === 'upstairs' ? 'down' : 'up'}`] : [])];
    return { room: `You are ${insideText(map.areas, inside)}${ways.length ? `; ${ways.join(', and ')}` : ''}.` };
  }
  const water = cellsNear(position, map, (x, y) => tileProps(topTile(map, x, y))?.classId === 'water.open');
  const trees = (map.things ?? []).filter((t) => isTree(t) && !isFelled(states, t.id)).flatMap((t) => t.cells.filter(isNear(position)));
  const ground: GroundTown = { map, soil };
  return {
    ...(water.length ? { water: whereText(water) } : {}),
    ...(trees.length ? { trees: whereText(trees) } : {}),
    open: openPatches(viewBox(position), ground).map((patch) => shapeText(boxCells(patch))),
  };
}
