// The wear of foods (town-eno.3): the levels by themselves, and what the engine does with them. The words as a player is told them are in convex/town.test.ts.
import { conditionAt } from './body';
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { FoodWear, rest, shareLeft, wear, wearOf, wornText } from './foodWear';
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
  // The day that begins with the meal is one it was eaten in.
  expect([1, 1.99, 2, 3, 3.99, 4, 9].map(after)).toEqual([3, 3, 2, 1, 1, 0, 0]);
  // In many small steps as in one, and eaten again its day starts afresh.
  let slow = worn;
  for (let i = 0; i < 250; i++) slow = rest(slow, DAY_MS / 100);
  expect(slow).toEqual([{ food: 'bread', level: 2, left: expect.closeTo(DAY_MS / 2, 0) }]);
  expect(wear(slow, 'bread')).toEqual([{ food: 'bread', level: 3, left: 2 * DAY_MS }]);
  expect(rest(worn, 4 * DAY_MS)).toEqual([]);
});

test('a food that is several is told of as several', () => {
  expect(wornText('fish tacos', 'nothing')).toBe("You've had a lot of fish tacos lately, and they do nothing for your spirits.");
  expect(wornText('berries', 'less')).toBe("You've had a lot of berries lately, and they lift your spirits less.");
  expect(wornText('fish stew', 'less')).toBe("You've had a lot of fish stew lately, and it lifts your spirits less.");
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
  expect(t.p('p:1').mood!.foodWear).toEqual([{ food: 'bread', level: 2, left: 2 * DAY_MS }]);
  // Another food is another matter.
  expect(t.eat('fish stew')[0]).toBeUndefined();
});

test.each([
  ['once a town day', 1, [undefined, 'less', 'less', 'nothing', 'nothing']],
  ['twice a town day', 0.5, [undefined, 'nothing', 'less', 'nothing', 'nothing']],
  ['every other town day', 2, [undefined, undefined, undefined]],
])('bread %s, as the engine runs', (_often, days, told) => {
  const t = table();
  const heard = told.map(() => {
    const [worn] = t.eat();
    // Kept awake and fed all the while.
    for (let i = 0; i < days * 4; i++) {
      t.p('p:1').energy = { value: 90 } as any;
      t.p('p:1').hunger = { ...HUNGRY, value: 90 };
      t.pass(DAY_MS / 4);
    }
    t.events();
    return worn;
  });
  expect(heard).toEqual(told);
});

test('once the feeling is over it comes back weaker, by what is left of the wear', () => {
  const t = table({ feelings: [], level: 2, foodWear: [{ food: 'bread', level: 2, left: DAY_MS }] });
  expect(t.eat()).toEqual(['less', 100]);
  expect(moodValue(t.p('p:1').mood!)).toBeCloseTo(10 / 3);
  expect(feelingsView(t.p('p:1').mood!)[0]).toMatchObject({ id: 'ateBread', effect: 'lifts your mood a little' });
  const worn = table({ feelings: [], level: 2, foodWear: [{ food: 'bread', level: 3, left: DAY_MS }] });
  expect([worn.eat(), worn.feelings()]).toEqual([['nothing', 100], []]);
});

test('kept with the character out of the town, where no time passes; taken with their feelings', () => {
  const foodWear = [{ food: 'bread', level: 2, left: 5 }];
  const saved = { feelings: [{ kind: 'ateBread', left: 9, share: 2 / 3 }], level: 2, foodWear, height: 3, standard: 12, used: 1 };
  expect(loadMood(saved)).toEqual(saved);
  const t = table(saved);
  t.input('startChapter');
  t.input('endChapter');
  t.p('p:1').hunger = { value: 0, level: 2 };
  t.p('p:1').body = { conditions: [conditionAt('starvation', 99.99999)] };
  t.pass(1000);
  expect(t.events('died')).toHaveLength(1);
  expect(t.p('p:1').mood!.foodWear).toBeUndefined();
});
