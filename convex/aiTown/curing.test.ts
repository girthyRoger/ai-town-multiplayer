// What salt keeps (town-0jt.7): the two barrels, what goes into them and what is ready a day later; and how much food a house holds.
import { CURES, CURES_IN, CURING_HOLDS, PICKLING_BARREL, SALTING_BARREL } from './curing';
import { BUILDS } from './builds';
import { coinsTown } from './coinsTown.forTests';
import { goodsHeld, heldIn } from './containers';
import { planSwap } from './belongings';
import { LOTS, person, placedTown } from './placedTown.forTests';
import { FOODS } from './foods';
import { RECIPES } from './recipeTable';
import { STACK_KINDS, stackLimit } from './stacks';
import { Stores, planDeposit, setStored, storeRoom, storeView } from './stores';

const AT = [9, 4];
const [lot] = LOTS;
const barrel = (kind: string, owner = 'human p:1') => ({ id: 'b:1', kind, x: AT[0], y: AT[1], owner: { character: owner, name: 'Ada' } }) as any;
const told = (t: ReturnType<typeof coinsTown>) => t.game.world.things.get('b:1');
/** Two beside a barrel, the first its owner. */
function beside(kind: string) {
  const t = coinsTown([{ id: 'p:1', position: { x: 9, y: 5 } }, { id: 'p:2', position: { x: 10, y: 4 } }], { placed: [barrel(kind)] });
  const put = (playerId: string, goods: string, count: number) => {
    t.p(playerId).carrying = { kind: goods, count };
    return t.attempt('put', { playerId, thingId: 'b:1' });
  };
  const grab = (playerId: string, goods: string) => {
    delete t.p(playerId).carrying;
    return t.attempt('grab', { playerId, from: 'b:1', kind: goods });
  };
  const held = (goods: string) => heldIn(t.game.world.things, 'b:1', goods);
  return { ...t, put, grab, held };
}

test('each barrel is built of planks with bare hands, by anyone (criterion 1)', () => {
  for (const kind of [SALTING_BARREL, PICKLING_BARREL]) {
    expect([Object.keys(BUILDS[kind].takes), BUILDS[kind].tool]).toEqual([['plank'], undefined]);
    const t = placedTown([person('p:1', lot.x - 1, lot.y, { carrying: { kind: 'plank', count: 4 } })]);
    t.input('work', { playerId: 'p:1', site: { kind, ...lot } });
    t.pass(100);
    expect([[...t.game.world.placed.values()], t.p('p:1').carrying]).toEqual([[expect.objectContaining({ kind, owner: expect.objectContaining({ character: 'human p:1' }) })], { kind: 'plank', count: 1 }]);
    expect([...t.game.world.placed.values()][0].site).toBeUndefined();
  }
});

test('fish and salt make salted fish in a day, whichever goes in first, and it never spoils (criterion 2)', () => {
  const t = beside(SALTING_BARREL);
  expect(t.put('p:1', 'gutted fish', 5)).toBe('done');
  t.pass(CURES_IN);
  // With no salt nothing comes of it.
  expect([t.held('gutted fish') > 0, t.held('salted fish'), told(t)?.curing]).toEqual([true, 0, undefined]);
  expect(t.put('p:1', 'salt', 3)).toBe('done');
  expect([t.held('gutted fish'), t.held('salt'), told(t)?.curing]).toEqual([2, 0, [{ makes: 'salted fish', count: 3, left: CURES_IN }]]);
  t.pass(CURES_IN / 2);
  expect(t.held('salted fish')).toBe(0);
  t.pass(CURES_IN / 2);
  expect([t.held('salted fish'), told(t)?.curing]).toEqual([3, undefined]);
  t.pass(30 * CURES_IN);
  expect([t.held('salted fish'), t.held('gutted fish')]).toEqual([3, 0]);
  expect(STACK_KINDS['salted fish'].keepsMs).toBeUndefined();
});

test('whose fish it was takes it out again, and the owner of the barrel all of it', () => {
  const t = beside(SALTING_BARREL);
  t.put('p:2', 'gutted fish', 4);
  t.put('p:2', 'salt', 4);
  t.pass(CURES_IN);
  expect([t.grab('p:2', 'salted fish'), t.p('p:2').carrying]).toEqual(['done', { kind: 'salted fish', count: 4 }]);
  t.put('p:1', 'salted fish', 4);
  expect(t.grab('p:2', 'salted fish')).not.toBe('done');
  expect(t.grab('p:1', 'salted fish')).toBe('done');
});

test('cabbage and salt make pickled cabbage, eaten as it is; salted fish is cooked first, by anyone (criteria 3, 4)', () => {
  const t = beside(PICKLING_BARREL);
  t.put('p:1', 'salt', 2);
  t.put('p:1', 'cabbage', 2);
  t.pass(CURES_IN);
  expect(t.held('pickled cabbage')).toBe(2);
  expect([!!FOODS['pickled cabbage'], !!FOODS['salted fish'], RECIPES['cooked fish'].accepts]).toEqual([true, false, { 'raw fish': expect.arrayContaining(['salted fish']) }]);
  expect(Object.keys(CURES)).toEqual(['salted fish', 'pickled cabbage']);
});

test('a barrel holds 25 of its own food, in salt or not, takes nothing else, and is not lost with what is in salt (criterion 5)', () => {
  const t = beside(SALTING_BARREL);
  for (let i = 0; i < 6; i++) {
    t.put('p:1', 'gutted fish', 10);
    t.put('p:1', 'salt', 25);
  }
  const all = goodsHeld(t.game.world.things, { id: 'b:1', kind: SALTING_BARREL });
  expect(all.filter((g) => g.kind !== 'salt').reduce((sum, g) => sum + g.count, 0)).toBe(CURING_HOLDS);
  expect(t.put('p:1', 'cabbage', 1)).not.toBe('done');
  t.pass(CURES_IN);
  expect(t.held('salted fish')).toBe(CURING_HOLDS);
});

describe('what a house holds (criteria 5, 6)', () => {
  const house = { id: 'house:1', kind: 'house', x: 1, y: 1, owner: { character: 'human p:1', name: 'Ada' } } as any;
  const chest = (id: string, area?: string) => [id, { id, kind: 'chest', x: 2, y: 2, ...(area ? { area } : {}) }] as [string, any];
  const placed = new Map([[house.id, house], ['bakery:1', { ...house, id: 'bakery:1', kind: 'bakery' }], chest('chest:1', 'house:1'), chest('chest:2', 'house:1'), chest('chest:3', 'bakery:1')]) as any;
  const run = (nutrition: boolean) => ({ state: 'running' as const, id: 1, firstDay: 1, days: 168, ...(nutrition ? { nutrition: true as const } : {}) });
  const who = (kind: string, count: number) => ({ id: 'p:1', human: 'human p:1', position: { x: 2, y: 3 }, carrying: { kind, count } }) as any;
  const at = (nutrition = true) => ({ placed, stores: new Map() as Stores, chapterNow: run(nutrition) });

  test('one stack of each food in all its chests, and of anything else as much as one likes', () => {
    const town = at();
    setStored(town.stores, 'chest:1', 'human p:1', 'salted fish', { kind: 'salted fish', count: 3 });
    const plan = (store: string, kind: string, count: number, where = town) => planDeposit([store], where.stores, who(kind, count), undefined, where);
    expect(plan('chest:2', 'salted fish', 5)).toMatchObject({ ok: true, put: stackLimit('salted fish') - 3 });
    expect(plan('chest:2', 'plank', 5)).toMatchObject({ ok: true, put: 5 });
    setStored(town.stores, 'chest:1', 'human p:1', 'bread', { kind: 'bread', count: 5 });
    expect(plan('chest:2', 'bread', 1)).toMatchObject({ ok: false, reason: 'full', house: true, holds: 5 });
    // Over a bakery, in the town's own chest and in an older chapter there is no such limit.
    expect(plan('chest:3', 'bread', 5)).toMatchObject({ ok: true, put: 5 });
    expect(storeRoom({ ...town }, 'chest', 'human p:1', 'bread')).toBe(15);
    expect(plan('chest:2', 'bread', 5, { ...at(false), stores: town.stores })).toMatchObject({ ok: true, put: 5 });
  });

  test('what it holds is told of what is there, and a trade fills no more than that', () => {
    const town = at();
    setStored(town.stores, 'chest:1', 'human p:1', 'bread', { kind: 'bread', count: 4 });
    expect(storeView(town.stores, 'chest:1', 'human p:1', '0.4.38', town)).toEqual([expect.objectContaining({ kind: 'bread', count: 4, holds: 5, carries: 'carbs and fibre' })]);
    const keeping = { ...town, placed: new Map([...placed].filter(([id]) => id !== 'chest:3')) as any };
    const swap = (count: number) => planSwap({ ...keeping, placed: new Map([...keeping.placed].map(([id, p]: any) => [id, { ...p, owner: house.owner }])) as any }, who('wood', 1), undefined, [{ kind: 'bread', count }]);
    // One more at home, and what the town's own chest holds.
    expect(swap(16)).toBeDefined();
    expect(swap(17)).toBeUndefined();
  });
});
