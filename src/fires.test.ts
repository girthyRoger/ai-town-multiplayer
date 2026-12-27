import { person, placedTown } from '../convex/aiTown/placedTown.forTests';
import { isBurning, workerAt } from './fires';

test('a fire burns while there is wood in it, and a furnace while someone smelts at it', () => {
  const { world } = placedTown([person('p:1', 5, 5), person('p:2', 7, 5)]).game;
  const [stove, furnace] = [{ id: 'stove:1', kind: 'stove' }, { id: 'furnace:1', kind: 'furnace' }];
  expect([isBurning(world, stove), isBurning(world, furnace)]).toEqual([false, false]);
  world.things.set(stove.id, { id: stove.id, burnsFor: 5 });
  const smith = world.players.get('p:2' as any)!;
  smith.crafting = { doing: 'smelting', thingId: furnace.id, left: 1, done: 0 } as any;
  expect([isBurning(world, stove), isBurning(world, furnace)]).toEqual([true, true]);
  expect(workerAt(world, furnace.id, 'smelting')?.id).toBe('p:2');
  smith.crafting = { doing: 'forging', thingId: furnace.id, left: 1, done: 0 } as any;
  expect(isBurning(world, furnace)).toBe(false);
});
