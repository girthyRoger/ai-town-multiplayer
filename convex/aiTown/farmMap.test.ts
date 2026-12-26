// What the generated map must guarantee for farming (town-ryd.7, criteria 1 to 7 and 9): the bakery
// and its room, no barrels outdoors, a windmill and water that can be reached, and thing ids that a
// refresh after a deploy keeps.
import { defaultWorldMap } from '../map';
import { areaAt } from './areas';
import { inMainArea, isWalkable } from './mapRefresh';
import { BARREL, OVEN } from './containers';
import { WINDMILL } from './crafting';
import { withinReach } from './reach';
import { DOOR, placeBy, thingRange } from './things';
import { cellProps } from './tileClasses';
import { placeRange } from './vision';

const map = defaultWorldMap();
const things = map.things!;
const place = (id: string) => map.places!.find((p) => p.id === id)!;
const props = (x: number, y: number) => cellProps(map, x, y);
const around = ([x, y]: number[]) =>
  [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [x + dx, y + dy])).filter(([a, b]) => a !== x || b !== y);
// Cells a player out in the town can walk to and stand on.
const open = ([x, y]: number[]) => x >= 0 && y >= 0 && x < map.townWidth! && y < map.height && inMainArea(map, { x, y });

describe('the bakery (town-ryd.7)', () => {
  const into = things.find((t) => t.id === 'door:bakery:in')!;
  const out = things.find((t) => t.id === 'door:bakery:out')!;
  const room = map.areas!.find((a) => a.id === 'bakery')!;

  test('stands on the corner of the crossroads, is named, and its door is left of centre on the bottom row', () => {
    const bakery = place('bakery');
    expect(bakery.name).toBe('the bakery');
    const xs = bakery.cells.map(([x]) => x);
    const ys = bakery.cells.map(([, y]) => y);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([29, 33, 20, 25]);
    for (const [x, y] of bakery.cells) expect([x, y, props(x, y).walkable]).toEqual([x, y, false]);
    expect(into.cells).toEqual([[30, 25], [31, 25]]);
    expect(placeBy(into, map.places!)).toEqual({ id: 'bakery', name: 'the bakery' });
  });

  test('its door is within reach of a walkable cell on both sides', () => {
    // Outside: the road below the door, where a player also steps out.
    for (const [x, y] of into.cells) expect([x, open([x, y + 1])]).toEqual([x, true]);
    expect(out.to).toEqual([30, 26]);
    // Inside: the doormat, where a player arrives, is next to the way out.
    const doormat = { x: into.to![0], y: into.to![1] };
    expect(isWalkable(map, doormat)).toBe(true);
    expect(withinReach(doormat, out)).toBe(true);
    // The way out is left of the middle of the room, as the door is of the building.
    const [x0, , x1] = room.rect;
    expect(out.cells[0][0]).toBeLessThan((x0 + x1) / 2);
  });

  test('its room has 29 free floor cells besides the doormat (12 are needed), all reached from it', () => {
    const start = into.to!;
    const seen = new Set([start.join()]);
    const reached = [start];
    for (const c of reached)
      for (const [x, y] of around(c)) {
        if ((x !== c[0] && y !== c[1]) || seen.has(`${x},${y}`)) continue;
        if (!isWalkable(map, { x, y }) || areaAt(map.areas, { x, y })?.id !== 'bakery') continue;
        seen.add(`${x},${y}`);
        reached.push([x, y]);
      }
    const doorway = [start, ...out.cells].map(String);
    expect(reached.filter((c) => !doorway.includes(String(c))).length).toBe(29);
    // The oven, the two barrels, the bookshelf and the chest (town-3fb.13) block one cell each, and each can be used from right in front.
    const [x0, y0] = room.rect;
    const furniture = Object.fromEntries(things.filter((t) => t.area === 'bakery' && t.kind !== DOOR).map((t) => [t.id, t.cells.map(([x, y]) => [x - x0, y - y0])]));
    expect(furniture).toEqual({ 'barrel:bakery:1': [[3, 4]], 'barrel:bakery:2': [[4, 4]], 'oven:bakery:1': [[6, 4]], 'bookshelf:bakery:1': [[8, 4]], 'chest:bakery:1': [[9, 4]] });
    for (const [[x, y]] of Object.values(furniture)) {
      expect(isWalkable(map, { x: x0 + x, y: y0 + y })).toBe(false);
      expect(seen.has(String([x0 + x, y0 + y + 1]))).toBe(true);
    }
  });
});

describe('the town around it (town-ryd.7)', () => {
  test('no barrel stands outdoors', () => {
    for (let x = 0; x < map.townWidth!; x++)
      for (let y = 0; y < map.height; y++) expect([x, y, props(x, y).classId]).not.toEqual([x, y, 'prop.barrel']);
  });

  test('each windmill has a walkable cell in front of its door, at the base of its body', () => {
    const mills = map.places!.filter((p) => p.classId === 'structure.windmill');
    const front = mills.map(({ id, cells }) => {
      const bottom = Math.max(...cells.map(([, y]) => y));
      const base = cells.filter(([, y]) => y === bottom).map(([x]) => x).sort((a, b) => a - b);
      const cell = [base[Math.floor(base.length / 2)], bottom + 1];
      expect([id, open(cell)]).toEqual([id, true]);
      return [id, cell];
    });
    expect(Object.fromEntries(front)).toEqual({ 'west-windmill': [42, 30] });
  });

  test('each windmill, barrel and oven is a thing on its blocked cells, with a walkable tile in reach (town-ryd.7 criterion 6; town-ryd.5 criteria 1 and 3)', () => {
    const farm = things.filter((t) => [WINDMILL, BARREL, OVEN].includes(t.kind));
    expect(farm.map((t) => t.id).sort()).toEqual([
      'barrel:bakery:1', 'barrel:bakery:2', 'oven:bakery:1',
      'windmill:west-windmill',
    ]);
    for (const t of farm) {
      for (const [x, y] of t.cells) expect([t.id, isWalkable(map, { x, y })]).toEqual([t.id, false]);
      const beside = t.cells.flatMap(around).filter(([x, y]) => (t.area ? isWalkable(map, { x, y }) : open([x, y])));
      expect([t.id, beside.length > 0]).toEqual([t.id, true]);
      expect(areaAt(map.areas, { x: t.cells[0][0], y: t.cells[0][1] })?.id).toBe(t.area);
    }
    const cells = Object.fromEntries(farm.map((t) => [t.id, t.cells]));
    expect(cells).toMatchObject({ 'barrel:bakery:1': [[98, 4]], 'barrel:bakery:2': [[99, 4]], 'oven:bakery:1': [[101, 4]] });
    // A windmill is its body, which is also a named place; in front of its door is in reach, and so is its side.
    for (const [id, front, side] of [['west-windmill', [42, 30], [40, 26]]] as const) {
      const mill = farm.find((t) => t.id === `windmill:${id}`)!;
      expect(mill.cells.map(String).sort()).toEqual(place(id).cells.map(String).sort());
      for (const [x, y] of [front, side]) expect([id, open([x, y]), withinReach({ x, y }, mill)]).toEqual([id, true, true]);
      expect(placeBy(mill, map.places!)?.id).toBe(id);
      // Seen as a thing from exactly as far as it is seen as a place.
      expect(thingRange(mill)).toBe(placeRange(place(id)));
    }
  });

  test('one stand, one board and one chest, each on blocked cells and open to use: the stand along its whole front, the board from the road, the chest in the bakery (town-3fb.9, town-3fb.13)', () => {
    const of = (kind: string) => things.filter((t) => t.kind === kind);
    const [[stand], [board], [chest]] = [of('stand'), of('board'), of('chest')];
    expect([of('stand'), of('board'), of('chest')].map((x) => x.length)).toEqual([1, 1, 1]);
    for (const t of [stand, board, chest]) for (const [x, y] of t.cells) expect([t.id, isWalkable(map, { x, y })]).toEqual([t.id, false]);
    // In front of the stand, corners included, is road, all of it in reach; behind it is ground, out of reach.
    const front = [35, 36, 37, 38, 39].map((x) => ({ x, y: stand.cells[0][1] + 1 }));
    for (const at of front) expect([at, open([at.x, at.y]), withinReach(at, stand), props(at.x, at.y).classId]).toEqual([at, true, true, 'ground.path']);
    expect(withinReach({ x: 37, y: stand.cells[0][1] - 1 }, stand)).toBe(false);
    for (const [x, y] of board.cells) expect([x, open([x, y + 1]), withinReach({ x, y: y + 1 }, board)]).toEqual([x, true, true]);
    expect(chest.area).toBe('bakery');
    const beside = around(chest.cells[0]).filter(([x, y]) => isWalkable(map, { x, y }));
    expect(beside.length).toBeGreaterThan(1);
    for (const [x, y] of beside) expect(areaAt(map.areas, { x, y })?.id).toBe('bakery');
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

  test('the things there were before keep their ids, and all but the doors into moved houses their cells, so a refresh keeps their state', () => {
    const before: Record<string, number[][]> = {
      'bush:1': [[5, 13], [5, 14], [6, 13], [6, 14], [7, 13], [7, 14]],
      'bush:2': [[1, 29], [1, 30], [2, 29], [2, 30], [3, 29], [3, 30]],
      'bush:3': [[21, 39], [21, 40], [22, 39], [22, 40], [23, 39], [23, 40]],
      'bush:4': [[43, 44], [43, 45], [44, 44], [44, 45], [45, 44], [45, 45]],
      'bush:5': [[59, 28], [59, 29], [60, 28], [60, 29], [61, 28], [61, 29]],
      'bush:6': [[30, 16], [30, 17], [31, 16], [31, 17], [32, 16], [32, 17]],
      'door:east-house:in': [[40, 20]],
      'door:east-house:out': [[80, 9]],
      'bed:east-house:1': [[76, 4], [76, 5]],
      'bed:east-house:2': [[79, 4], [79, 5]],
      'bed:east-house:3': [[82, 4], [82, 5]],
      'door:west-house:in': [[16, 19]],
      'door:west-house:out': [[80, 33]],
      'bed:west-house:1': [[76, 28], [76, 29]],
      'bed:west-house:2': [[79, 28], [79, 29]],
      'bed:west-house:3': [[82, 28], [82, 29]],
    };
    const now = Object.fromEntries(things.map((t) => [t.id, t.cells]));
    expect(now).toMatchObject(before);
    expect(new Set(things.map((t) => t.id)).size).toBe(things.length);
    expect(things.filter((t) => t.kind === DOOR).length).toBe(6);
  });
});
