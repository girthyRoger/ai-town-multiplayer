// The oven's fire (town-8lk.6): the rules, and what the engine does with them. What the player API answers and shows is in
// convex/town.test.ts; baking at an oven that is lit, in baking.test.ts and crafting.test.ts.
import { DAY_MS } from './clock';
import { coinsTown, feesPaid } from './coinsTown.forTests';
import { LOAF_MS } from './crafting';
import { FIRE_PIT, MAX_LOGS, OVEN, fireShown, fireView } from './fires';
import { OVEN_1, readyOven } from './oven.forTests';
import { RAW_FISH, WOOD } from './stacks';
import type { ThingState } from './things';

const HOUR = DAY_MS / 24;
const PIT = { id: 'fire-pit:1', kind: FIRE_PIT, cells: [[8, 6]] };
const wood = (count: number) => ({ carrying: { kind: WOOD, count } });
/** p:1 at (9, 5), next to the oven and the pit, and p:2 at (10, 5). */
function bakery(players: Parameters<typeof coinsTown>[0] = [{ id: 'p:1' }], state: ThingState[] = []) {
  const t = coinsTown(players, { things: [OVEN_1, PIT], world: { rents: feesPaid(['human p:1', 'human p:2', 'human p:3']), things: state } });
  t.events();
  const fire = () => fireView(t.game.world.things, OVEN_1);
  return { ...t, fire, state: () => t.game.world.things.get(OVEN_1.id) };
}

test('town-8lk.6, criterion 12: the oven takes logs as the fire pit does, up to five, and each burns three town hours', () => {
  const t = bakery([{ id: 'p:1', ...wood(7) }]);
  expect(t.fire()).toEqual({ lit: false, logs: 0, left: 0, hours: 0 });
  expect(t.attempt('put', { playerId: 'p:1', into: OVEN })).toBe('done');
  expect([t.p('p:1').carrying, t.fire()]).toEqual([{ kind: WOOD, count: 2 }, { lit: true, logs: MAX_LOGS, left: 5, hours: 15 }]);
  expect(t.attempt('put', { playerId: 'p:1', into: OVEN })).toBe("Can't put: full");
  expect(t.events('woodPut').map((e) => e.data)).toMatchObject([{ kind: 'woodPut', thing: OVEN, count: 5 }]);
  // One at a time.
  t.pass(3 * HOUR - 1);
  expect(t.fire().logs).toBe(5);
  t.pass(1);
  expect(t.fire()).toMatchObject({ logs: 4, hours: 12 });
  t.pass(12 * HOUR);
  expect([t.fire().lit, t.state()]).toEqual([false, undefined]);
  // The same wood burns twice as long in the pit.
  t.input('put', { playerId: 'p:1', into: FIRE_PIT });
  expect(fireView(t.game.world.things, PIT)).toMatchObject({ logs: 2, hours: 12 });
});

test('town-8lk.6, criterion 13: baking needs a lit oven; wood is fuel only, and flour and water are needed as before', () => {
  const t = bakery([{ id: 'p:1' }], [{ id: OVEN_1.id, flour: 3, water: 3 }]);
  expect(t.attempt('bake', { playerId: 'p:1' })).toBe("Can't bake: fireOut");
  t.input('setContents', { thingId: OVEN_1.id, wood: 1 });
  expect(t.attempt('bake', { playerId: 'p:1', count: 1 })).toBe('done');
  t.pass(LOAF_MS);
  expect([t.p('p:1').carrying, t.state()]).toMatchObject([{ kind: 'bread', count: 1 }, { flour: 2, water: 2, burnsFor: 3 * HOUR - LOAF_MS }]);
  // Lit, with nothing in it to bake; out, and it keeps its flour and water.
  for (const held of [{}, { flour: 1 }, { water: 1 }]) expect(bakery(undefined, [readyOven(held)]).attempt('bake', { playerId: 'p:1' })).toBe("Can't bake: lacks");
  t.pass(3 * HOUR);
  expect(t.state()).toEqual({ id: OVEN_1.id, flour: 2, water: 2, wear: 1 });
  expect(fireShown(t.game.world.things, OVEN_1)).toEqual({ fire: 'out' });
});

test('town-8lk.6, criterion 13: the fire going out ends the baking: the bread done is kept, and the one begun uses nothing', () => {
  const t = bakery([{ id: 'p:1' }], [{ ...readyOven({ flour: 5, water: 5 }), burnsFor: LOAF_MS + 5000 }]);
  t.input('bake', { playerId: 'p:1' });
  for (let i = 0; i < 40; i++) t.pass(1000);
  expect([t.p('p:1').carrying, t.p('p:1').crafting, t.state()]).toMatchObject([{ kind: 'bread', count: 1 }, undefined, { flour: 4, water: 4 }]);
  expect(t.events('baked').map((e) => e.data)).toEqual([{ kind: 'baked', playerId: 'p:1', count: 1, reason: 'fireOut' }]);
});

test('town-8lk.6, criterion 14: the oven cooks no fish, and the pit bakes no bread', () => {
  const oven = bakery([{ id: 'p:1', carrying: { kind: RAW_FISH, count: 2 } }], [readyOven({ flour: 1, water: 1 })]);
  expect(oven.attempt('cook', { playerId: 'p:1' })).toBe("Can't cook: fireOut"); // The pit's: the oven is not asked.
  expect(oven.attempt('put', { playerId: 'p:1', into: OVEN })).toBe("Can't put: wrongKind");
  const pit = bakery([{ id: 'p:1', position: { x: 7, y: 7 } }], [{ id: PIT.id, burnsFor: DAY_MS }, readyOven({ flour: 1, water: 1 })]);
  expect(pit.attempt('bake', { playerId: 'p:1' })).toBe("Can't bake: none");
  const away = bakery([{ id: 'p:1', position: { x: 11, y: 7 }, carrying: { kind: RAW_FISH, count: 2 } }], [{ id: PIT.id, burnsFor: DAY_MS }, readyOven({})]);
  expect(away.attempt('cook', { playerId: 'p:1' })).toBe("Can't cook: none");
});
