// Renting the windmill and the oven (town-0jt.3), as the engine does it. What players are told by the command is in
// convex/town.test.ts.
import { DAY_MS, timeOfDay } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { LOAF_MS, MILL_MS, WINDMILL } from './crafting';
import { OVEN_1, readyOven } from './oven.forTests';
import { OVEN } from './fires';

const MILL_1 = { id: 'windmill:1', kind: WINDMILL, cells: [[9, 4]] };
const WHEAT = { kind: 'wheat', count: 5 };
/** Rosa (p:1) and Bo (p:2), each in reach of a windmill and a lit oven, near the end of a day. */
const town = (coins = 10) => {
  const t = coinsTown([{ id: 'p:1', carrying: WHEAT, coins }, { id: 'p:2', coins }], {
    things: [MILL_1, OVEN_1],
    world: { clock: { time: DAY_MS - 2 * MILL_MS }, things: [readyOven({ flour: 5, water: 5 })] },
  });
  return { ...t, rent: (playerId: string, thing: string) => t.attempt('rent', { playerId, thing }) };
};

test('each thing is paid for apart, by each player for themselves; the coins are gone, and logged; the rest need no fee (criteria 1 to 5, 8)', () => {
  const t = town();
  expect([t.attempt('mill', { playerId: 'p:1' }), t.attempt('bake', { playerId: 'p:2' })]).toEqual(["Can't mill: unpaid", "Can't bake: unpaid"]);
  t.events();
  expect([t.rent('p:2', OVEN), t.rent('p:2', OVEN), t.attempt('bake', { playerId: 'p:1' })]).toEqual(['done', "Can't rent: paid", "Can't bake: unpaid"]);
  expect(t.p('p:2').coins).toBe(6);
  expect(t.events('rented').map((e) => e.data)).toMatchObject([{ kind: 'rented', playerId: 'p:2', thing: OVEN, coins: 4 }]);
  expect([t.rent('p:1', WINDMILL), t.attempt('mill', { playerId: 'p:1' }), t.attempt('bake', { playerId: 'p:2' })]).toEqual(['done', 'done', 'done']);
  expect(t.p('p:1').coins).toBe(8);
  const loader = town();
  loader.p('p:1').carrying = { kind: 'flour', count: 2 };
  expect(loader.attempt('put', { playerId: 'p:1', into: OVEN })).toBe('done');
});

test('too few coins, or nothing to rent in reach: nothing is paid', () => {
  const t = town(1);
  expect([t.rent('p:1', WINDMILL), t.rent('p:1', 'fire pit')]).toEqual(["Can't rent: coins", "Can't rent: none"]);
  expect(t.p('p:1').coins).toBe(1);
});

test('what is under way at morning runs to its end, and the next needs the new day\'s fee; it is kept as the world is saved (criteria 2, 6)', () => {
  const t = town();
  t.rent('p:1', WINDMILL);
  expect(t.game.world.serialize().rents).toEqual({ day: 1, paid: [{ character: 'human p:1', thing: WINDMILL }] });
  t.input('mill', { playerId: 'p:1' });
  for (let i = 0; i < 5; i++) t.pass(MILL_MS);
  expect(t.p('p:1').carrying).toEqual({ kind: 'flour', count: 5 });
  t.p('p:1').carrying = WHEAT;
  expect(t.attempt('mill', { playerId: 'p:1' })).toBe("Can't mill: unpaid");
  expect([t.rent('p:1', WINDMILL), t.attempt('mill', { playerId: 'p:1' })]).toEqual(['done', 'done']);
  // So too of a loaf.
  const o = town();
  o.rent('p:2', OVEN);
  o.input('bake', { playerId: 'p:2', count: 1 });
  for (let i = 0; i < 20; i++) o.pass(LOAF_MS / 20);
  expect([timeOfDay(o.game.world.clock).day, o.p('p:2').carrying]).toMatchObject([2, { kind: 'bread', count: 1 }]);
  expect(o.attempt('bake', { playerId: 'p:2' })).toBe("Can't bake: unpaid");
});
