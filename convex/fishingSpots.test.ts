// The town's fishing spots (town-8lk.1): players queued at the lake for one, so there are four, on different water. What the map
// must guarantee of them, and what a player finds there. The rules of fishing are in aiTown/fishing.test.ts.
import { jest } from '@jest/globals';
import { map, person, placedTown } from './aiTown/placedTown.forTests';
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { FISHING_SPOT } from './aiTown/reach';
import { readingSpot } from './aiTown/readingSpot.forTests';
import { RAW_FISH } from './aiTown/stacks';
import { cellProps } from './aiTown/tileClasses';
import { waterInReach } from './aiTown/water';
import { fish, look } from './town';

jest.setTimeout(60_000);

const SPOTS = [
  { id: 'fishing-spot:1', at: { x: 38, y: 37 }, by: 'the lake' },
  { id: 'fishing-spot:2', at: { x: 21, y: 14 }, by: 'the waterfall' },
  // Across the pond from the waterfall's, by the north road; and by the west road, where no other is on that water.
  { id: 'fishing-spot:3', at: { x: 28, y: 14 }, by: 'the pond' },
  { id: 'fishing-spot:4', at: { x: 22, y: 24 }, by: 'the stream' },
];
const DOORSTEP = { x: 31, y: 24 };
/** The map before there were four. */
const WITH_TWO = { ...map, things: map.things!.filter((t) => !['fishing-spot:3', 'fishing-spot:4'].includes(t.id)) };

test('the map has these four, each a single cell', () => {
  expect(map.things!.filter((t) => t.kind === FISHING_SPOT).map(({ id, cells }) => ({ id, cells }))).toEqual(SPOTS.map(({ id, at }) => ({ id, cells: [[at.x, at.y]] })));
});

test.each(SPOTS)('$id: open water is straight beside it, where the page draws its ripple', ({ at }) => {
  const water = waterInReach(map, { position: at })!;
  expect(Math.abs(water.x - at.x) + Math.abs(water.y - at.y)).toBe(1);
  expect(cellProps(map, water.x, water.y).classId).toBe('water.open');
});

test('someone walks to each from the door of the public house and catches a fish there, all four at once', () => {
  const t = placedTown(SPOTS.map((_, i) => person(`p:${i}`, DOORSTEP.x - i, DOORSTEP.y)));
  SPOTS.forEach(({ at }, i) => t.input('moveTo', { playerId: `p:${i}`, destination: at }));
  for (let seconds = 0; seconds < 120 && SPOTS.some((_, i) => t.p(`p:${i}`).pathfinding); seconds++) t.pass(1);
  SPOTS.forEach(({ id, at }, i) => {
    expect(t.p(`p:${i}`).position).toEqual(at);
    t.input('fish', { playerId: `p:${i}`, seed: 7 });
    expect(t.p(`p:${i}`).crafting).toMatchObject({ doing: 'fishing', thingId: id });
    (t.p(`p:${i}`).crafting as { left: number }).left = 1;
  });
  t.pass(1);
  SPOTS.forEach((_, i) => expect(t.p(`p:${i}`).carrying).toMatchObject({ kind: RAW_FISH, count: 1 }));
});

test.each(SPOTS)('$id: a 0.4.17 CLI is told of it by the water it is at, and can fish there', async ({ id, at, by }) => {
  const { on, set } = await readingSpot(map);
  for (const name of ['Theo', 'Rosa']) await set(name, { position: { x: 62, y: 46 } });
  await set('Tess', { position: at });
  const call = on(RELEASED_CONTRACT);
  const told = (await call('Tess', look)).things.find((t: any) => t.id === id);
  expect(told).toMatchObject({ kind: FISHING_SPOT, state: 'free', near: { name: by }, actions: ['fish'] });
  expect(await call('Tess', fish)).toEqual({ already: false });
});

test('a town with the two there were takes the map with four, and whoever is fishing goes on (map:refresh)', () => {
  const t = placedTown([person('p:1', 38, 37)], { worldMap: WITH_TWO });
  const spots = () => t.game.worldMap.things.filter((thing) => thing.kind === FISHING_SPOT).map((thing) => thing.id);
  t.input('fish', { playerId: 'p:1', seed: 7 });
  expect(spots()).toEqual(['fishing-spot:1', 'fishing-spot:2']);
  expect(t.input('refreshMap', { map })).toEqual({ changed: true, relocated: [], replanned: [], takenDown: [] });
  expect(spots()).toEqual(SPOTS.map(({ id }) => id));
  t.pass(1);
  expect(t.p('p:1').crafting).toMatchObject({ doing: 'fishing', thingId: 'fishing-spot:1' });
});
