import { BUILDS } from '../convex/aiTown/builds';
import { addPlaced, type Placed } from '../convex/aiTown/placed';
import { slotCorner } from '../convex/aiTown/rooms';
import { facingOf, ownerOf, buildingStage, isRunDown, materialsOf } from './buildings';

const BRAM = { character: 'character:bram', name: 'Bram' };
const site = (done: number) => ({ brought: [], done });

test('a building goes up in stages by the share of its work that is done, and is whole only once it stands', () => {
  const at = (kind: string, done: number) => buildingStage({ kind, owner: BRAM, site: site(done) });
  expect([0, 14, 15, 29, 30, 59].map((done) => at('smithy', done))).toEqual(['marked', 'marked', 'frame', 'frame', 'walls', 'walls']);
  // Its nails are no work.
  expect(BUILDS.mill.takes).toEqual({ plank: 90, nails: 20 });
  expect([44, 45].map((done) => at('mill', done))).toEqual(['frame', 'walls']);
  expect(buildingStage({ kind: 'mill', owner: BRAM })).toBe('standing');
});

test('one that stands and has no owner is overgrown, and a site that has none is not', () => {
  expect(buildingStage({ kind: 'smithy' })).toBe('overgrown');
  expect(buildingStage({ kind: 'smithy', site: site(0) })).toBe('marked');
});

test('what is fitted into a building is of its owner', () => {
  const house: Placed = { id: 'house:3,3', kind: 'house', x: 3, y: 3, idleFor: 0, owner: BRAM };
  const chest: Placed = { id: 'chest:9,9', kind: 'chest', x: 9, y: 9, idleFor: 0, area: house.id };
  const pit: Placed = { id: 'fire-pit:1,1', kind: 'fire pit', x: 1, y: 1, idleFor: 0 };
  const placed = new Map([house, chest, pit].map((p) => [p.id, p]));
  expect([house.id, chest.id, pit.id, 'chest:1'].map((id) => ownerOf(placed, id)?.name)).toEqual(['Bram', 'Bram', undefined, undefined]);
});

test('what waits at a site is what was brought and is not built in, and its nails wait until it stands', () => {
  const plank = (count: number) => ({ kind: 'plank', count });
  const nails = { kind: 'nails', count: 20 };
  expect(materialsOf({ brought: [nails, plank(40)], done: 25 })).toEqual({ waiting: [nails, plank(15)], builtIn: [plank(25)] });
  expect(materialsOf({ brought: [plank(25), nails], done: 25 })).toEqual({ waiting: [nails], builtIn: [plank(25)] });
  expect(materialsOf({ brought: [plank(3)], done: 0 })).toEqual({ waiting: [plank(3)], builtIn: [] });
});

test('the public building is run-down while its stove is half worn or more', () => {
  const things = [{ id: 'stove:1', kind: 'stove' }, { id: 'oven:1', kind: 'oven' }];
  const worn = (id: string, wear: number) => isRunDown(new Map([[id, { id, wear }]]), things);
  expect([worn('stove:1', 50), worn('stove:1', 49), worn('oven:1', 90), isRunDown(new Map(), things)]).toEqual([true, false, false, false]);
});

test('each chair in a house is turned to the table', () => {
  const placed = new Map<string, Placed>();
  const { id } = addPlaced({ placed }, { kind: 'house', x: 2, y: 2, room: 0 });
  const { x: x0, y: y0 } = slotCorner(placed.get(id)!.room!);
  const turned = ([[5, 6], [6, 6], [4, 7], [7, 7]] as const).map(([x, y]) => facingOf(placed, { x: x0 + x, y: y0 + y, area: id }));
  expect(turned).toEqual(['down', 'down', 'right', 'left']);
});
