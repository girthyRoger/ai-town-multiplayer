// Fishing (town-8lk.1): the rules, and what the engine does with them. What the player API answers and shows is
// in convex/town.test.ts, and the engine and the API's replay agreeing in convex/commands.test.ts.
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { seedOf } from './chance';
import { CATCH, nextCatch } from './fishing';
import { BREAD, RAW_FISH, STACK_KINDS, freshness, stackLimit } from './stacks';
import { BUYERS } from './buyers';

const MINUTE = 60_000;
// Two tiles, where p:1 and p:2 stand.
const SPOT = { id: 'fishing-spot:1', kind: 'fishing spot', cells: [[9, 5], [10, 5]] as Array<[number, number]> };
const CHEST = { id: 'chest:1', kind: 'chest', cells: [[9, 4]] as Array<[number, number]> };

describe('fishing (town-8lk.1)', () => {
  const pond = (players: Parameters<typeof coinsTown>[0] = [{ id: 'p:1' }, { id: 'p:2' }, { id: 'p:3' }], opts: Parameters<typeof coinsTown>[1] = {}) => {
    const t = coinsTown(players, { things: [SPOT, CHEST], ...opts });
    const fish = (id = 'p:1', seed = 7) => t.attempt('fish', { playerId: id, seed });
    const fishing = (id = 'p:1') => t.p(id).crafting?.doing === 'fishing';
    // Second by second, as the engine steps, with nobody growing hungry or tired meanwhile.
    const run = (ms: number) => {
      for (let past = 0; past < ms; past += 1000) {
        for (const p of t.game.world.players.values()) {
          if (p.hunger) p.hunger.value = 90;
          if (p.energy && !p.sleep) p.energy.value = 90;
        }
        t.pass(1000);
      }
    };
    /** How fishing ended for someone, since events were last asked for. */
    const ended = (id = 'p:1') => t.events('fished').filter((e) => (e.data as any).playerId === id).map((e) => [(e.data as any).count, (e.data as any).reason]);
    return { ...t, fish, fishing, run, ended };
  };

  test('only from a spot: standing on one of its cells, not beside it (criterion 1)', () => {
    const t = pond();
    expect([t.fish('p:3'), t.fish('p:2'), t.fishing('p:2')]).toEqual(["Can't fish: none", 'done', true]);
  });

  test('one fisher per spot; it is free again when they stop, leave the town, or lie asleep on it (criterion 2)', () => {
    const t = pond();
    expect([t.fish('p:1'), t.fish('p:2'), t.fish('p:1')]).toEqual(['done', "Can't fish: taken", "Can't fish: already"]);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.fish('p:2')).toBe('done');
    t.p('p:2').energy!.value = 0;
    t.pass(1000);
    expect(t.p('p:2').sleep).toBeDefined();
    expect([t.fishing('p:2'), t.fish('p:1')]).toEqual([false, 'done']);
    t.p('p:2').sleep = undefined;
    t.p('p:2').energy!.value = 90;
    t.input('leave', { playerId: 'p:1' });
    expect(t.fish('p:2')).toBe('done');
  });

  test('it goes on until they carry all the raw fish they can, each one told, and then why it ended (criteria 3, 5)', () => {
    const t = pond();
    t.fish();
    t.events();
    while (t.fishing()) t.run(1000);
    const told = t.events('caught', 'fished').map((e) => e.data as any);
    expect(told.map((e) => [e.kind, e.count, e.reason])).toEqual([['caught', 1, undefined], ['caught', 2, undefined], ['caught', 3, undefined], ['caught', 4, undefined], ['caught', 5, undefined], ['fished', 5, 'armsFull']]);
    expect([t.p('p:1').carrying?.count, t.fishing(), t.p('p:1').commitment]).toEqual([5, false, undefined]);
  });

  test('stopping, walking, falling asleep and other goods in the arms each end it, and what was caught is not lost (criteria 3, 5)', () => {
    const ways: Array<[string, (t: ReturnType<typeof pond>) => void]> = [
      ['stopped', (t) => t.input('moveTo', { playerId: 'p:1', destination: null })],
      ['moved', (t) => t.input('moveTo', { playerId: 'p:1', destination: { x: 3, y: 9 } })],
      ['asleep', (t) => (t.p('p:1').energy!.value = 0)],
      ['otherKind', (t) => (t.p('p:1').carrying = { kind: 'wheat', count: 1 })],
      ['gone', (t) => (t.game.worldMap.things = [])],
    ];
    for (const [reason, end] of ways) {
      const t = pond();
      t.fish();
      t.run(CATCH.most);
      const had = t.p('p:1').carrying!.count;
      expect(had).toBeGreaterThan(0);
      t.events();
      end(t);
      t.pass(1000);
      expect([reason, t.ended(), t.fishing()]).toEqual([reason, [[had, reason]], false]);
      // Whoever falls asleep drops what they carry, as ever.
      const where = reason === 'asleep' ? [...t.game.world.stacks.values()][0] : t.p('p:1').carrying;
      if (reason !== 'otherKind') expect(where).toMatchObject({ kind: RAW_FISH, count: had });
    }
  });

  test('a catch takes 5 minutes on average, never under 2 nor over 9 (criterion 4, town-8lk.15)', () => {
    let seed = seedOf(0.42);
    const times = Array.from({ length: 20_000 }, () => {
      const next = nextCatch(seed);
      seed = next.seed;
      return next.left / MINUTE;
    });
    expect(Math.min(...times)).toBeGreaterThanOrEqual(2);
    expect(Math.max(...times)).toBeLessThanOrEqual(9);
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    const deviation = Math.sqrt(times.reduce((a, b) => a + (b - mean) ** 2, 0) / times.length);
    expect(mean).toBeGreaterThan(4.9);
    expect(mean).toBeLessThan(5.2);
    expect(deviation).toBeGreaterThan(1.6);
    expect(deviation).toBeLessThan(2);
    // The same number, the same times; another number, others.
    expect(nextCatch(7)).toEqual(nextCatch(7));
    expect(nextCatch(8).left).not.toBe(nextCatch(7).left);
  });

  test('the fish come when the seed says, however the time is cut into steps, and the water never runs out (criterion 4)', () => {
    const first = nextCatch(7);
    const second = nextCatch(first.seed);
    const one = pond();
    one.fish();
    one.pass(first.left - 1);
    expect(one.p('p:1').carrying).toBeUndefined();
    one.pass(1);
    expect(one.p('p:1').carrying).toMatchObject({ kind: RAW_FISH, count: 1 });
    const other = pond();
    other.fish();
    other.pass(first.left + second.left);
    expect(other.p('p:1').carrying?.count).toBe(2);
    // Dropped again and again, there are always more.
    let caught = 0;
    for (let i = 0; i < 40; i++) {
      other.pass(CATCH.most);
      caught += other.p('p:1').carrying?.count ?? 0;
      other.p('p:1').carrying = undefined;
      other.p('p:1').hunger!.value = 90;
      other.p('p:1').energy!.value = 90;
    }
    expect(caught).toBeGreaterThanOrEqual(40);
  });

  test('a fish just caught brings the age of those carried down, by how many there are (town-8lk.8 criteria 1, 2)', () => {
    const t = pond([{ id: 'p:1', carrying: { kind: RAW_FISH, count: 3, age: 8000 } }]);
    t.fish();
    (t.p('p:1').crafting as { left: number }).left = 1;
    t.pass(1);
    // 8002 as it is caught: out in the town raw fish ages twice as fast as in a room.
    expect(t.p('p:1').carrying).toEqual({ kind: RAW_FISH, count: 4, age: (3 * 8002) / 4 });
  });

  test('refused with anything but raw fish in the arms, or five of them (criterion 6)', () => {
    const t = pond([{ id: 'p:1', carrying: { kind: 'wheat', count: 1 } }]);
    expect(t.fish()).toBe("Can't fish: otherKind");
    t.p('p:1').carrying = { kind: RAW_FISH, count: 5 };
    expect(t.fish()).toBe("Can't fish: full");
    t.p('p:1').carrying = { kind: RAW_FISH, count: 4 };
    expect(t.fish()).toBe('done');
  });

  test('raw fish is goods: up to 5 carried, dropped, picked up by anyone, traded and stored (criterion 7)', () => {
    expect([stackLimit(RAW_FISH), STACK_KINDS[RAW_FISH].tradeable]).toEqual([5, true]);
    const t = pond([{ id: 'p:1', carrying: { kind: RAW_FISH, count: 5 } }, { id: 'p:2' }]);
    t.input('drop', { playerId: 'p:1', count: 2 });
    t.input('grab', { playerId: 'p:2', kind: RAW_FISH });
    expect([t.p('p:1').carrying?.count, t.p('p:2').carrying?.count]).toEqual([3, 2]);
    t.input('offerTrade', { playerId: 'p:1', to: 'p:2', offer: 'offer 1', give: [{ what: RAW_FISH, count: 1, when: 'now' }], want: [], at: 1 });
    t.input('answerTrade', { playerId: 'p:2', offer: 'offer 1', what: 'accept', done: true });
    expect([t.p('p:1').carrying?.count, t.p('p:2').carrying?.count]).toEqual([2, 3]);
    t.input('deposit', { playerId: 'p:1', store: 'chest' });
    expect(t.game.world.stores.get('chest|human p:1')?.items).toMatchObject([{ kind: RAW_FISH, count: 2 }]);
    t.input('withdraw', { playerId: 'p:1', store: 'chest', kind: RAW_FISH, count: 1 });
    expect(t.p('p:1').carrying).toMatchObject({ kind: RAW_FISH, count: 1 });
  });

  test('it keeps 1 town day out in the town and 2 in a room, is stale near the end, then is gone; bread, 2 and 7 (criterion 8; town-eno.9 criterion 11)', () => {
    const lasts = (kind: string, inside?: string) => {
      const t = pond([{ id: 'p:1', carrying: { kind, count: 1 }, ...(inside ? { inside } : {}) }]);
      let hours = 0;
      let stale: number | undefined;
      while (t.p('p:1').carrying && hours < 200) {
        if (freshness(t.p('p:1').carrying!) === 'stale') stale ??= hours;
        t.p('p:1').hunger!.value = 90;
        t.p('p:1').energy!.value = 90;
        t.pass(DAY_MS / 20);
        hours += 1;
      }
      return { days: hours / 20, stale: stale! / 20 };
    };
    const [out, room] = [lasts(RAW_FISH), lasts(RAW_FISH, 'inn')];
    expect([out.days, room.days]).toEqual([1, 2]);
    expect(out.stale).toBeGreaterThan(0.5);
    expect(out.stale).toBeLessThan(1);
    expect(room.stale).toBeGreaterThan(1);
    expect([lasts(BREAD).days, lasts(BREAD, 'inn').days]).toEqual([2, 7]);
  });

  test('the stand does not buy it (criterion 9)', () => {
    expect(Object.keys(BUYERS.stand.buys)).not.toContain(RAW_FISH);
  });

  test('an invite does not end it; accepting one does, and the fish are kept (criterion 11)', () => {
    const t = pond([{ id: 'p:1' }, { id: 'p:2', position: { x: 15, y: 9 } }]);
    t.fish();
    t.run(CATCH.most);
    const had = t.p('p:1').carrying!.count;
    t.input('startConversation', { playerId: 'p:2', invitee: 'p:1' });
    t.pass(1000);
    expect(t.fishing()).toBe(true);
    t.events();
    const [conversation] = [...t.game.world.conversations.values()];
    t.input('acceptInvite', { playerId: 'p:1', conversationId: conversation.id });
    t.pass(1000);
    expect([t.fishing(), t.p('p:1').carrying?.count]).toEqual([false, had]);
    expect(t.ended()).toHaveLength(1);
  });
});
