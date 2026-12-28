// Who put down what (town-3fb.10): the shares kept, and what the engine records in the town's own log
// from them. The other kinds in the log, and the report, are in convex/town.test.ts.
import { coinsTown, feesPaid, makeMap } from './coinsTown.forTests';
import { DAY_MS } from './clock';
import { applyMapRefresh } from './mapRefresh';
import { PutBy, forgetPut, notePut, noteTaken } from './putBy';
import { STAND } from './buyers';

const [A, B, C] = ['human p:1', 'human p:2', 'human p:3'];
const wheat = (count: number) => ({ kind: 'wheat', count });
const log = (t: ReturnType<typeof coinsTown>, ...kinds: string[]) => {
  const events = t.events(...kinds);
  expect(events.filter((e) => e.to.length)).toEqual([]);
  return events.map((e) => e.data as any);
};

describe('whose it is', () => {
  test('the taker is given their own first, then what was put there first; what is left stays in order', () => {
    const by: PutBy = new Map();
    notePut(by, 's', 'wheat', 0, [{ character: A, count: 3 }]);
    notePut(by, 's', 'wheat', 3, [{ character: B, count: 4 }]);
    notePut(by, 's', 'wheat', 7, [{ character: C, count: 2 }]);
    expect(noteTaken(by, 's', 'wheat', 9, 3, C)).toEqual([{ character: C, count: 2 }, { character: A, count: 1 }]);
    expect(noteTaken(by, 's', 'wheat', 6, 5, C)).toEqual([{ character: A, count: 2 }, { character: B, count: 3 }]);
    expect(noteTaken(by, 's', 'wheat', 1, 1)).toEqual([{ character: B, count: 1 }]);
    expect(by.size).toBe(0);
  });

  test('it agrees with how many there are: more are of nobody known, fewer are the later ones, none is a fresh start', () => {
    const by: PutBy = new Map();
    notePut(by, 's', 'bread', 0, [{ character: A, count: 3 }]);
    expect(noteTaken(by, 's', 'bread', 5, 3, B)).toEqual([{ count: 2 }, { character: A, count: 1 }]);
    // The rest spoiled, and Bo's took their place.
    notePut(by, 's', 'bread', 0, [{ character: B, count: 2 }]);
    expect(noteTaken(by, 's', 'bread', 2, 1, A)).toEqual([{ character: B, count: 1 }]);
    forgetPut(by, 's');
    expect(noteTaken(by, 's', 'bread', 1, 1, A)).toEqual([{ count: 1 }]);
  });
});

describe('taking back what one put in', () => {
  const OVEN = { id: 'oven:1', kind: 'oven', cells: [[9, 6]] };
  const town = (players: Parameters<typeof coinsTown>[0]) => coinsTown(players, { things: [OVEN], world: { rents: feesPaid([A, B]) } });
  const grab = (t: ReturnType<typeof coinsTown>, playerId: string, more: object = {}) => t.input('grab', { playerId, kind: 'cooked fish', from: 'oven:1', ...more });
  const fish = (count: number, age: number) => ({ kind: 'cooked fish', count, age });

  test('food goes on ageing in there, all of it together as on the ground, and is as old as that when it is taken out; another\'s stays there', () => {
    const t = town([{ id: 'p:1', carrying: fish(2, 90_000) }, { id: 'p:2', carrying: fish(3, 5000) }]);
    t.input('put', { playerId: 'p:1', into: 'oven' });
    t.input('put', { playerId: 'p:2', into: 'oven' });
    t.p('p:1').carrying = fish(2, 30_000);
    t.input('put', { playerId: 'p:1', into: 'oven' });
    // Five of 90, 90, 5, 5 and 5 thousand, and two of 30 with them.
    const mean = (2 * 90_000 + 3 * 5000 + 2 * 30_000) / 7;
    grab(t, 'p:1');
    expect(t.p('p:1').carrying).toEqual({ ...fish(4, 0), age: expect.closeTo(mean) });
    expect(() => grab(t, 'p:1')).toThrow();
    t.game.world.tickThings(1000);
    grab(t, 'p:2', { count: 1 });
    // Out in the town, where it keeps half as long.
    expect(t.p('p:2').carrying).toEqual({ ...fish(1, 0), age: expect.closeTo(mean + 2000) });
    expect(t.game.world.serialize().putBy).toEqual([{ id: 'oven:1', what: 'cooked fish', shares: [{ character: B, count: 2 }] }]);
  });

  test('what has been used is gone, their own first for whoever used it, and only the rest is theirs', () => {
    const t = town([{ id: 'p:1', carrying: wheat(1) }, { id: 'p:2' }]);
    const { world } = t.game;
    world.things.set('oven:1', { id: 'oven:1', holds: [{ kind: 'cooked fish', count: 2 }] });
    notePut(world.putBy, 'oven:1', 'cooked fish', 0, [{ character: A, count: 4 }, { character: B, count: 1 }]);
    delete t.p('p:1').carrying;
    grab(t, 'p:1');
    expect(t.p('p:1').carrying).toEqual({ kind: 'cooked fish', count: 1 });
    expect(world.things.get('oven:1')!.holds).toEqual([{ kind: 'cooked fish', count: 1 }]);
  });
});

describe('in the engine', () => {
  test('one who falls asleep or leaves has put down what they carried; water, tipped out, is nobody\'s', () => {
    const t = coinsTown([
      { id: 'p:1', carrying: wheat(4), energy: { value: 5, level: 2 } },
      { id: 'p:2', carrying: wheat(3) },
      { id: 'p:3', carrying: { kind: 'water', count: 2 } },
    ]);
    t.input('sleep', { playerId: 'p:1' });
    t.input('drop', { playerId: 'p:3' });
    expect(log(t, 'putDown')).toEqual([{ kind: 'putDown', playerId: 'p:1', character: A, day: 1, what: 'wheat', count: 4, unasked: true }]);
    t.input('leave', { playerId: 'p:2' });
    expect(log(t, 'putDown')).toMatchObject([{ character: B, count: 3, unasked: true }]);
    t.input('grab', { playerId: 'p:3', kind: 'wheat' });
    expect(log(t, 'pickedUp')).toMatchObject([{ character: C, count: 3, from: [{ character: B, count: 3 }] }]);
    // Kept only while the stack is there.
    expect(t.game.world.serialize().putBy).toEqual([{ id: 'stack:9,5', what: 'wheat', shares: [{ character: A, count: 4 }] }]);
  });

  test('a bread eaten off the ground is taken from who put it there', () => {
    const t = coinsTown([{ id: 'p:1', carrying: { kind: 'bread', count: 2 } }, { id: 'p:2', hunger: { value: 40, level: 1 } }]);
    t.input('drop', { playerId: 'p:1' });
    t.input('eat', { playerId: 'p:2' });
    for (let i = 0; i < 6; i++) t.pass(1000);
    expect(log(t, 'pickedUp')).toMatchObject([{ character: B, what: 'bread', count: 1, eaten: true, from: [{ character: A, count: 1 }] }]);
  });

  test('a stack that a new map moves is still theirs', () => {
    const t = coinsTown([{ id: 'p:1', carrying: wheat(4) }, { id: 'p:2' }]);
    t.input('drop', { playerId: 'p:1' });
    t.p('p:1').position = { x: 9, y: 8 };
    applyMapRefresh(t.game, 2000, makeMap([{ id: 'chest:1', kind: 'chest', cells: [[9, 5]] }]));
    const [stack] = [...t.game.world.stacks.values()];
    expect(stack.id).not.toBe('stack:9,5');
    expect(t.game.world.serialize().putBy).toEqual([{ id: stack.id, what: 'wheat', shares: [{ character: A, count: 4 }] }]);
  });

  test('a sale refused as another got the last of it in between is recorded too', () => {
    const t = coinsTown([{ id: 'p:1', carrying: wheat(20) }, { id: 'p:2', carrying: wheat(5) }], {
      things: [{ id: 'stand:1', kind: STAND, cells: [[10, 4]] }],
      world: { clock: { time: DAY_MS * 1.5 } },
    });
    t.input('sell', { playerId: 'p:1', kind: 'wheat', count: 20 });
    expect(t.attempt('sell', { playerId: 'p:2', kind: 'wheat', count: 5 })).toBe("Can't sell: enough");
    expect(log(t, 'sold', 'saleRefused')).toMatchObject([
      { kind: 'sold', character: A, day: 2, gone: 0.5, left: 0 },
      { kind: 'saleRefused', character: B, day: 2, gone: 0.5, what: 'wheat', count: 5 },
    ]);
  });
});
