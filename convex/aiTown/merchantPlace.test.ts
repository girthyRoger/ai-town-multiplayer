// That the town's map is as merchantPlace.ts says (town-3fb.18): for whoever changes the map, its art or the place itself.
import { canBeBuiltOn } from './gap';
import { groundProblem, thingsByCell } from './farming';
import { misfits } from './ground';
import { inMainArea } from './mapRefresh';
import { mapNow } from './mapNow';
import { MERCHANT, MERCHANT_HORSE, STOP, WAY_IN, WAY_OUT, alongWay, hasPlace, isKeptFree, standOn } from './merchantPlace';
import { map } from './placedTown.forTests';
import { PUBLIC_HOUSE } from './publicHouse';
import { ROAD_CLASSES, cellProps } from './tileClasses';

const thingAt = thingsByCell(map);

test('a road goes out at each edge they come and go by', () => {
  expect(hasPlace(map)).toBe(true);
  for (const { x, y } of [WAY_IN.at, WAY_OUT.at]) expect(cellProps(map, x, y)).toMatchObject({ walkable: true, classId: expect.stringMatching(new RegExp(ROAD_CLASSES.join('|'))) });
});

test('they stand on free grass near the door of the public house, off the road and beside the doorstep', () => {
  const door = map.places!.find((p) => PUBLIC_HOUSE.endsWith(p.name))?.cells ?? [];
  expect(door.length).toBeGreaterThan(0);
  for (const [x, y] of standOn(STOP)) {
    expect(canBeBuiltOn(map, x, y, thingAt.get(`${x},${y}`))).toBe(true);
    expect(Math.min(...door.map(([dx, dy]) => Math.max(Math.abs(dx - x), Math.abs(dy - y))))).toBeLessThanOrEqual(3);
  }
});

test('while they stand they are things on closed ground, and the town is as open as before', () => {
  const now = mapNow(map, new Map(), new Map(), STOP);
  expect(now.things!.filter((t) => [MERCHANT, MERCHANT_HORSE].includes(t.kind)).map((t) => t.cells)).toEqual([[[31, 25]], [[32, 25], [33, 25]]]);
  const stand = new Set(standOn(STOP).map(String));
  for (let x = 0; x < map.townWidth!; x++) for (let y = 0; y < map.height; y++) if (inMainArea(map, { x, y })) expect({ x, y, open: inMainArea(now, { x, y }) }).toEqual({ x, y, open: !stand.has(`${x},${y}`) });
});

test('nothing is built or tilled there, nor beside it, where a gap would have to be', () => {
  for (const [x, y] of standOn(STOP)) {
    expect(isKeptFree(map, x, y)).toBe(true);
    expect(groundProblem(map, x, y, thingAt)).toEqual({ reason: 'kept' });
  }
  const why = misfits('workbench', STOP, { map, soil: new Map() });
  expect(why).toContainEqual({ why: 'taken', by: 'the place kept free for the merchant', cells: [[31, 25]] });
  expect(misfits('workbench', { x: 30, y: 25 }, { map, soil: new Map() })).toContainEqual(expect.objectContaining({ why: 'ring', by: 'the place kept free for the merchant' }));
});

test('someone on a way is where they have walked to; before it begins, back in a line', () => {
  const way = [[0, 0], [1, 0], [1, 1]];
  expect([0.5, 1.25, 2, 9, -1.5].map((walked) => alongWay(way, walked))).toEqual([
    { x: 0.5, y: 0, dx: 1, dy: 0 }, { x: 1, y: 0.25, dx: 0, dy: 1 }, { x: 1, y: 1, dx: 0, dy: 1 }, { x: 1, y: 1, dx: 0, dy: 1 }, { x: -1.5, y: 0, dx: 1, dy: 0 },
  ]);
});
