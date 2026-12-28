// Reading the map of the town in the public building (town-b4k.13): where, how, and by which CLI. What is on it is in
// aiTown/townMap.test.ts.
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { BY_BOARD, BY_MAP, HALL, LAWN, readingSpot, refusal } from './aiTown/readingSpot.forTests';
import { NEW_TOWN_CONTRACT } from './contract';
import { look, read } from './town';

const MAP = {
  kind: 'town map',
  sections: [
    { kind: 'map', text: 'Map 30 by 20. A cell is (x, y): x grows to the east, y to the south. A shape is told row by row, as y: x to x.', lines: [] },
    { kind: 'map', text: 'Buildings:', lines: ['the public building at 2-3: 14-15, door at (14, 3)'] },
    { kind: 'map', text: 'Things:', lines: ['board at (6, 4)'] },
  ],
};

test('next to it `read map` and `read` tell the whole town, and `look` offers it', async () => {
  const t = await readingSpot();
  const now = t.on(NEW_TOWN_CONTRACT);
  await t.set('Tess', BY_MAP);
  for (const book of ['map', 'the town map', undefined]) expect(await now('Tess', read, { book })).toEqual(MAP);
  const seen = await now('Tess', look);
  expect(seen.things.find((x: any) => x.kind === 'town map')).toMatchObject({ text: 'The whole town is on it, by its cells.', actions: ['read map'] });
  expect((await t.effects(NEW_TOWN_CONTRACT, 'Tess')).join()).toContain('town read map');
});

test('away from it there is no map to read, and the board is read as ever', async () => {
  const t = await readingSpot();
  const now = t.on(NEW_TOWN_CONTRACT);
  expect(await refusal(now('Tess', read, { book: 'map' }))).toBe("There's no map of the town within reach, and none in view.");
  expect((await now('Tess', read)).kind).toBe('board');
  await t.set('Tess', { position: { x: 35, y: 6 }, inside: HALL });
  expect(await refusal(now('Tess', read, { book: 'map' }))).toMatch(/^There's no map of the town within reach\. Nearest: a town map /);
  expect((await now('Tess', look)).things.find((x: any) => x.kind === 'town map').actions).toEqual([]);
});

test('beside a bookshelf too, `read` alone reads the map and a book is asked for by its name', async () => {
  const t = await readingSpot({ ...LAWN, things: [...LAWN.things!, { id: 'bookshelf:1', kind: 'bookshelf', cells: [[36, 1]], area: HALL }] });
  const now = t.on(NEW_TOWN_CONTRACT);
  await t.set('Tess', BY_MAP);
  expect((await now('Tess', read)).kind).toBe('town map');
  expect(await refusal(now('Tess', read, { book: 'cooking' }))).toMatch(/book/i);
});

test('the CLI from before it is told of no map, and refused as it always was', async () => {
  const [t, without] = [await readingSpot(), await readingSpot({ ...LAWN, things: LAWN.things!.slice(0, 2) })];
  for (const where of [BY_MAP, BY_BOARD]) {
    const said = [];
    for (const town of [t, without]) {
      const before = town.on(RELEASED_CONTRACT);
      await town.set('Tess', where);
      said.push([await refusal(before('Tess', read, { book: 'map' })), await refusal(before('Tess', read)), (await before('Tess', look)).things, await town.effects(RELEASED_CONTRACT, 'Tess')]);
    }
    expect(said[0]).toEqual(said[1]);
  }
});

test('a tree is told with what keeps it from growing back, to a CLI that builds; one before it as ever', async () => {
  const lawn = { ...LAWN, things: [...LAWN.things!, { id: 'tree:7,5', kind: 'tree', cells: [[7, 5]] }] };
  const told = async (contract: string) => (await (await readingSpot(lawn)).effects(contract, 'Tess')).find((e) => e.startsWith('A tree: '));
  expect(await told(NEW_TOWN_CONTRACT)).toMatch(/in time is a tree again, but not while something is built on its ground or in the gap round it\. A building may stand where trees were cut down\.$/);
  expect(await told(RELEASED_CONTRACT)).toBe('A tree: next to one, town chop cuts it down, which takes a while, and the wood it leaves lies where it stood, for anyone. One character cuts a tree at a time. A stump can be walked across, and in time is a tree again.');
});
