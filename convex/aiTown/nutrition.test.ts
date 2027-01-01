// The four nutrients (town-0jt.7): what each food carries, what going without one does to who does, and that it counts from the start of
// a chapter alone. What salt keeps is in curing.test.ts.
import { Body, ConditionKind, armsHold, conditionAt, digests, freshBody, functionsOf, isTooWeak, wellNourished } from './body';
import { CHAPTER_DAYS } from './chapter';
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { tellEvent } from './eventLog';
import { FOODS } from './foods';
import { waresFor } from './merchant';
import { planBuyTreat } from './merchantCommands';
import { FEELINGS, freshMood } from './mood';
import { NUTRIENTS, Nutrient, carriedBy, nutrientsText, nutritionTold } from './nutrients';
import { RECIPES } from './recipeTable';
import { STACK_KINDS } from './stacks';
import { isTreat } from './treats';
import { CARE_CONTRACT } from '../contract';

const HOUR = DAY_MS / 24;
const EATS: Record<string, Nutrient[]> = {
  potato: ['carbs'], pumpkin: ['fibre', 'vitamins'], cabbage: ['fibre', 'vitamins'], berries: ['fibre', 'vitamins'], wheat: ['carbs', 'fibre'], flour: ['carbs', 'fibre'], beans: ['protein', 'fibre'],
  'raw fish': ['protein', 'vitamins'], 'gutted fish': ['protein', 'vitamins'], 'cooked fish': ['protein', 'vitamins'], 'salted fish': ['protein', 'vitamins'], 'pickled cabbage': ['fibre', 'vitamins'],
  'baked potato': ['carbs'], 'pumpkin soup': ['fibre', 'vitamins'], 'fish stew': ['carbs', 'protein', 'vitamins'], bread: ['carbs', 'fibre'], 'bean hotpot': [...NUTRIENTS], 'fish tacos': [...NUTRIENTS],
  'blueberry muffin': ['carbs', 'fibre', 'vitamins'], 'pumpkin pie': ['carbs', 'fibre', 'vitamins'],
};
const RUNNING = { id: 5, firstDay: 1, days: CHAPTER_DAYS, nutrition: true as const };
const well = () => wellNourished(freshBody());
const have = (body: Body | undefined) => (body?.conditions ?? []).map((c) => c.kind).sort();
/** One who never tires, in a chapter in which food counts; `eats`: what they eat on each day, by its number from 0. */
function living(eats: (day: number) => string[], { nutrition = true, body = well() }: { nutrition?: boolean; body?: Body } = {}) {
  const t = coinsTown([{ id: 'p:1', body, mood: freshMood() }], { world: { chapter: { ...RUNNING, ...(nutrition ? {} : { nutrition: undefined }) } } });
  const me = () => t.game.world.players.get('p:1' as any);
  let died: ReturnType<typeof t.events>[number] | undefined;
  /** Lives so many days, and answers on which day they died, if they did. */
  const live = (days: number, from = 0) => {
    for (let day = from; day < from + days; day++) {
      for (const food of eats(day)) {
        Object.assign(me()!, { carrying: { kind: food, count: 1 }, hunger: { value: 30, level: 1 } });
        t.input('eat', { playerId: 'p:1', food });
        t.pass(5_000);
      }
      for (let hour = 0; hour < 24; hour++) {
        Object.assign(me()!, { energy: { value: 90, level: 0 }, hunger: { value: 90, level: 0 } });
        t.pass(HOUR);
        // Outside a hard winter they come back at once, as good as new.
        died = t.events('died')[0];
        if (died) return day + 1;
      }
    }
    return undefined;
  };
  return { ...t, me, live, death: () => died! };
}

test('each food carries what the design gives it, a meal what goes into it, and a treat nothing (criteria 1, 3, 18)', () => {
  for (const [kind, carried] of Object.entries(EATS)) expect([kind, [...carriedBy(kind)!].sort()]).toEqual([kind, [...carried].sort()]);
  for (const [makes, { takes }] of Object.entries(RECIPES)) {
    if (!FOODS[makes]) continue;
    const into = new Set(Object.keys(takes).flatMap((kind) => [...(carriedBy(kind) ?? [])]));
    expect([makes, [...carriedBy(makes)!].sort()]).toEqual([makes, [...into].sort()]);
  }
  for (const food of Object.keys(FOODS)) expect([food, carriedBy(food)?.length !== undefined, carriedBy(food)!.length === 0]).toEqual([food, true, isTreat(food)]);
  for (const kind of Object.keys(STACK_KINDS).filter(isTreat).filter((kind) => kind !== 'wrapped gift')) expect(nutrientsText(carriedBy(kind)!)).toBe('no nutrients');
});

test('everyone begins covered for all four, and a meal covers what it carries for two days (criteria 2, 4, 5)', () => {
  const t = living(() => []);
  t.pass(1);
  expect(nutritionTold(t.me()!.body!.covered!).text).toBe('You have had enough carbs, protein, fibre and vitamins lately.');
  expect(t.me()!.mood!.feelings.map((f) => f.kind)).not.toContain('ill');
  t.live(1);
  expect([have(t.me()!.body), t.me()!.mood!.feelings.map((f) => f.kind)]).toEqual([[], expect.arrayContaining(['wellFed'])]);
  t.live(1);
  t.pass(HOUR);
  expect(have(t.me()!.body)).toEqual(['bad stomach', 'exhaustion', 'scurvy', 'wasting']);
  expect(t.me()!.mood!.feelings.map((f) => f.kind)).not.toContain('wellFed');
  Object.assign(t.me()!, { carrying: { kind: 'baked potato', count: 1 }, hunger: { value: 30, level: 1 } });
  t.input('eat', { playerId: 'p:1', food: 'baked potato' });
  t.pass(DAY_MS);
  expect(have(t.me()!.body)).toEqual(['bad stomach', 'scurvy', 'wasting']);
  expect(nutritionTold(t.me()!.body!.covered!)).toEqual({
    nutrients: [{ nutrient: 'carbs', covered: true }, ...['protein', 'fibre', 'vitamins'].map((nutrient) => ({ nutrient, covered: false, without: 'for 1 day' }))],
    text: 'You have had enough carbs lately. No protein for 1 day. No fibre for 1 day. No vitamins for 1 day.',
  });
});

test('potatoes alone kill within a winter of 14 days, and all four every other day keep one well (criterion 13)', () => {
  const died = living(() => ['baked potato', 'baked potato']).live(14);
  expect(died).toBe(11);
  const fed = living((day) => (day % 2 ? [] : ['bean hotpot']));
  for (let day = 0; day < 14; day++) {
    expect(fed.live(1, day)).toBeUndefined();
    expect([day, have(fed.me()!.body)]).toEqual([day, []]);
  }
  // Two that anyone can put by before it, with potatoes, do as well with no cook.
  const putBy = living((day) => ['baked potato', ...(day % 2 ? ['pickled cabbage'] : ['cooked fish'])]);
  expect(putBy.live(14)).toBeUndefined();
  expect(have(putBy.me()!.body)).toEqual([]);
});

test('each worsens a stage every two or three days, and goes at the same speed however ill (criteria 6, 7)', () => {
  const t = living(() => ['cooked fish', 'baked potato']);
  t.live(2);
  const at = () => t.me()!.body!.conditions.find((c) => c.kind === 'bad stomach')!;
  const before = at()?.severity ?? 0;
  t.live(1, 2);
  expect(at().severity - before).toBeCloseTo(12, 0);
  const dying = living(() => ['bean hotpot'], { body: { ...well(), conditions: [conditionAt('scurvy', 95), conditionAt('wasting', 95)] } });
  const scurvy = () => dying.me()!.body!.conditions.find((c) => c.kind === 'scurvy')!.severity;
  dying.live(1);
  expect(scurvy()).toBeCloseTo(83, 0);
  dying.live(1, 1);
  expect(scurvy()).toBeCloseTo(71, 0);
});

test('what each does to them: none of exhaustion and a bad stomach kills, and wasting and scurvy do (criteria 8 to 12)', () => {
  const at = (kind: ConditionKind, severity: number) => ({ body: { conditions: [conditionAt(kind, severity)] } });
  const worst = (kind: ConditionKind) => living(() => ['potato'].slice(1), { body: { ...well(), covered: { carbs: 1e12, protein: 1e12, fibre: 1e12, vitamins: 1e12, ...({ exhaustion: { carbs: -1 }, wasting: { protein: -1 }, 'bad stomach': { fibre: -1 }, scurvy: { vitamins: -1 } } as Record<string, object>)[kind] }, conditions: [conditionAt(kind, 99)] } });
  expect(worst('exhaustion').live(3)).toBeUndefined();
  expect(worst('bad stomach').live(3)).toBeUndefined();
  expect(worst('wasting').live(3)).toBe(1);
  expect(worst('scurvy').live(3)).toBe(1);
  // A meal fills them less, and less again.
  expect([0, 20, 60, 99].map((severity) => digests(at('bad stomach', severity)))).toEqual([expect.any(Number), expect.any(Number), expect.any(Number), 0.5]);
  expect(digests({})).toBe(1);
  // They carry less.
  const carries = [1, 30, 60, 99].map((severity) => armsHold(at('wasting', severity), 'wheat'));
  expect(carries).toEqual([...carries].sort((a, b) => b - a));
  expect([carries[0], carries[3]]).toEqual([25, 6]);
  for (const kind of ['exhaustion', 'wasting'] as const) expect(isTooWeak(at(kind, 99))).toBe(true);
  const moved = functionsOf({ body: { conditions: [conditionAt('scurvy', 99), conditionAt('bad stomach', 99)] } });
  for (const f of ['circulation', 'digestion', 'healing'] as const) expect(moved[f]).toBeLessThan(100);
});

test('it counts from the start of a chapter alone (criteria 4, 22)', () => {
  const old = living(() => [], { nutrition: false, body: freshBody() });
  old.live(5);
  expect(old.me()!.body).toEqual(freshBody());
  old.input('endChapter');
  old.input('startChapter');
  expect(old.me()!.body!.covered).toEqual(well().covered);
  // Who was ill of it as another begins is not any more, and is still as cold as they were.
  const ill = living(() => [], { body: { ...well(), conditions: [conditionAt('scurvy', 60), conditionAt('hypothermia', 20)] } });
  ill.input('endChapter');
  ill.input('startChapter');
  expect(have(ill.me()!.body)).toEqual(['hypothermia']);
});

test('no meal lifts anyone by more than 10, and being well fed lifts them by 10 (criteria 20, 21)', () => {
  for (const { feeling } of Object.values(FOODS)) if (feeling) expect(FEELINGS[feeling].strength).toBeLessThanOrEqual(10);
  expect(FEELINGS.wellFed.strength).toBe(10);
});

test('dying of it is told by its cause', () => {
  const t = living(() => ['baked potato'], { body: { ...well(), conditions: [conditionAt('scurvy', 99)], covered: { ...well().covered!, vitamins: -1 } } });
  t.live(2);
  const text = tellEvent(1, { at: 0, data: t.death().data } as any, 'p:1', (playerId) => ({ playerId, name: 'Bo' }), 0, { bandsOnly: true, contract: CARE_CONTRACT } as any).text;
  expect(text).toMatch(/scurvy/);
});

test('Gideon brings salt in a chapter in which food counts, and sells anyone as much as they can carry (criterion 17)', () => {
  expect(waresFor(4, []).some(({ kind }) => kind === 'salt')).toBe(false);
  const wares = waresFor(4, [], true);
  expect(wares.find(({ kind }) => kind === 'salt')).toMatchObject({ price: 1, left: 200 });
  const world = { merchant: { chapter: 5, been: [], prices: [], visit: { state: 'selling', at: { x: 9, y: 5 }, way: [[9, 5]], walked: 0, walkedFor: 0, wares, flute: { left: 0, seed: 1 } } }, chapterNow: { state: 'running', ...RUNNING } } as any;
  const who = (coins: number, more = {}) => ({ id: 'p:1', human: 'human p:1', position: { x: 9, y: 6 }, coins, ...more }) as any;
  const plan = (buyer: any, count: number) => planBuyTreat({ world } as any, buyer, 'salt', undefined as any, count);
  expect(plan(who(30), 25)).toMatchObject({ ok: true, count: 25, price: 1, left: 175 });
  expect(plan(who(30), 26)).toMatchObject({ ok: false, reason: 'tooMany', there: 25, holds: true });
  expect(plan(who(3), 4)).toMatchObject({ ok: false, reason: 'coins' });
  expect(plan(who(30, { carrying: { kind: 'salt', count: 20 } }), 5)).toMatchObject({ ok: true, count: 5 });
});
