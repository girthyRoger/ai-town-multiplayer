// What comes of baking, pinned (town-8lk.4) before it became a declared command and a row of the recipes: every
// event as it is recorded and as it is told, the rows of the town's own log, and what the engine refuses with. What
// a player is answered is pinned in convex/town.test.ts, "baking, pinned".
import { coinsTown, feesPaid } from './coinsTown.forTests';
import { LOAF_MS } from './crafting';
import { tellEvent } from './eventLog';
import { OVEN_1, readyOven } from './oven.forTests';
import { SERVED_CONTRACTS } from '../contract';

type Players = Parameters<typeof coinsTown>[0];
function bakery(players: Players, held: { flour?: number; water?: number }, putBy?: object) {
  const t = coinsTown(players, { things: [OVEN_1], world: { rents: feesPaid(['human p:1', 'human p:2', 'human p:3']), things: [readyOven(held)], ...(putBy ? { putBy: putBy as any } : {}) } });
  t.events();
  const id = (playerId: string) => ({ playerId, name: playerId });
  return {
    ...t,
    /** What was recorded since the last look: of the log's rows all, and of an event what is told of it too. */
    recorded: () =>
      t.events().map(({ data, to }) => (to.length ? { data, to, told: tellEvent(1, { at: 0, data } as any, to[0], id, 0, { bandsOnly: true, contract: SERVED_CONTRACTS[0] }) } : { data })),
    held: () => {
      const { flour = 0, water = 0 } = t.game.world.things.get(OVEN_1.id) ?? {};
      return { flour, water };
    },
  };
}
// Where bread is told of, once what it is made of ran out.
const BOOK = 'The book "The Hearth and Oven Cookbook" (cooking), at the bookshelf in the public house, tells what to make bread of.';
const told = (data: { count: number; reason: string }, text: string) => {
  const ranOut = ['noFlour', 'noWater', 'neither'].includes(data.reason);
  return {
    data: { kind: 'baked', playerId: 'p:1', ...data, ...(ranOut ? { book: BOOK } : {}) }, to: ['p:1'],
    told: { seq: 1, at: 0, kind: 'baked', ...data, text: ranOut ? `${text} ${BOOK}` : text },
  };
};
const logged = (count: number, flour: object[], water: object[]) => ({ data: { kind: 'loafBaked', playerId: 'p:1', character: 'human p:1', oven: 'oven:1', count, flour, water, day: 1 } });

test('baking, pinned: each loaf in the log, with whose flour and water it was, and the end told to the baker (town-8lk.4)', () => {
  const t = bakery([{ id: 'p:1' }, { id: 'p:2' }], { flour: 3, water: 2 }, [
    { id: 'oven:1', what: 'flour', shares: [{ character: 'human p:2', count: 1 }, { character: 'human p:1', count: 2 }] },
    { id: 'oven:1', what: 'water', shares: [{ character: 'human p:2', count: 2 }] },
  ]);
  t.input('bake', { playerId: 'p:1', because: 'supper' });
  expect(t.p('p:1')).toMatchObject({ crafting: { doing: 'baking', thingId: 'oven:1', left: LOAF_MS, done: 0 }, commitment: { kind: 'bake', since: 1000, because: 'supper' } });
  t.pass(LOAF_MS - 1);
  expect([t.recorded(), t.p('p:1').carrying, t.held()]).toEqual([[], undefined, { flour: 3, water: 2 }]);
  t.pass(1);
  expect(t.recorded()).toEqual([logged(1, [{ character: 'human p:1', count: 1 }], [{ character: 'human p:2', count: 1 }])]);
  expect([t.p('p:1').carrying, t.held()]).toEqual([{ kind: 'bread', count: 1 }, { flour: 2, water: 1 }]);
  t.pass(LOAF_MS);
  expect(t.recorded()).toEqual([
    logged(1, [{ character: 'human p:1', count: 1 }], [{ character: 'human p:2', count: 1 }]),
    told({ count: 2, reason: 'noWater' }, 'You baked 2 bread. The water ran out.'),
  ]);
  expect([t.p('p:1').crafting, t.p('p:1').commitment, t.p('p:1').carrying?.count, t.held()]).toEqual([undefined, undefined, 2, { flour: 1, water: 0 }]);
});

test('baking, pinned: every way it ends, and what is left in the oven (town-8lk.4)', () => {
  const end = (held: object, act: (t: ReturnType<typeof bakery>) => void, args: object = {}, players: Players = [{ id: 'p:1' }]) => {
    const t = bakery(players, held);
    t.input('bake', { playerId: 'p:1', ...args });
    act(t);
    const ends = t.recorded().filter((e) => e.data.kind === 'baked');
    return [ends, t.held()];
  };
  const one = (count: number, reason: string, text: string) => [told({ count, reason }, text)];
  const full = { flour: 25, water: 25 };
  const long = (t: ReturnType<typeof bakery>) => t.pass(6 * LOAF_MS);
  const walk = (destination: object | null) => (t: ReturnType<typeof bakery>) => {
    t.pass(LOAF_MS + 5000);
    t.input('moveTo', { playerId: 'p:1', destination });
  };
  expect(end(full, long, { count: 2 })).toEqual([one(2, 'done', 'You baked 2 bread, as many as you set out to.'), { flour: 23, water: 23 }]);
  expect(end(full, long)).toEqual([one(5, 'armsFull', 'You baked 5 bread. You carry as much bread as you can.'), { flour: 20, water: 20 }]);
  expect(end({ flour: 1, water: 2 }, long)).toEqual([one(1, 'noFlour', 'You baked 1 bread. The flour ran out.'), { flour: 0, water: 1 }]);
  expect(end({ flour: 1, water: 1 }, long)).toEqual([one(1, 'neither', 'You baked 1 bread. The flour and the water ran out.'), { flour: 0, water: 0 }]);
  expect(end(full, walk(null))).toEqual([one(1, 'stopped', 'You baked 1 bread. You stopped.'), { flour: 24, water: 24 }]);
  expect(end(full, walk({ x: 9, y: 9 }))).toEqual([one(1, 'moved', 'You baked 1 bread. You moved away.'), { flour: 24, water: 24 }]);
  expect(end(full, (t) => (t.input('sleep', { playerId: 'p:1' }), t.pass(1)), {}, [{ id: 'p:1', energy: { value: 20 } }])).toEqual([one(0, 'asleep', 'You baked no bread. You fell asleep.'), full]);
  // A conversation doesn't.
  expect(
    end(full, (t) => {
      t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
      t.input('acceptInvite', { playerId: 'p:2', conversationId: [...t.game.world.conversations.keys()][0] });
      long(t);
    }, { count: 1 }, [{ id: 'p:1' }, { id: 'p:2' }]),
  ).toEqual([one(1, 'done', 'You baked 1 bread, as many as you set out to.'), { flour: 24, water: 24 }]);
  expect(end(full, (t) => ((t.p('p:1').carrying = { kind: 'wheat', count: 1 }), t.pass(1)))).toEqual([one(0, 'otherKind', 'You baked no bread. What you carry has changed.'), full]);
  expect(end(full, (t) => t.input('eat', { playerId: 'p:1', label: 'bread' }), {}, [{ id: 'p:1', carrying: { kind: 'bread', count: 1 }, hunger: { value: 50 } }])).toEqual([one(0, 'stopped', 'You baked no bread. You stopped.'), full]);
});

test('baking, pinned: begun in place of eating or of other work, which is told as ended; and what is refused, telling nothing (town-8lk.4)', () => {
  const full = { flour: 5, water: 5 };
  const t = bakery([{ id: 'p:1', carrying: { kind: 'bread', count: 1 }, hunger: { value: 50 } }, { id: 'p:2' }, { id: 'p:3', position: { x: 11, y: 7 }, carrying: { kind: 'bread', count: 5 } }, { id: 'p:4', position: { x: 15, y: 15 } }, { id: 'p:9', position: { x: 10, y: 7 } }], full);
  t.input('eat', { playerId: 'p:1', label: 'bread' });
  t.input('bake', { playerId: 'p:1' });
  expect(t.recorded().map((e) => [e.data.kind, e.told?.text])).toEqual([['ateBread', "You didn't finish the bread, and it is untouched. You stopped."]]);
  expect(t.p('p:1').eating).toBeUndefined();
  expect(['p:1', 'p:2', 'p:3', 'p:4', 'p:9', 'p:77'].map((playerId) => t.attempt('bake', { playerId }))).toEqual([
    "Can't bake: taken", "Can't bake: taken", "Can't bake: taken", "Can't bake: none", 'No CLI player p:9', 'No CLI player p:77',
  ]);
  t.input('moveTo', { playerId: 'p:1', destination: null });
  t.events();
  expect(t.attempt('bake', { playerId: 'p:3' })).toBe("Can't bake: full");
  t.p('p:3').carrying = { kind: 'wheat', count: 1 };
  expect(t.attempt('bake', { playerId: 'p:3' })).toBe("Can't bake: otherKind");
  t.p('p:2').sleep = { on: 'ground', since: 0 };
  expect(t.attempt('bake', { playerId: 'p:2' })).toBe("Can't work while asleep");
  t.game.world.things.set('oven:1', readyOven({ flour: 1 }));
  expect(t.attempt('bake', { playerId: 'p:1' })).toBe("Can't bake: lacks");
  expect(t.recorded()).toEqual([]);
});
