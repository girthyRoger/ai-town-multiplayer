// Eating what is in FOODS (town-eno.9): each row fills hunger, leaves its feeling, and is told and logged. Eating at a
// berry bush, and what the player API answers, is in convex/town.test.ts.
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { FOODS } from './foods';
import { FEELINGS, moodValue } from './mood';
import { RECIPES } from './recipes';
import { STACK_KINDS } from './stacks';
import { isTreat } from './treats';

const HUNGRY = { hunger: { value: 20, level: 2 as const }, mood: { feelings: [], level: 2 } };
function table(carrying: object, more: object = {}) {
  const t = coinsTown([{ id: 'p:1', ...HUNGRY, carrying, ...more } as any]);
  t.events();
  const eat = (food: string) => t.attempt('eat', { playerId: 'p:1', food, label: food });
  return { ...t, eat };
}

test('every food made is eaten, and a food is goods', () => {
  const made = Object.keys(FOODS).filter((food) => !isTreat(food));
  expect(made.sort()).toEqual([...Object.keys(RECIPES).filter((made) => ['cooking', 'baking'].includes(RECIPES[made].book)), 'berries', 'pickled cabbage'].sort());
  expect(made.filter((food) => !STACK_KINDS[food].keepsMs)).toEqual(['pickled cabbage']);
});

test('the visiting merchant\'s candies fill nothing and never spoil: one is eaten by who is full, too (town-3fb.20)', () => {
  const candies = Object.keys(FOODS).filter(isTreat);
  expect(candies).toEqual(['rock candy', 'lollipop', 'chocolate', 'candy cane']);
  for (const food of candies) {
    expect(STACK_KINDS[food].keepsMs).toBeUndefined();
    const t = table({ kind: food, count: 2 }, { hunger: { value: 100 } });
    expect(t.eat(food)).toBe('done');
    t.pass(5_000);
    expect([t.p('p:1').carrying?.count, t.p('p:1').mood?.feelings]).toEqual([1, [{ kind: FOODS[food].feeling, left: DAY_MS }]]);
    expect(t.events('ateFood').map((e) => e.data)).toMatchObject([{ food, reason: 'full', mood: FOODS[food].feeling }]);
  }
  const hungry = table({ kind: 'lollipop', count: 1 });
  hungry.eat('lollipop');
  hungry.pass(5_000);
  expect(hungry.p('p:1').hunger?.value).toBeLessThanOrEqual(20);
});

test.each([
  ['bread', 10],
  ['cooked fish', 5],
  ['baked potato', 5],
  ['pumpkin soup', 10],
  ['fish tacos', 10],
  ['fish stew', 10],
  ['blueberry muffin', 10],
  ['pumpkin pie', 10],
  ['bean hotpot', 10],
  ['pickled cabbage', 5],
])('town-eno.9, criterion 9: %s is a whole meal, and its feeling lasts one town day', (food, strength) => {
  const t = table({ kind: food, count: 2 });
  expect(t.eat(food)).toBe('done');
  t.pass(5_000);
  const { feeling, toldBy } = FOODS[food];
  expect([t.p('p:1').hunger?.value, t.p('p:1').carrying?.count, t.p('p:1').mood?.feelings]).toEqual([100, 1, [{ kind: feeling, left: DAY_MS }]]);
  expect(FEELINGS[feeling!].strength).toBe(strength);
  expect(t.events(toldBy).map((e) => e.data)).toMatchObject([{ kind: toldBy, reason: 'full', mood: feeling, ...(toldBy === 'ateFood' ? { food } : {}) }]);
});

test('criterion 9: the feelings of different foods add up', () => {
  const t = table({ kind: 'pumpkin pie', count: 1 });
  for (const kind of ['pumpkin pie', 'fish stew']) {
    t.p('p:1').carrying = { kind, count: 1 };
    t.p('p:1').hunger = { value: 20, level: 2 };
    t.eat(kind);
    t.pass(5_000);
  }
  expect(moodValue(t.p('p:1').mood!)).toBe(20);
});

test('criterion 5: berries carried are half of half a meal each, and leave no feeling', () => {
  const t = table({ kind: 'berries', count: 3 });
  t.eat('berries');
  t.pass(5_000);
  expect([t.p('p:1').hunger?.value, t.p('p:1').carrying?.count, t.p('p:1').mood?.feelings]).toEqual([expect.closeTo(45, 0), 2, []]);
  expect(t.events('ateFood', 'foodEaten').map((e) => e.data)).toMatchObject([
    { kind: 'foodEaten', what: 'berries', count: 1 },
    { kind: 'ateFood', food: 'berries', reason: 'full', state: 'hungry' },
  ]);
});
