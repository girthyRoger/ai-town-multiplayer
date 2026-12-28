// The map as it is now (town-beo): the saved one with what players put up joined in; nothing that was given is written to.
import { areaAt, buildingOf, upstairsOf } from './areas';
import { BUILDING_SITE, BUILDS, closedBy, footprint } from './builds';
import { countReads } from './countReads.forTests';
import { mapNow } from './mapNow';
import { inMainArea, isWalkable, worldMapsEqual } from './mapRefresh';
import { Placed, addPlaced, finishPlaced, placedId, removePlaced } from './placed';
import { BRAM, LOTS, ROSA, TOWN, map, standing } from './placedTown.forTests';
import { LAYOUTS, ROOM_LAYER, roomRect } from './rooms';
import { DOOR, STAIRS } from './things';
import { FLOWERS, tileProps, topTile } from './tileClasses';
import { isTree } from './trees';
import { waterEdge } from './water';
import { SerializedWorldMap, WorldMap } from './worldMap';
import { defaultWorldMap } from '../map';

const NONE = new Map();
const [LOT, OTHER] = LOTS;
const SMITHY = { kind: 'smithy', ...LOT };
const BAKERIES = standing({ kind: 'bakery', ...LOT }, { kind: 'bakery', ...OTHER, owner: ROSA });
const join = (placed: Map<string, Placed>, states = NONE) => mapNow(map, placed, states);
const named = (m: SerializedWorldMap) => m.places!.slice(map.places!.length).map((p) => p.name);

afterEach(() => expect(worldMapsEqual(map, defaultWorldMap())).toBe(true));

test('with nothing put up and no tree felled it is the saved map itself', () => {
  expect(join(new Map())).toBe(map);
});

test('a building is a thing on all its cells and a named place; it closes those that it is drawn to stand on, and only their columns are new', () => {
  const placed = standing({ kind: 'mill', ...LOT });
  const [{ id }] = placed.values();
  const now = join(placed);
  const cells = footprint({ kind: 'mill', ...LOT }).map(([x, y]) => [x, y]);
  expect(id).toBe(`mill:${LOT.x},${LOT.y}`);
  // And what comes with its room.
  const [building, ...within] = now.things!.slice(map.things!.length);
  expect(building).toEqual({ id, kind: 'mill', cells });
  expect(within.map((t) => [t.kind, t.area])).toEqual([[DOOR, undefined], [DOOR, id], [STAIRS, id], [STAIRS, upstairsOf(id)], ['millstone', id], ['counter', id]]);
  expect(now.places!.at(-1)).toMatchObject({ id, name: "Bram's mill", classId: 'structure.windmill', cells, height: expect.any(Number), blocksSight: true });
  expect(isWalkable(now, { x: LOT.x, y: LOT.y })).toBe(true);
  expect(isWalkable(now, { x: LOT.x + 1, y: LOT.y + 2 })).toBe(false);
  expect(now.objectTiles).not.toBe(map.objectTiles);
  expect(now.objectTiles[0].slice(0, map.width).flatMap((column, x) => (column === map.objectTiles[0][x] ? [] : [x]))).toEqual([LOT.x + 1, LOT.x + 2, LOT.x + 3]);
  // One with no room of its own leaves the ground and the size as they are.
  const roomless = join(standing({ kind: 'sawmill', ...LOT }));
  expect(roomless.bgTiles).toBe(map.bgTiles);
  expect(roomless.width).toBe(map.width);
});

test('where one is being built is ground that is held and closes nothing: a thing and a place, and the same layers', () => {
  const now = join(standing({ ...SMITHY, site: { brought: [], done: 0 } }));
  expect(now.objectTiles).toBe(map.objectTiles);
  expect(now.things!.at(-1)).toMatchObject({ kind: BUILDING_SITE, id: `smithy:${LOT.x},${LOT.y}` });
  expect(now.places!.at(-1)).toMatchObject({ name: "Bram's building site (a smithy)", blocksSight: false });
});

test('no two buildings are called alike; one that is nobody\'s is abandoned; a fire pit and a workbench are no places', () => {
  const at = (n: number) => LOTS[n];
  const now = join(standing({ kind: 'smithy', ...at(0) }, { kind: 'smithy', ...at(1) }, { kind: 'smithy', ...at(2), owner: ROSA }, { kind: 'fire pit', ...at(3), owner: undefined }));
  expect(named(now).sort()).toEqual(["Bram's second smithy", "Bram's smithy", "Rosa's smithy"]);
  expect(named(join(standing({ kind: 'bakery', ...at(0), owner: undefined })))).toEqual(['an abandoned bakery']);
  expect(now.things!.at(-1)).toMatchObject({ kind: 'fire pit' });
});

test('a name stays with its building: whatever is built after it, wherever, and whatever else goes', () => {
  const placed = new Map<string, Placed>();
  // The last corners come first by their ids.
  const [first, second, third, fourth] = LOTS.slice(0, 4).map(({ x, y }) => ({ kind: 'smithy', x, y, owner: BRAM })).sort((a, b) => (placedId('', a.x, a.y) < placedId('', b.x, b.y) ? 1 : -1));
  const nameOf = (lot: typeof first) => join(placed).places!.find((p) => p.id === placedId('smithy', lot.x, lot.y))?.name;
  const begin = (lot: typeof first) => addPlaced({ placed }, { ...lot, site: { brought: [], done: 0 } }).id;
  const sites = [first, second].map(begin);
  expect([first, second].map(nameOf)).toEqual(["Bram's building site (a smithy)", "Bram's second building site (a smithy)"]);
  // The second is finished before the first.
  finishPlaced({ placed }, sites[1]);
  expect([first, second].map(nameOf)).toEqual(["Bram's building site (a smithy)", "Bram's smithy"]);
  finishPlaced({ placed }, sites[0]);
  finishPlaced({ placed }, begin(third));
  expect([first, second, third].map(nameOf)).toEqual(["Bram's second smithy", "Bram's smithy", "Bram's third smithy"]);
  removePlaced({ placed, things: new Map(), stores: new Map() }, sites[0]);
  expect([second, third].map(nameOf)).toEqual(["Bram's smithy", "Bram's third smithy"]);
  // The name that is free is given again.
  finishPlaced({ placed }, begin(fourth));
  expect([second, third, fourth].map(nameOf)).toEqual(["Bram's smithy", "Bram's third smithy", "Bram's second smithy"]);
});

test('of very many that are nobody\'s, each has its number in words that are right', () => {
  const names = named(join(standing(...Array.from({ length: 113 }, (_, i) => ({ kind: 'smithy', x: 1 + (i % 10), y: 1 + Math.floor(i / 10), owner: undefined })))));
  expect([1, 8, 10, 11, 12, 18, 21, 22, 23, 80, 101, 111, 113].map((nth) => names[nth - 1])).toEqual([
    'an abandoned smithy', 'an eighth abandoned smithy', 'a tenth abandoned smithy', 'an 11th abandoned smithy', 'a 12th abandoned smithy', 'an 18th abandoned smithy', 'a 21st abandoned smithy',
    'a 22nd abandoned smithy', 'a 23rd abandoned smithy', 'an 80th abandoned smithy', 'a 101st abandoned smithy', 'a 111th abandoned smithy', 'a 113th abandoned smithy',
  ]);
});

test('what comes with a building stands in it from the start: under the roof of one without a room, else in its room', () => {
  const sawmill = join(standing({ kind: 'sawmill', ...LOT }));
  expect(sawmill.things!.slice(map.things!.length)).toEqual([
    { id: `sawmill:${LOT.x},${LOT.y}`, kind: 'sawmill', cells: expect.any(Array) },
    { id: `counter:${LOT.x + 1},${LOT.y + 3}`, kind: 'counter', cells: [[LOT.x + 1, LOT.y + 3]], near: `sawmill:${LOT.x},${LOT.y}` },
    { id: `saw-bench:${LOT.x + 2},${LOT.y + 3}`, kind: 'saw bench', cells: [[LOT.x + 2, LOT.y + 3]], near: `sawmill:${LOT.x},${LOT.y}` },
  ]);
  const bakery = join(standing({ kind: 'bakery', ...LOT }));
  const [x0, y0] = roomRect(0, LAYOUTS.bakeryRoom);
  const oven = LAYOUTS.bakeryRoom.spots.find((s) => s.kind === 'oven')!.at;
  const at = { x: x0 + oven[0], y: y0 + oven[1] };
  expect(bakery.things!.find((t) => t.id === `oven:${at.x},${at.y}`)).toEqual({ id: `oven:${at.x},${at.y}`, kind: 'oven', cells: [[at.x, at.y]], area: `bakery:${LOT.x},${LOT.y}` });
  expect(isWalkable(bakery, at)).toBe(false);
});

test('a building\'s room is drawn east of the saved map as it is laid out, with a door on each side; all else out there is closed', () => {
  const now = join(BAKERIES);
  const layout = LAYOUTS[BUILDS.bakery.room!];
  const ids = [...BAKERIES.values()].filter((p) => p.kind === 'bakery').map((p) => p.id);
  ids.forEach((id, slot) => {
    const area = now.areas!.find((a) => a.id === id)!;
    expect(area).toMatchObject({ rect: roomRect(BAKERIES.get(id)!.room!, layout), name: slot ? "Rosa's bakery" : "Bram's bakery" });
    const [x0, y0, x1, y1] = area.rect;
    layout.tiles.forEach((column, dx) => expect(now.bgTiles[ROOM_LAYER][x0 + dx].slice(y0, y1 + 1)).toEqual(column));
    const doors = now.things!.filter((t) => t.kind === DOOR && t.id.includes(id));
    const { x, y } = BAKERIES.get(id)!;
    expect(doors).toMatchObject([
      { cells: [[x + 1, y + 5], [x + 2, y + 5]], to: [x0 + layout.entry![0], y0 + layout.entry![1]], leads: id },
      { cells: [[x0 + layout.exit![0], y0 + layout.exit![1]]], to: [x + 1, y + 6], area: id },
    ]);
    for (const { to } of doors) expect(isWalkable(now, { x: to![0], y: to![1] })).toBe(true);
    expect(x1).toBeLessThan(now.width);
  });
  for (const layers of [now.bgTiles, now.objectTiles]) for (const layer of layers) expect([layer.length, new Set(layer.map((c) => c.length))]).toEqual([now.width, new Set([map.height])]);
  for (let x = map.width; x < now.width; x++) {
    for (let y = 0; y < map.height; y++) if (isWalkable(now, { x, y })) expect([x, y, ids.includes(buildingOf(areaAt(now.areas, { x, y })?.id) ?? '')]).toEqual([x, y, true]);
  }
});

describe('what is not seen of the ground that something is on (town-beo)', () => {
  const FLOWERY = { kind: 'house', x: 3, y: 4 };
  const classAt = (m: SerializedWorldMap) => ([x, y]: readonly number[]) => tileProps(topTile(m, x, y))?.classId;
  const flowers = footprint(FLOWERY).filter((cell) => classAt(map)(cell) === FLOWERS);

  test.each([['stands', undefined], ['is being built', { brought: [], done: 0 }]])('there are no flowers where something %s, but the grass they grow in; all else is as it was, and once it is gone so are they', (_what, site) => {
    const now = join(standing({ ...FLOWERY, site }));
    expect(flowers).toEqual([[4, 5], [6, 6]]);
    expect(flowers.map(classAt(now))).toEqual(['ground.grass', 'ground.grass']);
    // Of the layers, only the columns that had some are new.
    const changed = map.bgTiles.flatMap((layer, l) => layer.flatMap((column, x) => (now.bgTiles[l][x] === column ? [] : [x])));
    expect(changed).toEqual([4, 6]);
    expect(join(new Map())).toBe(map);
  });

  test('of a stump, the cells that something is on are not told; a tree that stands is as it is', () => {
    const [tree, other] = map.things!.filter(isTree);
    const states = new Map([[tree.id, { id: tree.id, felledFor: 5 }]]);
    const told = (placed: Map<string, Placed>) => join(placed, states).things!.filter(isTree).slice(0, 2);
    const [[x, y], ...rest] = tree.cells;
    expect(told(standing({ kind: 'fire pit', x, y }))).toEqual([{ ...tree, cells: rest }, other]);
    expect(told(standing({ kind: 'smithy', x, y }))[0].id).not.toBe(tree.id);
    expect(told(new Map())).toEqual([tree, other]);
  });
});

describe('as the map changes in the engine (WorldMap.rejoin)', () => {
  const anew = (m: SerializedWorldMap) => ({ ...m, objectTiles: [...m.objectTiles] });
  const reached = (m: SerializedWorldMap) => Array.from({ length: (TOWN.x1 + 1) * map.height }, (_, i) => inMainArea(m, { x: Math.floor(i / map.height), y: i % map.height }));

  test('what is worked out from it is right after a building comes and after it goes, whatever was asked before', () => {
    const w = new WorldMap(map);
    const saved = w.objectTiles;
    const wet = waterEdge(w);
    reached(w);
    // The nearest to water, so that it takes some of the bank away.
    const lot = [...LOTS].sort((a, b) => toWater(a) - toWater(b))[0];
    function toWater({ x, y }: { x: number; y: number }) {
      return Math.min(...wet.map((e) => Math.hypot(e.x - x, e.y - y)));
    }
    w.rejoin(standing({ kind: 'smithy', ...lot }), NONE);
    expect(reached(w)).toEqual(reached(anew(w)));
    expect(waterEdge(w)).toEqual(waterEdge(anew(w)));
    expect(inMainArea(w, lot)).toBe(false);
    w.rejoin(new Map(), NONE);
    expect(w.objectTiles).toBe(saved);
    expect(waterEdge(w)).toBe(wet);
  });

  test('a felled tree and a building at once: both count, and each goes without the other; what is saved is the saved map', () => {
    const tree = map.things!.find(isTree)!;
    const [x, y] = tree.cells[0];
    const felled = new Map([[tree.id, { id: tree.id, felledFor: 5 }]]);
    const w = new WorldMap(map);
    const open = () => [isWalkable(w, { x, y }), isWalkable(w, LOT)];
    w.rejoin(standing(SMITHY), felled);
    expect(open()).toEqual([true, false]);
    expect(worldMapsEqual(w.serialize(), map)).toBe(true);
    w.rejoin(standing(SMITHY), NONE);
    expect(open()).toEqual([false, false]);
    w.rejoin(new Map(), felled);
    expect(open()).toEqual([true, true]);
  });
});

test('forty buildings with rooms are joined by reading no more of the map than the columns they stand in, once, and what lies on their ground', () => {
  const lots = Array.from({ length: 40 }, (_, i) => ({ kind: i % 2 ? 'bakery' : 'sawmill', x: 1 + 6 * (i % 10), y: 1 + 7 * Math.floor(i / 10) }));
  const { counted, reads } = countReads(map);
  const now = mapNow(counted, standing(...lots), NONE);
  const closed = new Set(lots.flatMap((lot) => closedBy(lot).map(([x]) => x)));
  const ground = lots.flatMap(footprint);
  const flowery = new Set(ground.filter(([x, y]) => tileProps(topTile(map, x, y))?.classId === FLOWERS).map(([x]) => x));
  expect(reads().cells).toBe((closed.size + flowery.size) * map.height + ground.length * map.bgTiles.length);
  // Once, for its trees.
  expect(reads().things).toBeLessThanOrEqual(map.things!.length);
  // Of the columns east of the town, those that no room is in are one and the same.
  const rooms = now.areas!.slice(map.areas!.length).map(({ rect: [x0, , x1] }) => x1 - x0 + 1);
  const made = new Set([...now.objectTiles, ...now.bgTiles].flat()).size - new Set([...map.objectTiles, ...map.bgTiles].flat()).size;
  expect(made).toBeLessThanOrEqual(closed.size + 2 * rooms.reduce((sum, w) => sum + w, 0) + map.objectTiles.length + map.bgTiles.length);
});
