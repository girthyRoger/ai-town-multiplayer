// The map of the town on the wall of the public building (town-b4k.13): all of the town told by its cells, to whoever reads
// it there, so that they can find what is out of their view, and ground to build on. Told from the map as it is now
// (mapNow.ts), with what players have built. Not on it: people, fields, trees one by one, and what is in a room.
//
// Nothing is left out for its length: things of a kind are told as one shape, and a building is one short line. What a
// place is like would make it as long again, so that is told of one place at a time, by `placeAbout`.
import { BUILDS, isBuild } from './builds';
import { Cells, whereText } from './cells';
import { DOOR, ThingDef, isThingKind } from './things';
import { isTree } from './trees';
import { matchName } from './vision';
import type { Place, SerializedWorldMap } from './worldMap';

type Town = Pick<SerializedWorldMap, 'places' | 'things'>;
export type TownMapSection = { kind: 'map'; text: string; lines: string[] };

// Which places are told together, by the beginning of their tile class; the first that fits. Those of none are told last.
const PARTS: Array<{ text: string; classes: string[] }> = [
  { text: 'Buildings:', classes: ['structure.'] },
  { text: 'Roads and bridges:', classes: ['ground.path', 'ground.road', 'ground.bridge'] },
  { text: 'Open ground:', classes: ['ground.'] },
  { text: 'Water:', classes: ['water.'] },
  { text: 'Woods and rock:', classes: ['vegetation.', 'rock.'] },
  { text: 'Other places:', classes: [''] },
];
const partOf = ({ classId }: Place) => PARTS.find(({ classes }) => classes.some((c) => classId.startsWith(c)))!;

/** The cells of a building's doors, out in the town: in its wall, or in front of it and leading to its room. */
const doorOf = ({ id, cells }: Place, { things = [] }: Town): Cells =>
  things.filter((t) => t.kind === DOOR && t.area === undefined).flatMap((t) => t.cells.filter(([x, y]) => t.leads === id || cells.some((c) => c[0] === x && c[1] === y)));

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
function placeLine(place: Place, town: Town): string {
  const door = doorOf(place, town);
  return `${place.name} at ${whereText(place.cells)}${door.length ? `, door at ${whereText(door)}` : ''}`;
}

/** All that is read on the map, part by part; one of which there is nothing is not told. */
export function townMapSections(map: Pick<SerializedWorldMap, 'width' | 'height' | 'townWidth' | 'places' | 'things'>): TownMapSection[] {
  const { places = [], things = [], width, height, townWidth = width } = map;
  // What players built is a thing and a place in one.
  const built = new Set(things.map((t) => t.id));
  const section = (text: string, lines: string[]): TownMapSection[] => (lines.length ? [{ kind: 'map', text, lines }] : []);
  const told = (text: string, some: Place[]) => section(text, [...some].sort(byName).map((p) => placeLine(p, map)));
  const [buildings, ...grounds] = PARTS.map((part) => ({ text: part.text, places: places.filter((p) => !built.has(p.id) && partOf(p) === part) }));
  return [
    { kind: 'map', text: `Map ${townWidth} by ${height}. A cell is (x, y): x grows to the east, y to the south. A shape is told row by row, as y: x to x.`, lines: [] },
    ...told(buildings.text, buildings.places),
    ...told('Built by players:', places.filter((p) => built.has(p.id))),
    ...section('Things:', thingLines(things, new Set(places.map((p) => p.id)))),
    ...grounds.flatMap((part) => told(part.text, part.places)),
  ];
}

/** The things out in the town that are no place of their own, those of a kind together. */
function thingLines(things: ThingDef[], places: ReadonlySet<string>): string[] {
  const kinds = new Map<string, Array<Cells[number]>>();
  for (const thing of things) {
    if (thing.area !== undefined || places.has(thing.id) || thing.kind === DOOR || isTree(thing) || !isThingKind(thing.kind)) continue;
    const name = isBuild(thing.kind) ? BUILDS[thing.kind].names[0] : thing.kind;
    kinds.set(name, [...(kinds.get(name) ?? []), ...thing.cells]);
  }
  return [...kinds].map(([name, cells]) => ({ name, cells })).sort(byName).map(({ name, cells }) => `${name} at ${whereText(cells)}`);
}

export type PlaceAbout = { name: string; where: string; text: string };
/** What the map says of a place wherever it is, by its name or a part of it: its cells, and what it is like. Several, if the name fits several; none, if it fits none. */
export const placeAbout = (name: string, town: Town): PlaceAbout[] =>
  matchName(town.places ?? [], name).map((place) => {
    const door = doorOf(place, town);
    return { name: place.name, where: whereText(place.cells), text: `${place.description}${door.length ? ` Its door is at ${whereText(door)}.` : ''}`.trim() };
  });
