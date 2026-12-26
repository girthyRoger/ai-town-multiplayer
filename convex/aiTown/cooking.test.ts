// Cooking fish at a lit fire pit, and cooked fish (town-8lk.4): the rules, and what the engine does with them. What the
// player API answers and shows is in convex/town.test.ts, and the engine and the API's replay agreeing in
// convex/commands.test.ts.
import { BUYERS } from './buyers';
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { COOK_MS } from './crafting';
import { FIRE_PIT } from './fires';
import { FEELINGS } from './mood';
import { COOKED_FISH, RAW_FISH, aged, freshness, stackLimit, tradeable } from './stacks';
import { storeHolds } from './stores';
import { EAT_BREAD_MS } from './things';

const PIT = { id: 'fire-pit:1', kind: FIRE_PIT, cells: [[10, 6]] };
const raw = (count: number, more: object = {}) => ({ carrying: { kind: RAW_FISH, count, ...more } });
type Players = Parameters<typeof coinsTown>[0];
/** p:1 at (9, 5) and p:2 at (10, 5) next to the pit, with this much game time of fire in it. */
function camp(players: Players = [{ id: 'p:1', ...raw(3) }], burnsFor = DAY_MS, world: object = {}) {
  const t = coinsTown(players, { things: [PIT], world: { things: burnsFor ? [{ id: PIT.id, burnsFor }] : [], ...world } });
  t.events();
  const cook = (id = 'p:1') => t.attempt('cook', { playerId: id });
  const onFire = (id = 'p:1') => (t.p(id).crafting as { raw?: { count: number } } | undefined)?.raw?.count;
  const lie = () => [...t.game.world.stacks.values()].map(({ kind, count, x, y }) => ({ kind, count, x, y }));
  const told = () => t.events('cooked').map((e) => e.data);
  return { ...t, cook, onFire, lie, told };
}
const cooked = (count: number) => ({ kind: COOKED_FISH, count });

test('town-8lk.4, criterion 9: all the raw fish carried is cooked, one a real minute, into the arms', () => {
  const t = camp();
  expect(COOK_MS).toBe(60_000);
  expect(t.cook()).toBe('done');
  // On the fire from the start, as the arms hold one kind of thing.
  expect([t.p('p:1').carrying, t.onFire(), t.p('p:1').commitment?.kind]).toEqual([undefined, 3, 'cook']);
  t.pass(COOK_MS - 1);
  expect(t.p('p:1').carrying).toBeUndefined();
  t.pass(1);
  expect([t.p('p:1').carrying, t.onFire()]).toEqual([cooked(1), 2]);
  expect(t.told()).toEqual([]);
  t.pass(2 * COOK_MS);
  expect([t.p('p:1').carrying, t.p('p:1').crafting, t.p('p:1').commitment]).toMatchObject([cooked(3), undefined, undefined]);
  expect(t.events().map((e) => e.data).filter((d) => ['cooked', 'fishCooked'].includes(d.kind))).toEqual([
    { kind: 'fishCooked', playerId: 'p:1', character: 'human p:1', pit: PIT.id, count: 2, day: 1 },
    { kind: 'cooked', playerId: 'p:1', count: 3, reason: 'done' },
  ]);
});

test('town-8lk.4, criterion 9: only at a pit, and only a lit one, with raw fish in the arms', () => {
  expect(camp(undefined, 0).cook()).toBe("Can't cook: fireOut");
  expect(camp([{ id: 'p:1', ...raw(1), position: { x: 5, y: 5 } }]).cook()).toBe("Can't cook: none");
  expect(camp([{ id: 'p:1' }]).cook()).toBe("Can't cook: notCarried");
  expect(camp([{ id: 'p:1', carrying: cooked(2) }]).cook()).toBe("Can't cook: notCarried");
  const t = camp();
  t.cook();
  expect(t.cook()).toBe('Already cooking');
});

test('town-8lk.3, criterion 8: several cook at one pit at once, each their own', () => {
  const t = camp([{ id: 'p:1', ...raw(2) }, { id: 'p:2', ...raw(1) }]);
  expect([t.cook('p:1'), t.cook('p:2')]).toEqual(['done', 'done']);
  t.pass(COOK_MS);
  expect([t.p('p:1').carrying, t.p('p:2').carrying, t.onFire('p:1'), t.p('p:2').crafting]).toEqual([cooked(1), cooked(1), 1, undefined]);
});

test('town-8lk.4, criterion 9: stopped midway, what is cooked is kept and the rest is raw still, as old as it was', () => {
  // None cooked yet: all of it in the arms again.
  const none = camp([{ id: 'p:1', ...raw(3, { age: 5000 }) }]);
  none.cook();
  none.pass(COOK_MS / 2);
  none.input('moveTo', { playerId: 'p:1', destination: null });
  expect([none.p('p:1').carrying, none.lie()]).toEqual([{ kind: RAW_FISH, count: 3, age: 5000 }, []]);
  expect(none.told()).toEqual([{ kind: 'cooked', playerId: 'p:1', count: 0, reason: 'stopped', held: 3 }]);
  // Some: the arms hold the cooked, and the raw lies where they are.
  const some = camp([{ id: 'p:1', ...raw(3) }]);
  some.cook();
  some.pass(COOK_MS + 1000);
  some.input('moveTo', { playerId: 'p:1', destination: null });
  expect([some.p('p:1').carrying, some.lie()]).toEqual([cooked(1), [{ kind: RAW_FISH, count: 2, x: 9, y: 5 }]]);
  expect(some.told()).toEqual([{ kind: 'cooked', playerId: 'p:1', count: 1, reason: 'stopped', lies: 2 }]);
});

test('town-8lk.4: the fire going out ends it, and so does a pit that is gone; nothing is lost', () => {
  const t = camp([{ id: 'p:1', ...raw(3) }], COOK_MS + 5000);
  t.cook();
  for (let i = 0; i < 70; i++) t.pass(1000);
  expect(t.told()).toEqual([{ kind: 'cooked', playerId: 'p:1', count: 1, reason: 'fireOut', lies: 2 }]);
  expect([t.p('p:1').carrying, t.lie()]).toMatchObject([cooked(1), [{ kind: RAW_FISH, count: 2, x: 9, y: 5 }]]);
});

test('town-8lk.4: whatever else ends it, all the fish is there afterwards', () => {
  const all = (t: ReturnType<typeof camp>) => {
    const counts = new Map<string, number>();
    for (const s of [...t.lie(), ...[...t.game.world.players.values()].flatMap((p) => (p.carrying ? [p.carrying] : []))]) counts.set(s.kind, (counts.get(s.kind) ?? 0) + s.count);
    return Object.fromEntries(counts);
  };
  const ways: Array<[string, (t: ReturnType<typeof camp>) => void]> = [
    ['walking off', (t) => t.input('moveTo', { playerId: 'p:1', destination: { x: 3, y: 3 } })],
    ['asleep', (t) => (t.input('sleep', { playerId: 'p:1' }), undefined)],
    ['leaving', (t) => t.input('leave', { playerId: 'p:1' })],
    ['other goods in the arms', (t) => ((t.p('p:1').carrying = undefined), t.game.world.stacks.set('stack:9,5', { id: 'stack:9,5', kind: COOKED_FISH, count: 1, x: 9, y: 5 }), (t.p('p:1').carrying = { kind: 'wheat', count: 2 }))],
  ];
  for (const [, end] of ways) {
    const t = camp([{ id: 'p:1', ...raw(4), energy: { value: 5, level: 2 } }]);
    t.cook();
    t.pass(COOK_MS);
    end(t);
    t.pass(1000);
    expect(t.game.world.players.get('p:1' as any)?.crafting).toBeUndefined();
    expect(all(t)).toMatchObject({ [RAW_FISH]: 3, [COOKED_FISH]: 1 });
  }
});

test('town-8lk.4, criterion 10: eating one, carried or lying in reach, fills hunger and gives a good feeling', () => {
  const hungry = { hunger: { value: 20, level: 2 }, mood: { feelings: [], level: 2 } };
  const t = camp([{ id: 'p:1', ...hungry, carrying: cooked(2) }]);
  t.input('eat', { playerId: 'p:1', food: COOKED_FISH, label: COOKED_FISH });
  t.pass(EAT_BREAD_MS);
  expect([t.p('p:1').hunger?.value, t.p('p:1').carrying]).toMatchObject([100, cooked(1)]);
  expect(t.p('p:1').mood?.feelings).toEqual([{ kind: 'ateCookedFish', left: DAY_MS / 4 }]);
  expect(t.events('ateCookedFish', 'ateBread').map((e) => e.data)).toMatchObject([{ kind: 'ateCookedFish', playerId: 'p:1', reason: 'full', mood: 'ateCookedFish' }]);
  // As strong as a good talk, for as long as a bread's.
  expect([FEELINGS.ateCookedFish.strength, FEELINGS.ateCookedFish.lastsMs]).toEqual([FEELINGS.goodTalk.strength, FEELINGS.ateBread.lastsMs]);

  // A stale one on the ground, as with bread: a meal all the same.
  const g = camp([{ id: 'p:1', ...hungry }], 0, { stacks: [{ id: 'stack:9,5', kind: COOKED_FISH, count: 1, x: 9, y: 5, age: 3.5 * DAY_MS }] });
  g.input('eat', { playerId: 'p:1', food: COOKED_FISH });
  g.pass(EAT_BREAD_MS);
  expect([g.p('p:1').hunger?.value, g.lie(), g.p('p:1').mood?.feelings.length]).toEqual([100, [], 1]);
  expect(g.attempt('eat', { playerId: 'p:1', food: RAW_FISH })).toBe('raw fish is no food');
});

test('town-8lk.4, criterion 10: cut short, it is untouched', () => {
  const t = camp([{ id: 'p:1', hunger: { value: 20, level: 2 }, carrying: cooked(1) }]);
  t.input('eat', { playerId: 'p:1', food: COOKED_FISH });
  t.pass(EAT_BREAD_MS / 2);
  t.input('moveTo', { playerId: 'p:1', destination: null });
  expect(t.p('p:1').carrying).toMatchObject(cooked(1));
  expect(t.events('ateCookedFish').map((e) => e.data)).toMatchObject([{ reason: 'stopped' }]);
});

test('town-8lk.4, criterion 11: goods as raw fish is; it keeps two town days outdoors and four in a room (town-eno.9 criterion 11); the stand does not buy it', () => {
  expect([stackLimit(COOKED_FISH), storeHolds('chest', COOKED_FISH), tradeable(COOKED_FISH)]).toEqual([5, 15, true]);
  const fish = cooked(1);
  expect(aged(fish, 2 * DAY_MS - 1, false)).toBeDefined();
  expect(aged(fish, 2 * DAY_MS, false)).toBeUndefined();
  expect(aged(fish, 4 * DAY_MS - 1, true)).toBeDefined();
  expect(aged(fish, 4 * DAY_MS, true)).toBeUndefined();
  expect(freshness(aged(fish, 1.5 * DAY_MS, false)!)).toBe('stale');
  expect(Object.values(BUYERS).some(({ buys }) => COOKED_FISH in buys)).toBe(false);
  // Fresh off the fire, however old the raw fish was.
  const t = camp([{ id: 'p:1', ...raw(1, { age: DAY_MS }) }]);
  t.cook();
  t.pass(COOK_MS);
  expect(t.p('p:1').carrying).toEqual(cooked(1));
});

test('a world saved while someone cooks goes on from there', () => {
  const t = camp();
  t.cook();
  t.pass(COOK_MS);
  const [saved] = t.game.world.serialize().players;
  expect(saved.crafting).toEqual({ doing: 'cooking', thingId: PIT.id, left: COOK_MS, done: 1, raw: { count: 2 } });
});
