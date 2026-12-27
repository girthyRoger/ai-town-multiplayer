import { BUILDS } from '../convex/aiTown/builds';
import type { Placed } from '../convex/aiTown/placed';
import { ownerOf, buildingStage } from './buildings';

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
