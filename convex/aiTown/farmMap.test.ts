// What the generated map must guarantee for the life of the town (epic town-b4k; before it town-ryd.7): the public building
// and its room, the board, the stand, rocks with ore and water that can be reached, none of the buildings that players put up
// themselves, and thing ids that a refresh after a deploy keeps.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defaultWorldMap } from '../map';
import { areaAt } from './areas';
import { BUILDS } from './builds';
import { FITTINGS } from './fittings';
import { misfits } from './ground';
import { mapNow } from './mapNow';
import { inMainArea, isWalkable } from './mapRefresh';
import { person, placedTown, standing } from './placedTown.forTests';
import { withinReach } from './reach';
import { DOOR, ThingDef, ThingState, isThingKind, placeBy } from './things';
import { cellProps } from './tileClasses';
import { TREE_REGROW_MS, isTree } from './trees';

const map = defaultWorldMap();
const things = map.things!;
const place = (id: string) => map.places!.find((p) => p.id === id)!;
const props = (x: number, y: number) => cellProps(map, x, y);
const of = (...kinds: string[]) => things.filter((t) => kinds.includes(t.kind));
const around = ([x, y]: number[]) =>
  [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [x + dx, y + dy])).filter(([a, b]) => a !== x || b !== y);
// Cells a player out in the town can walk to and stand on.
const open = ([x, y]: number[]) => x >= 0 && y >= 0 && x < map.townWidth! && y < map.height && inMainArea(map, { x, y });

describe('the public building (town-b4k.9, town-b4k.10)', () => {
  const into = things.find((t) => t.id === 'door:public-house:in')!;
  const out = things.find((t) => t.id === 'door:public-house:out')!;
  const room = map.areas!.find((a) => a.id === 'public-house')!;

  test('stands by the crossroads, set back from the road, is named, and its door is in the middle of the bottom row', () => {
    const { name, cells, height, blocksSight } = place('public-house');
    expect(name).toBe('the public house');
    const [xs, ys] = [cells.map(([x]) => x), cells.map(([, y]) => y)];
    expect([cells.length, Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([30, 29, 33, 18, 23]);
    for (const [x, y] of cells) expect([x, y, props(x, y).walkable]).toEqual([x, y, false]);
    // The map draws nothing of it, for its picture changes as it is mended; it is as tall as a house all the same.
    expect([height, blocksSight]).toEqual([2, true]);
    expect(into.cells).toEqual([[31, 23]]);
    expect(placeBy(into, map.places!)).toEqual({ id: 'public-house', name: 'the public house' });
    // Two rows of grass before the road, the first of them clear of the board as it is drawn.
    for (const x of [28, 29, 30, 31, 32, 33]) expect([x, open([x, 24]), props(x, 26).classId]).toEqual([x, true, 'ground.path']);
  });

  test('its door is within reach of a walkable cell on both sides', () => {
    for (const [x, y] of into.cells) expect([x, open([x, y + 1])]).toEqual([x, true]);
    expect(out.to).toEqual([31, 24]);
    // Inside: the doormat, where a player arrives, is next to the way out.
    const doormat = { x: into.to![0], y: into.to![1] };
    expect(isWalkable(map, doormat)).toBe(true);
    expect(withinReach(doormat, out)).toBe(true);
    // The way out is in the middle of the room, as the door is of the building.
    const [x0, , x1] = room.rect;
    expect(out.cells[0][0]).toBe((x0 + x1) / 2);
  });

  test('its room holds the chest, the bookshelf, a stove, the town map, a draughts table and a counter, each of which can be used from the floor, 26 cells of which are free besides the doormat', () => {
    const start = into.to!;
    const seen = new Set([start.join()]);
    const reached = [start];
    for (const c of reached)
      for (const [x, y] of around(c)) {
        if ((x !== c[0] && y !== c[1]) || seen.has(`${x},${y}`)) continue;
        if (!isWalkable(map, { x, y }) || areaAt(map.areas, { x, y })?.id !== 'public-house') continue;
        seen.add(`${x},${y}`);
        reached.push([x, y]);
      }
    const doorway = [start, ...out.cells].map(String);
    expect(reached.filter((c) => !doorway.includes(String(c))).length).toBe(26);
    const [x0, y0] = room.rect;
    const furniture = things.filter((t) => t.area === 'public-house' && t.kind !== DOOR);
    expect(Object.fromEntries(furniture.map((t) => [t.id, t.cells.map(([x, y]) => [x - x0, y - y0])]))).toEqual({
      'chest:public-house:1': [[3, 4]],
      'town-map:public-house:1': [[4, 3]],
      'stove:public-house:1': [[6, 4], [7, 4]],
      'bookshelf:public-house:1': [[9, 4]],
      'draughts-table:public-house:1': [[3, 8], [4, 8], [5, 8]],
      'counter:public-house:1': [[9, 7]],
    });
    for (const t of furniture) {
      for (const [x, y] of t.cells) expect([t.id, isWalkable(map, { x, y })]).toEqual([t.id, false]);
      const beside = t.cells.flatMap(([x, y]) => [[x, y + 1], [x, y - 1], [x - 1, y], [x + 1, y]]);
      expect([t.id, beside.some((c) => seen.has(String(c)))]).toEqual([t.id, true]);
    }
  });
});

describe('the town around it', () => {
  test('a new town has no house, bakery, windmill, oven, bed, barrel or fire: players build what they need (town-b4k.9, criterion 1)', () => {
    const built = [...Object.keys(BUILDS), ...Object.keys(FITTINGS), 'windmill', 'barrel'].filter((kind) => !['chest', 'counter'].includes(kind));
    expect(of(...built)).toEqual([]);
    expect(map.places!.filter((p) => p.classId.startsWith('structure.')).map((p) => p.id)).toEqual(['public-house']);
    expect(map.areas!.map((a) => a.id)).toEqual(['public-house']);
    for (let x = 0; x < map.townWidth!; x++)
      for (let y = 0; y < map.height; y++) expect([x, y, props(x, y).classId]).not.toEqual([x, y, expect.stringMatching(/^(structure|prop\.barrel)/)]);
    for (const { id, kind } of things) expect([id, isThingKind(kind)]).toEqual([id, true]);
  });

  test('a road runs east from the north road to the edge of the map, two rows wide (town-b4k.9)', () => {
    for (let x = 34; x < map.townWidth!; x++) for (const y of [18, 19]) expect([x, y, open([x, y]), props(x, y).classId]).toEqual([x, y, true, 'ground.path']);
    expect(place('east-road').cells).toHaveLength(56);
  });

  test('five rocks with copper lie at the south cliffs and four with iron by the cave, each of which can be mined from a cell beside it (town-beo.6)', () => {
    const at = (kind: string) => of(kind).map((t) => t.cells).flat().sort(([ax, ay], [bx, by]) => ay - by || ax - bx);
    expect(at('copper rock')).toEqual([[10, 39], [12, 39], [11, 41], [9, 42], [13, 42]]);
    expect(at('iron rock')).toEqual([[1, 37], [2, 37], [1, 38], [2, 38]]);
    const near = (t: ThingDef, id: string) => Math.min(...place(id).cells.map(([x, y]) => Math.hypot(x - t.cells[0][0], y - t.cells[0][1])));
    for (const t of of('copper rock', 'iron rock')) {
      const [[x, y]] = t.cells;
      expect(t.id).toBe(`${t.kind.replace(' ', '-')}:${x},${y}`);
      expect([t.id, isWalkable(map, { x, y })]).toEqual([t.id, false]);
      expect([t.id, [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].some(open)]).toEqual([t.id, true]);
      expect([t.id, near(t, t.kind === 'copper rock' ? 'south-cliffs' : 'cave') < 8]).toEqual([t.id, true]);
    }
  });

  test('one stand, one board and one chest, each on blocked cells and open to use: the stand along its whole front, the board from the road, the chest in the public building (town-3fb.9, town-b4k.9)', () => {
    const [[stand], [board], [chest]] = [of('stand'), of('board'), of('chest')];
    expect([of('stand'), of('board'), of('chest')].map((x) => x.length)).toEqual([1, 1, 1]);
    for (const t of [stand, board, chest]) for (const [x, y] of t.cells) expect([t.id, isWalkable(map, { x, y })]).toEqual([t.id, false]);
    // In front of the stand, corners included, is road, all of it in reach; behind it is ground, out of reach.
    const front = [35, 36, 37, 38, 39].map((x) => ({ x, y: stand.cells[0][1] + 1 }));
    for (const at of front) expect([at, open([at.x, at.y]), withinReach(at, stand), props(at.x, at.y).classId]).toEqual([at, true, true, 'ground.path']);
    expect(withinReach({ x: 37, y: stand.cells[0][1] - 1 }, stand)).toBe(false);
    // Just east of the bridge, whose picture ends beside it.
    expect(board.cells).toEqual([[28, 25], [29, 25]]);
    for (const [x, y] of board.cells) expect([x, open([x, y + 1]), withinReach({ x, y: y + 1 }, board), props(x, y + 1).classId]).toEqual([x, true, true, 'ground.path']);
    expect(chest.area).toBe('public-house');
    const beside = around(chest.cells[0]).filter(([x, y]) => isWalkable(map, { x, y }));
    expect(beside.length).toBeGreaterThan(1);
    for (const [x, y] of beside) expect(areaAt(map.areas, { x, y })?.id).toBe('public-house');
  });

  test('the pond, the stream and the lake each have walkable bank next to open water', () => {
    for (const id of ['pond', 'stream', 'lake']) {
      const bank = place(id)
        .cells.filter(([x, y]) => props(x, y).classId === 'water.open' && !props(x, y).walkable)
        .flatMap(around)
        .filter((c) => open(c) && props(c[0], c[1]).classId !== 'ground.bridge');
      expect([id, bank.length > 0]).toEqual([id, true]);
    }
  });

  test('the things there were before keep their ids, and all but the board their cells, so a refresh keeps their state', () => {
    const before: Record<string, number[][]> = {
      'bush:1': [[5, 13], [5, 14], [6, 13], [6, 14], [7, 13], [7, 14]],
      'bush:2': [[1, 29], [1, 30], [2, 29], [2, 30], [3, 29], [3, 30]],
      'bush:3': [[21, 39], [21, 40], [22, 39], [22, 40], [23, 39], [23, 40]],
      'bush:4': [[43, 44], [43, 45], [44, 44], [44, 45], [45, 44], [45, 45]],
      'bush:5': [[59, 28], [59, 29], [60, 28], [60, 29], [61, 28], [61, 29]],
      'bush:6': [[30, 16], [30, 17], [31, 16], [31, 17], [32, 16], [32, 17]],
      'stand:1': [[36, 25], [37, 25], [38, 25]],
      'board:1': [[28, 25], [29, 25]],
      'fishing-spot:1': [[38, 37]],
      'fishing-spot:2': [[21, 14]],
      'fishing-spot:3': [[28, 14]],
      'fishing-spot:4': [[22, 24]],
      'door:public-house:in': [[31, 23]],
      'door:public-house:out': [[79, 9]],
    };
    const now = Object.fromEntries(things.map((t) => [t.id, t.cells]));
    expect(now).toMatchObject(before);
    expect(new Set(things.map((t) => t.id)).size).toBe(things.length);
    expect(of(DOOR).length).toBe(2);
  });
});

// As many as were found to fit at once, on ground that nobody has tilled: what a change to the map may not make less. A bakery is as
// large as a smithy, and a mill as a house.
const AS_IT_IS: Array<[kind: string, count: number, corners: number[][]]> = [
  ['smithy', 11, [[9, 3], [9, 15], [10, 27], [17, 28], [40, 22], [42, 12], [45, 5], [46, 21], [52, 20], [53, 27], [58, 20]]],
  ['house', 10, [[10, 3], [11, 28], [12, 13], [18, 28], [40, 21], [43, 9], [46, 24], [52, 20], [53, 28], [58, 20]]],
  ['sawmill', 21, [[8, 5], [9, 14], [10, 27], [13, 3], [14, 14], [15, 28], [20, 30], [34, 29], [39, 20], [42, 26], [43, 9], [44, 14], [44, 21], [48, 5], [48, 27], [49, 21], [54, 22], [54, 27], [55, 32], [55, 37], [59, 23]]],
];
// And once players have cut down every tree there is: about what they can hope to make room for.
const WITH_NO_TREES: typeof AS_IT_IS = [
  ['smithy', 19, [[9, 3], [11, 30], [13, 14], [17, 28], [36, 10], [40, 21], [40, 35], [43, 12], [46, 3], [46, 20], [48, 27], [51, 12], [51, 39], [52, 3], [52, 20], [57, 35], [58, 1], [58, 8], [58, 20]]],
  ['house', 18, [[11, 1], [12, 31], [13, 13], [18, 28], [36, 11], [40, 21], [41, 35], [42, 11], [45, 2], [46, 20], [48, 28], [48, 40], [51, 2], [52, 20], [56, 10], [57, 2], [57, 33], [58, 20]]],
  ['sawmill', 49, [[1, 16], [1, 24], [6, 17], [7, 1], [7, 6], [9, 29], [11, 13], [11, 34], [12, 1], [12, 6], [15, 29], [20, 31], [23, 43], [28, 43], [33, 42], [34, 29], [36, 8], [36, 14], [37, 1], [38, 42], [39, 20], [39, 32], [41, 9], [42, 1], [42, 37], [43, 14], [43, 26], [44, 20], [46, 8], [48, 2], [48, 27], [48, 32], [48, 37], [48, 42], [49, 20], [53, 9], [53, 26], [53, 31], [53, 38], [53, 43], [54, 1], [54, 14], [54, 21], [59, 1], [59, 8], [59, 14], [59, 23], [59, 31], [59, 36]]],
];
const cleared: ThingState[] = things.filter(isTree).map(({ id }) => ({ id, felledFor: TREE_REGROW_MS }));
test.each([
  ...AS_IT_IS.map(([kind, count, corners]) => [kind, count, 'as the map is', corners, []] as const),
  ...WITH_NO_TREES.map(([kind, count, corners]) => [kind, count, 'with every tree felled', corners, cleared] as const),
])('of a %s alone the town has room for %i, with the gap round each, %s (town-b4k, town-beo)', (kind, count, _when, corners, states) => {
  const built = corners.map(([x, y]) => ({ kind, x, y }));
  expect(built).toHaveLength(count);
  const felled = new Map(states.map((s) => [s.id, s]));
  const taken = built.map((corner, i) => misfits(kind, corner, { map: mapNow(map, standing(...built.slice(0, i)), felled), soil: new Map() }));
  expect(taken).toEqual(built.map(() => []));
  // And as players mark it out, one building site after another.
  const t = placedTown([person('p:1', 0, 0)], { world: { things: [...states] } });
  for (const site of built) {
    t.p('p:1').position = { x: site.x - 1, y: site.y - 1 };
    t.input('placeSite', { playerId: 'p:1', ...site });
  }
  expect([...t.game.world.placed.values()]).toMatchObject(built);
});

describe('a rock with ore, as the map is generated (town-beo.6)', () => {
  // The generator run on a copy, so that the map itself stays as it is.
  const generated = (...rocks: object[]) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'town-map-'));
    try {
      for (const part of ['data', 'tools', 'package.json']) cpSync(path.resolve(part), path.join(dir, part), { recursive: true });
      const file = path.join(dir, 'data/map/objects.json');
      const objects = JSON.parse(readFileSync(file, 'utf8')).filter((o: { kind: string }) => o.kind !== 'copperrock');
      writeFileSync(file, JSON.stringify([...objects, ...rocks]));
      execFileSync('node', [path.join(dir, 'tools/map/generate.mjs')], { cwd: dir, stdio: 'pipe' });
      return readFileSync(path.join(dir, 'data/town-map.js'), 'utf8').match(/^.*kind: "copper rock".*$/gm);
    } catch (e: any) {
      return String(e.stderr).trim();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const rock = (x: number, y: number) => ({ kind: 'copperrock', x, y });
  test('is one tile of open ground, a thing of the world by the cell it is on; one where nothing can stand, or that nobody can stand beside, is refused', () => {
    expect(generated(rock(34, 31))).toEqual(['  { id: "copper-rock:34,31", kind: "copper rock", cells: [[34,31]] },']);
    // Under the stand, and one shut in by four others.
    expect(generated(rock(36, 25))).toContain('the copperrock cell (36, 25) is no open ground');
    expect(generated(rock(34, 31), rock(33, 31), rock(35, 31), rock(34, 30), rock(34, 32))).toContain('nobody can stand beside the copperrock at (34, 31)');
  });
});
