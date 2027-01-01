// The foods made by a recipe (town-eno.9): every row is made of what it takes, where it says. Bread is in crafting.test.ts,
// cooked fish in cooking.test.ts; what the player API answers and shows is in convex/town.test.ts.
import { DAY_MS } from './clock';
import { coinsTown, feesPaid } from './coinsTown.forTests';
import { CONTAINERS, heldIn, setHeld } from './containers';
import { FIRE_PIT, OVEN, STOVE } from './fires';
import { RECIPES } from './recipes';
import type { ThingState } from './things';

const THINGS = [{ id: 'oven:1', kind: OVEN, cells: [[9, 6]] }, { id: 'pit:1', kind: FIRE_PIT, cells: [[10, 6]] }, { id: 'stove:1', kind: STOVE, cells: [[9, 4], [10, 4]] }];
const MADE = Object.entries(RECIPES).filter(([, r]) => r.from === 'thing' && r.book === 'cooking');
/** p:1 and p:2 by an oven, a fire pit and a stove, all lit, with these goods in the one of `at`. */
function kitchen(at: string, goods: Record<string, number>, players: object[] = [{}, {}]) {
  const states = new Map<string, ThingState>(THINGS.map(({ id }) => [id, { id, burnsFor: DAY_MS }]));
  const { id } = THINGS.find((t) => t.kind === at)!;
  for (const [kind, count] of Object.entries(goods)) setHeld(states, id, kind, count);
  const t = coinsTown(players.map((p, i) => ({ id: `p:${i + 1}`, ...p })), { things: THINGS, world: { rents: feesPaid(players.map((_, i) => `human p:${i + 1}`)), things: [...states.values()] } });
  t.events();
  return { ...t, left: (kind: string) => heldIn(t.game.world.things, id, kind) };
}
const each = (kinds: string[], count: number) => Object.fromEntries(kinds.map((kind) => [kind, count]));

test.each(MADE)('town-eno.9, criterion 6: %s is made of one of each, one after another, in its own time', (food, { doing, at, takes: goods, ms }) => {
  const takes = Object.keys(goods);
  const t = kitchen(at!, each(takes, 2));
  const command = doing === 'baking' ? 'bake' : 'cook';
  expect(t.attempt(command, { playerId: 'p:1', food })).toBe('done');
  expect(t.attempt(command, { playerId: 'p:2', food })).toBe(`Can't ${command}: taken`);
  t.pass(ms - 1);
  expect([t.p('p:1').carrying, takes.map(t.left)]).toEqual([undefined, takes.map(() => 2)]);
  t.pass(1);
  expect([t.p('p:1').carrying, takes.map(t.left)]).toEqual([{ kind: food, count: 1 }, takes.map(() => 1)]);
  t.pass(ms);
  expect([t.p('p:1').carrying?.count, t.p('p:1').crafting, takes.map(t.left)]).toEqual([2, undefined, takes.map(() => 0)]);
});

test('cut short, what is made is kept and the rest is still in the pit; the log of the town has whose goods they were', () => {
  const t = kitchen(FIRE_PIT, { potato: 3 }, [{ carrying: { kind: 'potato', count: 2 } }]);
  t.input('put', { playerId: 'p:1', into: FIRE_PIT });
  t.input('cook', { playerId: 'p:1', food: 'baked potato' });
  t.pass(45_000);
  t.input('moveTo', { playerId: 'p:1', destination: null });
  expect([t.p('p:1').carrying, t.left('potato')]).toEqual([{ kind: 'baked potato', count: 1 }, 4]);
  const told = t.events('cooked', 'foodMade').map((e) => e.data);
  expect(told).toMatchObject([
    { kind: 'foodMade', what: 'baked potato', thing: 'pit:1', count: 1, of: [{ what: 'potato' }] },
    { kind: 'cooked', food: 'baked potato', count: 1, reason: 'stopped' },
  ]);
});

test('the oven, the fire pit and the stove take what something is made of there, and wood', () => {
  expect(CONTAINERS[OVEN]).toEqual({ flour: 25, water: 25, 'cooked fish': 25, berries: 25, pumpkin: 25, wood: expect.any(Number) });
  expect(CONTAINERS[FIRE_PIT]).toEqual({ potato: 25, wood: expect.any(Number) });
  expect(CONTAINERS[STOVE]).toEqual({ potato: 25, pumpkin: 25, water: 25, 'cooked fish': 25, beans: 25, cabbage: 25, salt: 25, wood: expect.any(Number) });
});

test('a recipe that takes several of a kind uses that many for each, and none is lost where too few are left (town-p59)', () => {
  const { 'fish stew': stew, 'cooked fish': fish } = RECIPES;
  try {
    RECIPES['fish stew'] = { ...stew, takes: { potato: 2, water: 1 } };
    const pot = kitchen(STOVE, { potato: 5, water: 5 });
    pot.input('cook', { playerId: 'p:1', food: 'fish stew' });
    pot.pass(3 * stew.ms);
    expect([pot.p('p:1').carrying, pot.p('p:1').crafting, pot.left('potato'), pot.left('water')]).toEqual([{ kind: 'fish stew', count: 2 }, undefined, 1, 3]);
    expect(pot.events('foodMade').map((e) => (e.data as { of: object }).of)).toMatchObject([[{ what: 'potato', from: [{ count: 4 }] }, { what: 'water', from: [{ count: 2 }] }]]);

    // Of one that gives several at once, no more are begun than the arms can take.
    RECIPES['fish stew'] = { ...stew, takes: { potato: 1 }, gives: 2 };
    const pots = kitchen(STOVE, { potato: 5 });
    pots.input('cook', { playerId: 'p:1', food: 'fish stew' });
    pots.pass(5 * stew.ms);
    expect([pots.p('p:1').carrying, pots.left('potato'), pots.events('cooked').map((e) => e.data)]).toMatchObject([{ count: 4 }, 3, [{ count: 4, reason: 'armsFull' }]]);

    RECIPES['cooked fish'] = { ...fish, takes: { 'raw fish': 2 } };
    const pan = kitchen(FIRE_PIT, {}, [{ carrying: { kind: 'raw fish', count: 5 } }, { carrying: { kind: 'raw fish', count: 1 } }]);
    pan.input('cook', { playerId: 'p:1' });
    expect(pan.attempt('cook', { playerId: 'p:2' })).toBe("Can't cook: notCarried");
    pan.pass(2 * fish.ms);
    expect([pan.p('p:1').carrying, pan.p('p:1').crafting, [...pan.game.world.stacks.values()]]).toMatchObject([{ kind: 'cooked fish', count: 2 }, undefined, [{ kind: 'raw fish', count: 1 }]]);
  } finally {
    Object.assign(RECIPES, { 'fish stew': stew, 'cooked fish': fish });
  }
});
