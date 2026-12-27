// Stores (town-3fb.4): the rules, and what the engine does with them. What players are told is in
// convex/town.test.ts.
import { chapterDay } from './chapter';
import { DAY_MS } from './clock';
import { coinsTown, makeMap } from './coinsTown.forTests';
import { OWNED_CHEST_HOLDS, STORES, storeHolds } from './stores';
import { STACK_KINDS, stackLimit } from './stacks';
import { World } from './world';

const CHESTS = [{ id: 'chest:1', kind: 'chest', cells: [[9, 4]] as Array<[number, number]> }];
const HOUR = 60 * 60_000;

describe('stores (town-3fb.4)', () => {
  const withChest = (players: Parameters<typeof coinsTown>[0] = [{ id: 'p:1' }, { id: 'p:2' }, { id: 'p:9' }]) => {
    const t = coinsTown(players, { things: CHESTS });
    const items = (id = 'p:1') => t.game.world.stores.get(`chest|human ${id}`)?.items;
    const put = (id: string, item: { kind: string; count: number; age?: number }, count?: number) => {
      t.p(id).carrying = item;
      t.input('deposit', { playerId: id, store: 'chest', ...(count ? { count } : {}) });
    };
    return { ...t, items, put };
  };

  test('one table: the town\'s chest holds three times what the arms do of each kind but water, and one of a character\'s own any number (town-mzt; town-3fb.14 criterion 7; town-3fb.4 criteria 3, 3a; town-8lk.1 criterion 7; town-8lk.2 criterion 4; town-8lk.4 criterion 11)', () => {
    expect(STORES.chest.holds).toMatchObject({ wheat: 75, flour: 75, bread: 15, 'raw fish': 15, 'cooked fish': 15, wood: 45, 'copper axe': 3 });
    for (const kind of Object.keys(STACK_KINDS).filter((k) => k !== 'water')) expect([storeHolds('chest', kind), OWNED_CHEST_HOLDS[kind]]).toEqual([3 * stackLimit(kind), Infinity]);
    expect([storeHolds('chest', 'water'), storeHolds('barrel', 'water'), OWNED_CHEST_HOLDS.water]).toEqual([0, 0, undefined]);
  });

  test('each has their own; a built-in character has none (criteria 2, 7, 19)', () => {
    const t = withChest();
    t.put('p:1', { kind: 'wheat', count: 20 });
    t.p('p:2').position = { x: 8, y: 5 };
    expect(t.attempt('withdraw', { playerId: 'p:2', store: 'chest', kind: 'wheat' })).toBe("Can't withdraw: none");
    t.p('p:9').position = { x: 10, y: 4 };
    t.p('p:9').carrying = { kind: 'wheat', count: 1 };
    expect(t.attempt('deposit', { playerId: 'p:9', store: 'chest' })).not.toBe('done');
    expect(t.items()).toEqual([{ kind: 'wheat', count: 20 }]);
  });

  test('put does not reach a store, nor grab: only what lies on the ground (criterion 5b)', () => {
    const t = withChest();
    t.put('p:1', { kind: 'wheat', count: 20 });
    expect(t.attempt('grab', { playerId: 'p:1', kind: 'wheat' })).toBe("Can't grab: none");
    t.p('p:1').carrying = { kind: 'wheat', count: 1 };
    expect(t.attempt('put', { playerId: 'p:1', into: 'chest' })).toBe("Can't put: wrongKind");
    expect(t.items()).toEqual([{ kind: 'wheat', count: 20 }]);
  });

  test('using it takes no time, ends nothing, and is no event (criteria 6, 15)', () => {
    const t = withChest();
    t.p('p:1').activity = undefined;
    t.p('p:1').eating = { breadLeft: 60_000 };
    t.p('p:1').pathfinding = { destination: { x: 9, y: 9 }, started: 0, state: { kind: 'needsPath' } };
    t.events();
    t.put('p:1', { kind: 'flour', count: 9 });
    t.input('withdraw', { playerId: 'p:1', store: 'chest', kind: 'flour', count: 2 });
    expect([t.p('p:1').eating, !!t.p('p:1').pathfinding, t.p('p:1').carrying]).toEqual([{ breadLeft: 60_000 }, true, { kind: 'flour', count: 2 }]);
    expect(t.events().filter((e) => e.to.length)).toEqual([]);
  });

  test('bread keeps as in a room, its age the average of what is put together, and wheat does not spoil; a save keeps it all (criteria 8, 9; town-8lk.8 criterion 1)', () => {
    const t = withChest();
    t.put('p:1', { kind: 'bread', count: 2, age: HOUR });
    t.put('p:1', { kind: 'bread', count: 1, age: 4 * HOUR });
    t.put('p:1', { kind: 'wheat', count: 5 });
    expect(t.items()).toEqual([{ kind: 'bread', count: 3, age: 2 * HOUR }, { kind: 'wheat', count: 5 }]);
    // Next to a loaf left in the open, as the clock's slowest place does.
    t.p('p:2').inside = 'room';
    t.p('p:2').carrying = { kind: 'bread', count: 1, age: 2 * HOUR };
    t.pass(HOUR);
    expect(t.items()![0].age).toBe(t.p('p:2').carrying!.age);
    const saved = new World(t.game.world.serialize());
    expect(saved.stores).toEqual(t.game.world.stores);
    t.input('leave', { playerId: 'p:1' });
    t.input('refreshMap', { map: makeMap(CHESTS) });
    expect(t.items()).toHaveLength(2);
  });

  test('spoiled bread is gone, and its character is told once, when next in reach and awake (criterion 10)', () => {
    const t = withChest();
    t.input('setStore', { store: 'chest', character: 'human p:1', kind: 'bread', count: 3, age: 23 * DAY_MS });
    t.p('p:1').position = { x: 9, y: 12 };
    t.pass(1000);
    expect([t.items(), t.events('storeSpoiled')]).toEqual([[], []]);
    t.p('p:1').position = { x: 9, y: 5 };
    t.p('p:1').energy = { value: 40 };
    t.p('p:1').sleep = { on: 'ground', since: 0 };
    t.pass(1000);
    expect(t.events('storeSpoiled')).toEqual([]);
    delete t.p('p:1').sleep;
    t.pass(1000);
    expect(t.events('storeSpoiled')).toMatchObject([{ data: { playerId: 'p:1', store: 'chest', what: 'bread', count: 3 }, to: ['p:1'] }]);
    t.pass(1000);
    expect([t.events('storeSpoiled'), t.game.world.serialize().stores]).toEqual([[], undefined]);
  });

  test('a chapter starting leaves stores as they are; starting the town over empties them (town-3fb.1 criterion 5)', () => {
    const t = withChest();
    t.put('p:1', { kind: 'wheat', count: 20 });
    t.input('startChapter');
    expect([chapterDay(t.game.world.chapter, t.game.world.clock)?.day, t.items()]).toEqual([1, [{ kind: 'wheat', count: 20 }]]);
    t.input('startDay', { first: true });
    expect(t.items()).toBeUndefined();
  });
});
