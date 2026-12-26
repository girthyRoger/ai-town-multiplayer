// The wear of foods (town-eno.3): the levels by themselves, and what the engine does with them. The words are in convex/town.test.ts.
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { FoodWear, rest, shareLeft, wear, wearOf } from './foodWear';
import { feelingsView, loadMood, moodValue } from './mood';

test('each time it is eaten a food lifts less, down to nothing; each town day without it gives one step back', () => {
  let worn: FoodWear[] = [];
  const shares = [];
  for (let i = 0; i < 5; i++) {
    shares.push(shareLeft(wearOf(worn, 'bread')));
    worn = wear(worn, 'bread');
  }
  expect(shares).toEqual([1, 2 / 3, 1 / 3, 0, 0]);
  expect(wearOf(worn, 'fish stew')).toBe(0);
  const after = (days: number) => wearOf(rest(worn, days * DAY_MS), 'bread');
  expect([0.99, 1, 2, 2.99, 3, 9].map(after)).toEqual([3, 2, 1, 1, 0, 0]);
  // In many small steps as in one, and eaten again its day starts afresh.
  let slow = worn;
  for (let i = 0; i < 150; i++) slow = rest(slow, DAY_MS / 100);
  expect(slow).toEqual([{ food: 'bread', level: 2, since: expect.closeTo(DAY_MS / 2, 0) }]);
  expect(wear(slow, 'bread')).toEqual([{ food: 'bread', level: 3, since: 0 }]);
  expect(rest(worn, 3 * DAY_MS)).toEqual([]);
});

const HUNGRY = { value: 20, level: 2 as const };
/** p:1 with their arms full of bread, who eats one whenever told to. */
function table(mood: object = { feelings: [], level: 2 }) {
  const t = coinsTown([{ id: 'p:1', mood, energy: { value: 90 } } as any]);
  t.events();
  const eat = (food = 'bread') => {
    t.p('p:1').carrying = { kind: food, count: 1 };
    t.p('p:1').hunger = { ...HUNGRY };
    t.input('eat', { playerId: 'p:1', food });
    t.pass(5_000);
    const [{ data }] = t.events('ateBread', 'ateFood');
    return [(data as any).worn, t.p('p:1').hunger?.value];
  };
  const feelings = () => t.p('p:1').mood!.feelings;
  return { ...t, eat, feelings };
}

test('again while its feeling lasts: hunger is filled, the feeling goes on as it was, and the food wears all the same', () => {
  const t = table();
  expect(t.eat()).toEqual([undefined, 100]);
  t.pass(60_000);
  const before = t.feelings()[0].left!;
  expect(t.eat()).toEqual(['nothing', 100]);
  expect(t.feelings()).toEqual([{ kind: 'ateBread', left: before - 5_000 }]);
  expect(t.p('p:1').mood!.foodWear).toEqual([{ food: 'bread', level: 2, since: 0 }]);
  // Another food is another matter.
  expect(t.eat('fish stew')[0]).toBeUndefined();
});

test('once the feeling is over it comes back weaker, by what is left of the wear', () => {
  const t = table({ feelings: [], level: 2, foodWear: [{ food: 'bread', level: 2, since: 0 }] });
  expect(t.eat()).toEqual(['less', 100]);
  expect(moodValue(t.p('p:1').mood!)).toBeCloseTo(10 / 3);
  expect(feelingsView(t.p('p:1').mood!)[0]).toMatchObject({ id: 'ateBread', effect: 'lifts your mood a little' });
  const worn = table({ feelings: [], level: 2, foodWear: [{ food: 'bread', level: 3, since: 0 }] });
  expect([worn.eat(), worn.feelings()]).toEqual([['nothing', 100], []]);
});

test('kept with the character out of the town, where no time passes; taken with their feelings', () => {
  const foodWear = [{ food: 'bread', level: 2, since: 5 }];
  const saved = { feelings: [{ kind: 'ateBread', left: 9, share: 2 / 3 }], level: 2, foodWear };
  expect(loadMood(saved)).toEqual(saved);
  const t = table(saved);
  t.input('clearFeelings', { playerId: 'p:1' });
  expect(t.p('p:1').mood!.foodWear).toBeUndefined();
});
