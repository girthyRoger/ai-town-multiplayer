// The map of the town (town-b4k.13), as it is read and as `look <thing>` asks it for one place.
import { BUILDS } from './builds';
import { parseShape } from './cells';
import { mapNow } from './mapNow';
import { oldTown } from './oldTown.forTests';
import { BRAM, LOTS, ROSA, map, standing } from './placedTown.forTests';
import type { Placed } from './placed';
import { placeAbout, townMapSections } from './townMap';
import type { SerializedWorldMap } from './worldMap';

const read = (town: SerializedWorldMap) => townMapSections(town).flatMap(({ text, lines }) => [text, ...lines]).join('\n');
const withBuilt = (placed: Map<string, Placed>) => mapNow(map, placed, new Map());
const partOf = (town: SerializedWorldMap, text: string) => townMapSections(town).find((s) => s.text === text)?.lines;
const cellsOf = (where: string) => {
  const one = /^\((\d+), (\d+)\)$/.exec(where);
  return one ? [[Number(one[1]), Number(one[2])]] : parseShape(where);
};
const sorted = (cells: ReadonlyArray<readonly number[]>) => cells.map(String).sort();

describe.each([['the map there is', map], ['the old town', oldTown() as unknown as SerializedWorldMap]])('%s', (_, town) => {
  test('begins with its size, and which way x and y go', () => {
    expect(read(town).split('\n')[0]).toBe(`Map ${town.townWidth} by ${town.height}. A cell is (x, y): x grows to the east, y to the south. A shape is told row by row, as y: x to x.`);
  });

  test('has every place once, by all its cells, and stays under 4,000 characters', () => {
    const lines = read(town).split('\n');
    for (const { name, cells } of town.places!) {
      const told = lines.filter((l) => l.startsWith(`${name} at `));
      expect(told).toHaveLength(1);
      expect(sorted(cellsOf(told[0].slice(`${name} at `.length).split(', door at ')[0])!)).toEqual(sorted(cells));
    }
    expect(read(town).length).toBeLessThan(4000);
  });

  test('has what stands out in the town by its kind, and no tree, room, field or person', () => {
    const things = partOf(town, 'Things:')!.map((line) => line.split(' at '));
    const outside = town.things!.filter((t) => t.area === undefined);
    for (const [name, where] of things) {
      const cells = outside.filter((t) => t.kind === (name === 'campfire' ? 'fire pit' : name)).flatMap((t) => t.cells);
      expect(sorted(cellsOf(where)!)).toEqual(sorted(cells));
    }
    const names = things.map(([name]) => name);
    expect(names).toContain('berry bush');
    for (const not of ['tree', 'door', 'tilled soil', 'bed']) expect(names).not.toContain(not);
    expect(Math.max(...things.flatMap(([, where]) => cellsOf(where)!.map(([x]) => x)))).toBeLessThan(town.townWidth!);
  });
});

test('the old town, part by part', () => {
  const town = oldTown() as unknown as SerializedWorldMap;
  expect(townMapSections(town).map((s) => s.text).slice(1)).toEqual(['Buildings:', 'Things:', 'Roads and bridges:', 'Open ground:', 'Water:', 'Woods and rock:']);
  expect(partOf(town, 'Buildings:')).toContain('the bakery at 20: 30-32; 21-25: 29-33, door at 25: 30-31');
  expect(partOf(town, 'Water:')).toContain('the waterfall at 10-13: 23-26');
});

describe('what players have built', () => {
  test('is on it, each building a line with its door, a site as one; workbenches and campfires as things', () => {
    const [a, b, c, d] = LOTS;
    const town = withBuilt(standing({ kind: 'smithy', ...a }, { kind: 'house', ...b, owner: ROSA, site: { brought: [], done: 0 } }, { kind: 'workbench', ...c }, { kind: 'fire pit', ...d, owner: undefined }));
    const { door = [], size: [, h] } = BUILDS.smithy;
    const lines = partOf(town, 'Built by players:')!;
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^Bram's smithy at /);
    expect(lines[0].endsWith(`, door at ${a.y + h - 1}: ${a.x + door[0]}-${a.x + door[1]}`)).toBe(BUILDS.smithy.room !== undefined);
    expect(lines[1]).toMatch(/^Rosa's building site \(a house\) at /);
    const things = partOf(town, 'Things:')!;
    expect(things).toContain(`workbench at (${c.x}, ${c.y})`);
    const fire = things.find((l) => l.startsWith('campfire at '))!;
    expect(cellsOf(fire.slice('campfire at '.length))).toContainEqual([d.x, d.y]);
  });

  // The town has not the room for so many, so they stand on one another here: only how much is told is looked at.
  test('forty buildings: every one is there by its name, on a line of some forty characters, after the town’s own', () => {
    const kinds = ['smithy', 'sawmill', 'mill', 'bakery', 'house'];
    const placed = standing(...Array.from({ length: 40 }, (_, i) => ({ kind: kinds[i % 5], x: 1 + (i % 10) * 5, y: 1 + Math.floor(i / 10) * 9, owner: i % 2 ? BRAM : ROSA })));
    const town = withBuilt(placed);
    const lines = partOf(town, 'Built by players:')!;
    const names = town.places!.filter((p) => placed.has(p.id)).map((p) => p.name);
    expect([names.length, new Set(names).size]).toEqual([40, 40]);
    expect(lines.map((l) => l.split(' at ')[0]).sort()).toEqual(names.sort());
    for (const line of lines) expect(line.length).toBeLessThan(80);
    const [before, now] = [read(map).length, read(town).length];
    expect((now - before) / 40).toBeLessThan(65);
    expect(now).toBeLessThan(6500);
    // One owner's stand together.
    expect(lines.findIndex((l) => l.startsWith('Rosa'))).toBe(lines.filter((l) => l.startsWith('Bram')).length);
  });
});

describe('one place', () => {
  const town = oldTown() as unknown as SerializedWorldMap;
  test('is told by its cells, what it is like, and its door, from wherever one asks', () => {
    const { description } = town.places!.find((p) => p.name === 'the bakery')!;
    const bakery = { name: 'the bakery', where: '20: 30-32; 21-25: 29-33', text: `${description} Its door is at 25: 30-31.` };
    for (const name of ['the bakery', 'Bakery', ' bakery ']) expect(placeAbout(name, town)).toEqual([bakery]);
    const waterfall = town.places!.find((p) => p.name === 'the waterfall')!;
    expect(placeAbout('the waterfall', town)).toEqual([{ name: 'the waterfall', where: '10-13: 23-26', text: waterfall.description }]);
  });

  test('a door in front of a building is its door too, by where it leads', () => {
    const things = town.things!.map((t) => (t.leads === 'bakery' ? { ...t, cells: [[30, 26]] } : t));
    expect(placeAbout('the bakery', { ...town, things })[0].text).toContain('Its door is at (30, 26).');
  });

  test('a name of several gives them all, for the asker to say which; one of none gives none', () => {
    expect(placeAbout('house', town).map((p) => p.name).sort()).toEqual(['the east house', 'the west house']);
    expect(placeAbout('castle', town)).toEqual([]);
    const smithy = withBuilt(standing({ kind: 'smithy', ...LOTS[0] }));
    expect(placeAbout("bram's smithy", smithy)).toMatchObject([{ name: "Bram's smithy", text: expect.stringMatching(/^The smithy that Bram built\./) }]);
  });
});
