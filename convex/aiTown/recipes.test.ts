// The foods made by a recipe (town-eno.9): every row is made of what it takes, where it says. Bread is in crafting.test.ts,
// cooked fish in cooking.test.ts; what the player API answers and shows is in convex/town.test.ts.
import { DAY_MS } from './clock';
import { coinsTown, feesPaid } from './coinsTown.forTests';
import { CONTAINERS, heldIn, setHeld } from './containers';
import { FIRE_PIT, OVEN } from './fires';
import { RECIPES } from './recipes';
import type { ThingState } from './things';

const THINGS = [{ id: 'oven:1', kind: OVEN, cells: [[9, 6]] }, { id: 'pit:1', kind: FIRE_PIT, cells: [[10, 6]] }];
const MADE = Object.entries(RECIPES).filter(([, r]) => r.from === 'thing');
/** p:1 and p:2 by an oven and a fire pit, both lit, with these goods in the one of `at`. */
function kitchen(at: string, goods: Record<string, number>, players: object[] = [{}, {}]) {
  const states = new Map<string, ThingState>(THINGS.map(({ id }) => [id, { id, burnsFor: DAY_MS }]));
  const { id } = THINGS.find((t) => t.kind === at)!;
  for (const [kind, count] of Object.entries(goods)) setHeld(states, id, kind, count);
  const t = coinsTown(players.map((p, i) => ({ id: `p:${i + 1}`, ...p })), { things: THINGS, world: { rents: feesPaid(players.map((_, i) => `human p:${i + 1}`)), things: [...states.values()] } });
  t.events();
  return { ...t, left: (kind: string) => heldIn(t.game.world.things, id, kind) };
}
const each = (kinds: string[], count: number) => Object.fromEntries(kinds.map((kind) => [kind, count]));

test.each(MADE)('town-eno.9, criterion 6: %s is made of one of each, one after another, in its own time', (food, { doing, at, takes, ms }) => {
  const t = kitchen(at, each(takes, 2));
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
  t.input('put', { playerId: 'p:1', kind: FIRE_PIT });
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

test('the oven and the fire pit take what something is made of there, and wood', () => {
  expect(CONTAINERS[OVEN]).toEqual({ flour: 25, water: 25, 'cooked fish': 25, berries: 25, pumpkin: 25, wood: expect.any(Number) });
  expect(CONTAINERS[FIRE_PIT]).toEqual({ potato: 25, pumpkin: 25, water: 25, 'cooked fish': 25, wood: expect.any(Number) });
});
