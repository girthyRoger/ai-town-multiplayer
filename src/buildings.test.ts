import { BUILDS } from '../convex/aiTown/builds';
import type { Placed } from '../convex/aiTown/placed';
import { boardedState } from '../convex/aiTown/publicHouse';
import { ownerOf, buildingStage, materialsOf, publicHousePicture, roomOf } from './buildings';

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

test('the public house is boarded up, with its room shut to those who watch, until its last piece of wood; then it is whole, however worn its stove is', () => {
  const areas = [{ id: 'public-house' }, { id: 'house:1,1' }] as any;
  const seen = (...states: Array<{ id: string; wear: number }>) => {
    const now = new Map(states.map((s) => [s.id, s]));
    return [publicHousePicture(now), roomOf({ areas }, now, 'public-house')?.id, roomOf({ areas }, now, 'house:1,1')?.id];
  };
  const boarded = ['public-house-run-down', undefined, 'house:1,1'];
  expect([seen(boardedState() as any), seen({ id: 'public-house', wear: 1 })]).toEqual([boarded, boarded]);
  const whole = ['public-house', 'public-house', 'house:1,1'];
  expect([seen(), seen({ id: 'stove:public-house:1', wear: 100 })]).toEqual([whole, whole]);
});
