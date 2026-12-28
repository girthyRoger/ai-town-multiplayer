// What `look` tells a CLI that knows the ground (epic town-zy8, contract 0.4.18), at the busy spot (busySpot.forTests.ts). What
// an older one is told there is in olderCli.test.ts.
import { jest } from '@jest/globals';
import { chop, door, eat, fish, grab, harvest, look, mill, move, moveTo, read, sellOrRefuse, trade, water } from './town';
import { GROUND_CONTRACT } from './contract';
import { BUSY_NOW, FIELDS, PEOPLE, PLACES_NOW, RELEASED_CONTRACT, STACKS, busySpot, idOf } from './aiTown/busySpot.forTests';
import { Cells, boxCells, keyed, parseShape } from './aiTown/cells';
import { BUILDS } from './aiTown/builds';
import { Soil } from './aiTown/fields';
import { misfits, openPatches } from './aiTown/ground';
import { Drawn, cellsOf, drawnFrom, mark } from './aiTown/lookCheck.forTests';
import { oldTown } from './aiTown/oldTown.forTests';
import { readingSpot } from './aiTown/readingSpot.forTests';
import { standing } from './aiTown/placedTown.forTests';
import { plotIn } from './aiTown/soil.forTests';
import { TILE_CLASS } from '../data/tileClasses';
import { VISION } from './constants';
import { walkTarget } from './aiTown/vision';
import { defaultWorldMap } from './map';
import type { SerializedWorldMap } from './aiTown/worldMap';
import type { Point } from './util/types';
import lookThen from './util/fixtures/busy-spot-look.json';
import lookNow from './util/fixtures/busy-spot-ground.json';

jest.setTimeout(30_000);
beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(BUSY_NOW));
afterEach(() => void jest.restoreAllMocks());

// Looking changes nothing, so all look at one spot. Its places are described as the town's are now, so that the view is as long as it would be there.
const spot = busySpot({ describedAs: PLACES_NOW });
const lookFrom = async (from: Point = PEOPLE.Tess.position, args: object = {}) => {
  const { on, standAt } = await spot;
  await standAt('Tess', from);
  return on(GROUND_CONTRACT)('Tess', look, args);
};
const key = ([x, y]: readonly number[]) => `${x},${y}`;
/** The cells of a shape as it is told in a sentence, with how it is read. */
const cellsTold = (where: string) => cellsOf(where.replace(' (rows y: columns x)', ''));
const keys = (cells: Cells) => cells.map(key).sort();

test('look at the busy spot: the reply that the CLI is laid out for (its test/fixtures/busy-spot-ground.json)', async () => {
  expect(JSON.stringify(await lookFrom(), null, 2)).toBe(JSON.stringify(lookNow, null, 2));
});

test('it tells of everyone and everything that an older CLI is told of, in the same order, on the same cells, and nothing of how far off it is (town-zy8.2, .9)', async () => {
  const now = await lookFrom();
  expect(now.players.map((p: any) => [p.name, p.where])).toEqual(lookThen.players.map((p) => [p.name, `(${p.position.x}, ${p.position.y})`]));
  expect(now.things.map((t: any) => [t.id, keys(cellsOf(t.where))])).toEqual(lookThen.things.map((t) => [t.id, keys(t.cells)]));
  expect(now.places.map((p: any) => p.id)).toEqual(lookThen.places.map((p) => p.id));
  now.places.forEach((p: any, i: number) => expect(keys(cellsOf(p.where))).toContain(key([lookThen.places[i].nearest.x, lookThen.places[i].nearest.y])));
  for (const told of [...now.players, ...now.things, ...now.places]) for (const old of ['distance', 'direction', 'nearest', 'near']) expect(told).not.toHaveProperty(old);
});

/** The ground about someone as it is, from the map alone, by none of the rules that `look` goes by. */
function groundOf(map: SerializedWorldMap, from: Point): Drawn {
  const drawn: Drawn = new Map();
  const near = ([x, y]: readonly number[]) => Math.hypot(x - from.x, y - from.y) <= VISION.playerRange;
  const inTown = boxCells({ x0: 0, y0: 0, x1: map.townWidth! - 1, y1: map.height - 1 });
  for (const { kind, cells, area } of map.things!) {
    if (area) continue;
    if (kind === 'tree') mark(drawn, cells.filter(near), 'a tree');
    else if (cells.some(near)) mark(drawn, cells, kind === 'fire pit' ? 'campfire' : kind);
  }
  mark(drawn, inTown.filter((cell) => near(cell) && TILE_CLASS[map.bgTiles.map((layer) => layer[cell[0]][cell[1]]).filter((tile) => tile >= 0).at(-1)!] === 'water.open'), 'open water');
  for (const { name, classId, cells } of map.places!) mark(drawn, classId.startsWith('structure.') && cells.some(near) ? cells : cells.filter(near), name);
  return drawn;
}
/** The busy spot as it is, with who and what the fixture puts there. */
function truth(from: Point): Drawn {
  const drawn = groundOf(oldTown(), from);
  for (const [name, { position }] of Object.entries(PEOPLE)) if (name !== 'Tess') mark(drawn, [[position.x, position.y]], name);
  for (const { kind, x, y } of STACKS) mark(drawn, [[x, y]], kind);
  const words: Record<string, string> = { ripe: 'ripe wheat', 'tall and green': 'tall and green wheat', sown: 'potatoes waiting for water', bare: 'bare soil' };
  for (const [state, , shape] of FIELDS.Tess) {
    mark(drawn, parseShape(shape)!, words[state]);
    mark(drawn, parseShape(shape)!, 'your field');
  }
  for (const [, , shape] of FIELDS.Theo) mark(drawn, parseShape(shape)!, "Theo's field");
  return drawn;
}
/** What is wrong with a drawing, cell by cell. What is told of a place that is in view and out of range is one cell of it, `far`. */
function wrong(drawn: Drawn, is: Drawn, far: string[]) {
  return [...new Set([...drawn.keys(), ...is.keys()])].flatMap((cell) => {
    const [told, there] = [drawn, is].map((d) => [...(d.get(cell) ?? [])].filter((what) => !far.includes(what)).sort().join(', '));
    return told === there ? [] : [`${cell}: ${told || 'nothing'}, and it is ${there || 'nothing'}`];
  });
}
const wrongIn = (reply: any, from: Point, is = truth(from)) => wrong(drawnFrom(reply), is, reply.places.filter((p: any) => p.far).map((p: any) => p.name));

test('the ground drawn from the view alone is the ground as it is, every cell of it (town-zy8.7)', async () => {
  const reply = await lookFrom();
  const is = truth(PEOPLE.Tess.position);
  expect(is.size).toBeGreaterThan(250);
  expect(wrongIn(reply, PEOPLE.Tess.position)).toEqual([]);
  // The check sees one cell that is told wrong, and one left out.
  const spoilt = (where: string) => ({ ...reply, things: reply.things.map((t: any) => (t.mine ? { ...t, where } : t)) });
  expect(wrongIn(spoilt('20: 38, 41-42; 21: 38-42; 22: 38-41; 23: 41'), PEOPLE.Tess.position)).toHaveLength(1);
  expect(wrongIn({ ...reply, trees: reply.trees.replace('10-11: 37-40', '10-11: 37-39') }, PEOPLE.Tess.position)).toHaveLength(2);
});

test("one's own field is broken down by what grows where, each cell once; another's is one line (town-zy8.2)", async () => {
  const { things, mine } = await lookFrom();
  const own = things.find((t: any) => t.mine);
  expect(own).toMatchObject({ name: 'your field', where: '20: 38, 41-42; 21: 38-42; 22: 38-41; 23: 40', inReach: true, text: '13 cells.' });
  expect(own.parts.flatMap((p: any) => keys(cellsOf(p.where))).sort()).toEqual(keys(cellsOf(own.where)));
  expect(mine).toEqual([{ what: 'your field', where: own.where }]);
  const theirs = things.find((t: any) => t.name === "Theo's field");
  expect(theirs).toMatchObject({ where: '14: 36-37; 15-22: 36', text: '10 cells: 7 growing; 3 waiting for water.' });
  expect(theirs).not.toHaveProperty('parts');
});

test("one's own property is listed from across the map and from a room, with its cells and not how it stands (town-zy8.1)", async () => {
  const { mine, things } = await lookFrom({ x: 5, y: 40 });
  expect(mine).toEqual([{ what: 'your field', where: '20: 38, 41-42; 21: 38-42; 22: 38-41; 23: 40' }]);
  expect(things.filter((t: any) => t.mine)).toEqual([]);
});

test('in reach is what can be used from here, by the rule for the thing; a place, on it or beside it (town-zy8.9)', async () => {
  const inReach = (list: any[]) => list.filter((t) => t.inReach).map((t) => t.name ?? t.kind);
  const { things, places, players } = await lookFrom();
  expect(inReach(things)).toEqual(['your field', 'door']);
  expect(inReach(places)).toEqual(['the meadow', 'the east house']);
  expect(inReach(players)).toEqual([]);
  // Beside the stand, and in front of it.
  const isStand = (t: any) => t.kind === 'stand';
  expect((await lookFrom({ x: 37, y: 24 })).things.find(isStand)).not.toHaveProperty('inReach');
  expect((await lookFrom({ x: 37, y: 26 })).things.find(isStand)).toHaveProperty('inReach', true);
  // At trading distance.
  expect(inReach((await lookFrom({ x: 42, y: 22 })).players)).toEqual(['Rosa']);
});

test('a place is told by its cells as far as a person is seen, a building whole, and one further off by its nearest cell (town-zy8.2)', async () => {
  const { places } = await lookFrom();
  const of = (id: string) => places.find((p: any) => p.id === id);
  expect(of('east-house')).toMatchObject({ where: '14: 38-40; 15-19: 37-41; 20: 39-40' });
  expect(of('lake')).toMatchObject({ where: '(37, 34)', far: true });
  expect(of('north-road').route.ways[0].to).toEqual({ id: 'crossroads', name: 'the crossroads', where: '26-27: 34-35' });
  for (const p of places) expect(p.description).toEqual(expect.any(String));
});

describe('open ground where a building would fit (town-zy8.3)', () => {
  const [w, h] = BUILDS.smithy.size;
  const plots = Object.entries(FIELDS).flatMap(([name, parts]) => parts.flatMap(([state, crop, shape]) => parseShape(shape)!.map(([x, y]) => plotIn(x, y, state, crop, name))));

  test('up to four pieces, the largest first, and a building fits anywhere in each', async () => {
    const { open } = await lookFrom();
    const pieces = open.map(cellsOf) as Cells[];
    expect(pieces.length).toBeGreaterThan(0);
    expect(pieces.length).toBeLessThanOrEqual(4);
    expect(pieces.map((p) => p.length)).toEqual(pieces.map((p) => p.length).sort((a, b) => b - a));
    for (const cells of pieces) {
      const [xs, ys] = [cells.map(([x]) => x), cells.map(([, y]) => y)];
      for (let x = Math.min(...xs); x + w - 1 <= Math.max(...xs); x++) {
        for (let y = Math.min(...ys); y + h - 1 <= Math.max(...ys); y++) expect(misfits('smithy', { x, y }, { map: oldTown(), soil: Soil.of(plots) })).toEqual([]);
      }
    }
  });

  test('a meadow with room for one is told, and a strip four cells wide is not', () => {
    const { tileDim, tileSetUrl, tileSetDimX, tileSetDimY } = oldTown();
    const [grass, path] = ['ground.grass', 'ground.path'].map((is) => Number(Object.entries(TILE_CLASS).find(([, c]) => c === is)![0]));
    const meadow = (wide: number, high: number) => {
      const map = {
        width: 24, height: 24, tileDim, tileSetUrl, tileSetDimX, tileSetDimY, animatedSprites: [], things: [], places: [],
        bgTiles: [Array.from({ length: 24 }, (_, x) => Array.from({ length: 24 }, (__, y) => (x >= 8 && x < 8 + wide && y >= 8 && y < 8 + high ? grass : path)))],
        objectTiles: [Array.from({ length: 24 }, () => Array(24).fill(-1))],
      };
      return openPatches({ x0: 0, y0: 0, x1: 23, y1: 23 }, { map, soil: new Map() });
    };
    expect(meadow(w, h)).toEqual([{ x0: 8, y0: 8, x1: 12, y1: 13 }]);
    expect(meadow(w - 1, 14)).toEqual([]);
  });
});

test('in a room: which it is and where its door leads, one\'s own property, and nothing of the ground outside (town-zy8.2, .3)', async () => {
  const { on, enter } = await busySpot();
  await enter('Tess', 'east-house');
  const inside = await on(GROUND_CONTRACT)('Tess', look);
  const door = oldTown().things!.find((t) => t.kind === 'door' && t.area === 'east-house')!;
  expect(inside.room).toBe(`You are inside the east house; its door leads out to (${door.to!.join(', ')}).`);
  expect(inside.mine).toHaveLength(1);
  for (const outside of ['open', 'water', 'trees']) expect(inside).not.toHaveProperty(outside);
  expect(inside.places).toEqual([]);
});

describe('all about one thing (town-zy8.10)', () => {
  const about = async (name: string, from?: Point) => (await lookFrom(from, { about: name })).about;

  test.each([
    ['the windmill', { name: 'the windmill', where: '25-29: 41-43 (rows y: columns x)', text: 'A windmill. 2 coins a day, not paid for today.' }],
    ['campfire', { name: 'the campfire', where: '(34, 31)', text: expect.stringMatching(/^A campfire burns wood, .+ in the campfire\. It is lit, and burns for up to a quarter of a day\.$/) }],
    ['wheat', { name: 'the wheat', where: '(39, 23)', text: expect.stringMatching(/ 6 wheat on the ground\.$/) }],
    ["Theo's field", { name: "Theo's field", where: '14: 36-37; 15-22: 36 (rows y: columns x)', text: expect.stringMatching(/ 10 cells: 7 growing; 3 waiting for water\.$/) }],
    ['door', { name: 'the door', where: '(40, 20)', text: expect.stringMatching(/ It leads into the east house\.$/) }],
    ['water', { name: 'open water', where: '15-16: 29; 17-19: 28-29 (rows y: columns x)', text: expect.any(String) }],
    ['Moss', { name: 'Moss', where: '(34, 26)', text: 'Moss is always on the way somewhere.' }],
  ])('%s', async (asked, told) => {
    expect(await about(asked)).toEqual(told);
  });

  test('a place is told with all its cells, and the look is all there beside it', async () => {
    const reply = await lookFrom(undefined, { about: 'the north road' });
    const { cells } = oldTown().places!.find((p) => p.id === 'north-road')!;
    expect(reply.about.where.match(/\(rows y: columns x\)/g)).toHaveLength(1);
    expect(keys(cellsTold(reply.about.where))).toEqual(keys(cells));
    expect(reply.about).toMatchObject({ name: 'the north road', text: PLACES_NOW['north-road'] });
    const { about: _, ...rest } = reply;
    expect(rest).toEqual(lookNow);
  });

  test("one's own field from anywhere, by any name for it: before another's in view, and from afar without how it stands", async () => {
    for (const name of ['your field', 'my field', 'field', 'tilled soil']) expect(await about(name, { x: 35, y: 16 })).toMatchObject({ name: 'your field' });
    const afar = await about('my field', { x: 5, y: 40 });
    expect(afar).toMatchObject({ name: 'your field', where: '20: 38, 41-42; 21: 38-42; 22: 38-41; 23: 40 (rows y: columns x)' });
    // Said first, before anything that may be otherwise by now (the end-to-end run, F-4).
    expect(afar.text).toMatch(/^This is from memory, as it is out of your view\. /);
    expect(afar.text).not.toMatch(/ripe wheat|cells:/);
  });

  test('any place in the town from anywhere, as the map of the town tells it: after what is in view', async () => {
    const { id, cells } = oldTown().places!.find((p) => p.name === 'the windmill')!;
    const afar = await about('windmill', { x: 5, y: 5 });
    expect(afar).toMatchObject({ name: 'the windmill', text: `This is from memory, as it is out of your view. ${PLACES_NOW[id]}` });
    expect(keys(cellsTold(afar.where))).toEqual(keys(cells));
    // One house is in view, and there are others in the town.
    expect(await about('house')).toMatchObject({ name: 'the east house' });
    await expect(about('house', { x: 5, y: 40 })).rejects.toMatchObject({ data: expect.stringMatching(/^"house" could be .*the east house/) });
  });

  test('a name of nothing in view, or of several things, is refused', async () => {
    await expect(about('castle')).rejects.toMatchObject({ data: 'There\'s no "castle" in view or of yours, and no place of that name in the town.' });
    await expect(about('the north')).rejects.toMatchObject({ data: '"the north" could be the north-east woods, the north road.' });
  });

  test('an older CLI is told that it needs a newer one', async () => {
    const { on } = await busySpot();
    await expect(on('0.4.17')('Tess', look, { about: 'door' })).rejects.toMatchObject({ data: 'Looking at one thing needs a newer town CLI. Update the town CLI.' });
  });
});

test('what one built: listed as one\'s own by its name, seen as a place and a thing, and told of in full from anywhere (town-zy8.1, .10)', async () => {
  const { db, on, standAt } = await busySpot();
  const [world] = await db.query('worlds').collect();
  const owner = { character: world.players.find((p: any) => p.id === idOf('Tess')).human, name: 'Tess' };
  // On the open ground that `look` tells of, and on the far side of the town.
  const near = cellsOf((await on(GROUND_CONTRACT)('Tess', look)).open[0]);
  const corner = { x: Math.min(...near.map(([x]) => x)), y: Math.min(...near.map(([, y]) => y)) };
  for (const row of standing({ kind: 'smithy', ...corner, owner }).values()) await db.insert('placed', { worldId: world._id, ...row, asOf: world.clock.time });
  const all = cellsOf(`${corner.y}-${corner.y + BUILDS.smithy.size[1] - 1}: ${corner.x}-${corner.x + BUILDS.smithy.size[0] - 1}`);
  const { mine, places } = await on(GROUND_CONTRACT)('Tess', look);
  const own = mine.find((m: any) => m.what === 'your smithy');
  expect(keys(cellsOf(own.where))).toEqual(keys(all));
  expect(places.find((p: any) => p.name === "Tess's smithy").where).toBe(own.where);
  expect((await on(GROUND_CONTRACT)('Theo', look)).mine.map((m: any) => m.what)).toEqual(['your field']);
  for (const from of [undefined, { x: 5, y: 40 }]) {
    if (from) await standAt('Tess', from);
    for (const about of ['my smithy', "Tess's smithy", 'smithy']) expect((await on(GROUND_CONTRACT)('Tess', look, { about })).about).toMatchObject({ name: 'your smithy', where: keyed(own.where) });
  }
});

describe('on the map of the new town (town-b4k.9)', () => {
  const map = defaultWorldMap() as SerializedWorldMap;
  const HOUSE = 'public-house';
  const town = readingSpot(map);
  /** Tess looks from there, with the others out of her sight. */
  const lookAt = async (position: Point, { inside, ...args }: { inside?: string; about?: string } = {}) => {
    const { on, set } = await town;
    for (const name of ['Theo', 'Rosa']) await set(name, { position: { x: 62, y: 46 } });
    await set('Tess', { position, inside });
    return on(GROUND_CONTRACT)('Tess', look, args);
  };
  const BY_THE_DOOR = { x: 31, y: 24 };

  test('by the public building: its cells, its door, the board and the roads, and every cell of the ground as it is', async () => {
    const reply = await lookAt(BY_THE_DOOR);
    const place = (id: string) => reply.places.find((p: any) => p.id === id);
    expect(place(HOUSE)).toMatchObject({ name: 'the public house', where: '18-23: 29-33', inReach: true });
    expect(reply.things.filter((t: any) => ['door', 'board'].includes(t.kind)).map((t: any) => [t.kind, t.where, t.inReach])).toEqual([['door', '(31, 23)', true], ['board', '25: 28-29', undefined]]);
    // Of the road, what is as near as a person is seen.
    expect(place('east-road').where).toBe('18-19: 36-41');
    expect(place('crossroads').where).toBe('26-27: 34-35');
    expect(wrongIn(reply, BY_THE_DOOR, groundOf(map, BY_THE_DOOR))).toEqual([]);
  });

  test.each([['the copper', 'copper rock', { x: 12, y: 41 }, ['(10, 39)', '(12, 39)', '(11, 41)', '(9, 42)', '(13, 42)']], ['the iron', 'iron rock', { x: 3, y: 37 }, ['(1, 37)', '(2, 37)', '(1, 38)', '(2, 38)']]])(
    'by %s: each rock by its cell, and every cell of the ground as it is',
    async (_, kind, from, cells) => {
      const reply = await lookAt(from);
      expect(reply.things.filter((t: any) => t.kind === kind).map((t: any) => t.where).sort()).toEqual([...cells].sort());
      expect(wrongIn(reply, from, groundOf(map, from))).toEqual([]);
    },
  );

  test('in the public building: the stove, the counter and all else in it by their cells', async () => {
    const reply = await lookAt({ x: 79, y: 5 }, { inside: HOUSE });
    expect(reply.room).toBe('You are inside the public house; its door leads out to (31, 24).');
    expect(Object.fromEntries(reply.things.map((t: any) => [t.name ?? t.kind, t.where]))).toEqual({
      chest: '(76, 4)', 'town map': '(77, 3)', stove: '4: 79-80', bookshelf: '(82, 4)', 'draughts table': '8: 76-78', counter: '(82, 7)', door: '(79, 9)',
    });
    const { about } = await lookAt({ x: 79, y: 5 }, { inside: HOUSE, about: 'stove' });
    expect(about).toMatchObject({ name: 'the stove', where: '4: 79-80 (rows y: columns x)', text: expect.stringMatching(/^A stove burns wood, .+ It is out\.$/) });
  });

  test.each(['public-house', 'east-road', 'hollow', 'cave', 'south-cliffs'])('all about %s from afar, by all its cells', async (id) => {
    const { name, cells, description } = map.places!.find((p) => p.id === id)!;
    const { about } = await lookAt({ x: 60, y: 44 }, { about: name });
    expect(about.name).toBe(name);
    expect(keys(cellsTold(about.where))).toEqual(keys(cells));
    expect(about.text).toBe(`This is from memory, as it is out of your view. ${description}${id === HOUSE ? ' Its door is at (31, 23).' : ''}`);
  });

  test('to go to a building is to go to its door, where `door` works; also when someone stands before it, and for an older CLI as ever (the end-to-end run, C-7)', async () => {
    const { on, set } = await town;
    // Some of the cells on all its sides from which it can be walked to.
    const round = boxCells({ x0: 24, y0: 14, x1: 38, y1: 28 }).map(([x, y]) => ({ x, y })).filter((to) => walkTarget(map as any, BY_THE_DOOR, to)?.reachable);
    const froms = round.filter((_, i) => i % 13 === 0);
    expect(froms.length).toBeGreaterThan(5);
    for (const from of froms) {
      for (const theo of [{ x: 62, y: 46 }, { x: 31, y: 24 }]) {
        await set('Theo', { position: theo });
        await set('Tess', { position: from, inside: undefined });
        const { destination, stranded } = await on(GROUND_CONTRACT)('Tess', moveTo, { target: 'the public house' });
        expect([from, theo, stranded, destination.x === theo.x && destination.y === theo.y]).toEqual([from, theo, false, false]);
        await set('Tess', { position: destination });
        expect([from, theo, await on(GROUND_CONTRACT)('Tess', door)]).toEqual([from, theo, { way: 'in', place: 'the public house' }]);
      }
    }
    await set('Theo', { position: { x: 62, y: 46 } });
    // An older CLI's player goes to the nearest of its walls, as ever.
    const beside = round.find(({ x, y }) => x === 28 && y >= 18 && y <= 22)!;
    await set('Tess', { position: beside });
    expect(await on(RELEASED_CONTRACT)('Tess', moveTo, { target: 'the public house' })).toMatchObject({ destination: beside, already: true });
  });

  test('a cell typed with its row first: the one they may have meant is named (the end-to-end run, F-1)', async () => {
    const { on, set } = await town;
    await set('Tess', { position: BY_THE_DOOR, inside: undefined });
    const go = (x: number, y: number, contract = GROUND_CONTRACT) => on(contract)('Tess', move, { x, y });
    const reached = await go(31, 25);
    expect(reached).toMatchObject({ reachable: true });
    expect(reached).not.toHaveProperty('hint');
    // The middle of the public house.
    const blocked = await go(31, 20);
    expect(blocked).toMatchObject({ reachable: false, hint: expect.stringMatching(/^Did you mean \(20, 31\)\? Cells are written \(x, y\); a shape's rows are y\.$/) });
    await expect(go(20, map.height + 2)).rejects.toMatchObject({ data: expect.stringMatching(/is outside the map .*\. Did you mean \(\d+, 20\)\?/) });
    // A thing that nobody can stand on, and that is in no named place, typed with its row first.
    const isReached = (x: number, y: number) => !!walkTarget(map as any, BY_THE_DOOR, { x, y })?.reachable;
    const named = new Set(map.places!.flatMap((p) => p.cells.map(String)));
    const thing = map.things!.flatMap((t) => (t.area ? [] : t.cells)).find(([x, y]) => x !== y && x < map.height && !named.has(String([x, y])) && !isReached(x, y) && !isReached(y, x))!;
    expect(await go(thing[1], thing[0])).toMatchObject({ reachable: false, hint: expect.stringContaining(`Did you mean (${thing[0]}, ${thing[1]})?`) });
    const old = await go(31, 20, RELEASED_CONTRACT);
    expect(old).toMatchObject({ reachable: false });
    expect(old).not.toHaveProperty('hint');
    // Neither is a cell that could be meant.
    await expect(go(-3, 400)).rejects.toMatchObject({ data: expect.stringMatching(/is outside the map \(\d+x\d+\)$/) });
  });

  test('a released CLI is told of no rock and no counter, and that the stove is a fire pit', async () => {
    const { on } = await town;
    const kinds = async (...from: Parameters<typeof lookAt>) => {
      await lookAt(...from);
      return (await on(RELEASED_CONTRACT)('Tess', look)).things.map((t: any) => t.kind).sort();
    };
    expect(await kinds({ x: 79, y: 5 }, { inside: HOUSE })).toEqual(['bookshelf', 'chest', 'door', 'draughts table', 'fire pit']);
    expect((await kinds({ x: 12, y: 41 })).filter((kind: string) => /rock/.test(kind))).toEqual([]);
  });
});

const aWheat = [{ what: 'wheat', count: 1 }];
type Refusal = { who: string; from?: Point; fn: any; args?: object; told: string };
test.each<[string, Refusal]>([
  ['a stack, with how many', { who: 'Tess', fn: eat, told: "There's nothing to eat within reach. Nearest: a stack of 3 bread at (44, 22)." }],
  ['a berry bush', { who: 'Tess', fn: eat, args: { food: 'berries' }, told: "There's no berry bush within reach. Nearest: a berry bush at 16-17: 30-32 (rows y: columns x)." }],
  ['a tree', { who: 'Tess', fn: chop, told: "There's no tree within reach. Nearest: a tree at 12-13: 38-39 (rows y: columns x)." }],
  ['the windmill, by its own name', { who: 'Tess', fn: mill, told: "There's nothing that grinds wheat within reach. Nearest: the windmill at 25-29: 41-43 (rows y: columns x)." }],
  ['the stand', { who: 'Tess', fn: sellOrRefuse, told: "There's nothing that buys within reach. Nearest: a stand at 25: 36-38 (rows y: columns x)." }],
  ['water', { who: 'Rosa', fn: grab, args: { kind: 'water' }, told: "There's no water within reach. Nearest: water at (37, 34)." }],
  ['the board', { who: 'Moss', fn: read, told: expect.stringMatching(/^There's nothing to read within reach\. Nearest: a board at \S/) as any }],
  ["another's field", { who: 'Moss', fn: water, told: "There's no field within reach. Nearest: a field at 14: 36-37; 15-22: 36 (rows y: columns x)." }],
  ['a ripe crop of their own', { who: 'Tess', from: { x: 34, y: 23 }, fn: harvest, told: "There's no ripe crop within reach. Nearest: a ripe crop at 20: 38, 41-42 (rows y: columns x)." }],
  ["their own field, further off than another's", { who: 'Tess', from: { x: 34, y: 23 }, fn: water, told: "There's no field within reach. Your field is at 20: 38, 41-42; 21: 38-42; 22: 38-41; 23: 40 (rows y: columns x)." }],
  ['a fishing spot', { who: 'Moss', fn: fish, told: expect.stringMatching(/^You're not at a fishing spot\. Nearest: a fishing spot at \S/) as any }],
  ['someone too far away to trade with, and how far', { who: 'Tess', fn: trade, args: { what: 'offer', name: 'Theo', give: aWheat, want: [] }, told: 'Theo is at (35, 20), 4 cells away: too far to trade.' }],
])('a refusal that points to %s, by its cells (town-zy8.4)', async (_, { who, from, fn, args, told }) => {
  const { on, standAt } = await busySpot();
  if (from) await standAt(who, from);
  await expect(on(GROUND_CONTRACT)(who, fn, args)).rejects.toMatchObject({ data: told });
});
