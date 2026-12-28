// Who is at work stays where they are and goes on with it through a conversation, and whoever they talk with comes to them
// (works.ts, `walks`; conversation.ts, planMeeting): here by the example of fishing. Every kind of work is gone through in
// convex/commands.test.ts, and what the player API answers is in convex/town.test.ts.
import { coinsTown } from './coinsTown.forTests';

// Two tiles, and p:1 stands on the first.
const SPOT = { id: 'fishing-spot:1', kind: 'fishing spot', cells: [[9, 5], [10, 5]] as Array<[number, number]> };

describe('talking at work', () => {
  const SECOND = (x: number, y: number) => ({ id: 'fishing-spot:2', kind: 'fishing spot', cells: [[x, y]] as Array<[number, number]> });
  /** p:1 fishes at (9, 5), with no water about to stand in anyone's way; p:2 stands at a distance. */
  const pond = (more: Parameters<typeof coinsTown>[0] = [], things: NonNullable<Parameters<typeof coinsTown>[1]>['things'] = [], at = { x: 15, y: 9 }) => {
    const t = coinsTown([{ id: 'p:1', facing: { dx: 0, dy: -1 } }, { id: 'p:2', position: at }, ...more], { things: [SPOT, ...things], names: { 'p:1': 'Tess', 'p:2': 'Theo' } });
    const fish = (id = 'p:1', seed = 7) => t.input('fish', { playerId: id, seed, because: 'for supper' });
    const fishing = (id = 'p:1') => t.p(id).crafting?.doing === 'fishing';
    const talk = () => [...t.game.world.conversations.values()][0];
    const state = () => talk()?.state()?.state;
    const step = (seconds: number) => {
      for (let i = 0; i < seconds; i++) t.pass(1000);
    };
    /** `by` invites `to`; the seconds between that and the answer. */
    const invite = (by: string, to: string, wait = 1) => {
      t.input('startConversation', { playerId: by, invitee: to });
      step(wait);
    };
    const accept = (id: string) => t.attempt('acceptInvite', { playerId: id, conversationId: talk().id });
    fish();
    return { ...t, fish, fishing, talk, state, step, invite, accept };
  };
  const SPOT_AT = { x: 9, y: 5 };

  test.each([
    ['they accept', 'p:2', 'p:1'],
    ['their own invite is accepted', 'p:1', 'p:2'],
  ])('who fishes stays and fishes on when %s; the other walks to them, and they talk', (_, by, to) => {
    const t = pond();
    t.invite(by, to);
    expect([t.fishing(), t.p('p:1').position]).toEqual([true, SPOT_AT]);
    expect(t.accept(to)).toBe('done');
    t.step(1);
    expect([t.state(), !!t.p('p:1').pathfinding, !!t.p('p:2').pathfinding]).toEqual(['accepted', false, true]);
    t.step(20);
    expect([t.state(), t.fishing(), t.p('p:1').position]).toEqual(['talking', true, SPOT_AT]);
    const { x, y } = t.p('p:2').position;
    expect([Number.isInteger(x), Number.isInteger(y), Math.max(Math.abs(x - 9), Math.abs(y - 5))]).toEqual([true, true, 1]);
    // With the rod out over the water, and not turned to who is there.
    expect([t.p('p:1').facing, t.events('fished')]).toEqual([{ dx: 0, dy: -1 }, []]);
    // The reason they gave for fishing is theirs still.
    expect(t.p('p:1').commitment).toMatchObject({ kind: 'fish', because: 'for supper' });
  });

  test('the fish bite as they talk, and what is said, a catch and leaving end neither; all they can carry ends the fishing alone', () => {
    const t = pond([], [], { x: 9, y: 6 });
    t.invite('p:2', 'p:1');
    t.accept('p:1');
    t.step(1);
    const id = t.talk().id;
    const say = () => t.input('finishSendingMessage', { playerId: 'p:2', conversationId: id, timestamp: t.now() });
    const until = (over: () => boolean) => {
      for (let i = 0; i < 4000 && !over(); i++) {
        if (i % 30 === 0) say();
        for (const p of t.game.world.players.values()) [p.hunger!.value, p.energy!.value] = [90, 90];
        t.pass(1000);
      }
    };
    t.events();
    until(() => t.p('p:1').carrying?.count === 1);
    expect([t.events('caught').length, t.state(), t.fishing()]).toEqual([1, 'talking', true]);
    until(() => !t.fishing());
    expect(t.events('fished').map((e) => e.data)).toMatchObject([{ playerId: 'p:1', count: 5, reason: 'armsFull' }]);
    expect(t.state()).toBe('talking');
    // Then they turn to who they talk with, as anyone does.
    t.step(1);
    expect(t.p('p:1').facing.dy).toBeCloseTo(1);
  });

  test('leaving the conversation, and being left, does not end it; stopping, walking and sleep do', () => {
    for (const who of ['p:1', 'p:2']) {
      const t = pond([], [], { x: 9, y: 6 });
      t.invite('p:2', 'p:1');
      t.accept('p:1');
      t.step(1);
      t.input('leaveConversation', { playerId: who, conversationId: t.talk().id });
      t.step(2);
      expect(t.fishing()).toBe(true);
    }
    const t = pond([], [], { x: 9, y: 6 });
    t.invite('p:2', 'p:1');
    t.accept('p:1');
    t.step(1);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    t.step(1);
    expect([t.fishing(), t.state(), t.events('fished').map((e) => (e.data as any).reason)]).toEqual([false, 'talking', ['stopped']]);
  });

  test('two who fish next to each other talk from where they are, and both fish on', () => {
    const t = pond([], [SECOND(10, 6)], { x: 10, y: 6 });
    t.fish('p:2');
    t.invite('p:2', 'p:1');
    t.events();
    expect(t.accept('p:1')).toBe('done');
    expect(t.events('accepted').map((e) => e.data)).toMatchObject([{ here: true }]);
    t.step(3);
    expect([t.state(), t.fishing('p:1'), t.fishing('p:2'), t.p('p:1').position, t.p('p:2').position]).toEqual(['talking', true, true, SPOT_AT, { x: 10, y: 6 }]);
  });

  test('two who fish further apart: the yes is refused and the invite stays, until one of them stops', () => {
    const t = pond([], [SECOND(14, 5)], { x: 14, y: 5 });
    t.fish('p:2');
    t.invite('p:2', 'p:1', 5);
    expect(t.p('p:2').position).toEqual({ x: 14, y: 5 });
    expect(t.accept('p:1')).toMatch(/bothStay/);
    t.step(1);
    expect([t.state(), t.fishing('p:1'), t.fishing('p:2')]).toEqual(['invited', true, true]);
    // Nor as the two invites cross.
    expect(t.attempt('startConversation', { playerId: 'p:1', invitee: 'p:2' })).toMatch(/bothStay/);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.accept('p:1')).toBe('done');
    t.step(12);
    expect([t.state(), t.fishing('p:1'), t.fishing('p:2'), t.p('p:2').position]).toEqual(['talking', false, true, { x: 14, y: 5 }]);
  });

  test('with no free place beside who fishes the yes is refused; someone further off does not count', () => {
    const around = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => ({ x: 9 + dx, y: 5 + dy }))).filter(({ x, y }) => x !== 9 || y !== 5);
    const crowd = around.map((position, i) => ({ id: `p:${i + 10}`, position }));
    const t = pond(crowd);
    t.invite('p:2', 'p:1', 0);
    expect(t.accept('p:1')).toMatch(/noRoom/);
    expect([t.state(), t.fishing()]).toEqual(['invited', true]);
    // One of them goes: that place is taken.
    t.p('p:10').position = { x: 2, y: 2 };
    expect(t.accept('p:1')).toBe('done');
  });

  test('the one who fishes stops while the other is on the way: the two meet as any two do', () => {
    const t = pond();
    t.invite('p:2', 'p:1');
    t.accept('p:1');
    t.step(1);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    t.step(40);
    expect([t.state(), t.fishing()]).toEqual(['talking', false]);
  });

  test('a third who joins the talk at the spot moves nobody who fishes; who fishes beside a talk joins it from there', () => {
    const t = pond([{ id: 'p:3', position: { x: 13, y: 9 } }], [], { x: 9, y: 6 });
    t.invite('p:2', 'p:1');
    t.accept('p:1');
    t.step(1);
    const id = t.talk().id;
    t.input('joinIn', { playerId: 'p:3', conversationId: id });
    t.input('welcome', { playerId: 'p:1', conversationId: id, joiner: 'p:3' });
    t.step(15);
    expect([t.talk().participants.size, t.fishing(), t.p('p:1').position, t.p('p:1').facing]).toEqual([3, true, SPOT_AT, { dx: 0, dy: -1 }]);

    const beside = (at: { x: number; y: number }) => {
      const u = pond([{ id: 'p:3', position: { x: at.x + 1, y: at.y } }], [], at);
      u.invite('p:2', 'p:3');
      u.accept('p:3');
      u.step(2);
      u.input('inviteToGroup', { playerId: 'p:2', conversationId: u.talk().id, invitee: 'p:1' });
      const said = u.attempt('answerGroupInvite', { playerId: 'p:1', conversationId: u.talk().id, accept: true });
      u.step(3);
      return [said, u.talk().participants.size, u.fishing(), u.p('p:1').position];
    };
    expect(beside({ x: 9, y: 6 })).toEqual(['done', 3, true, SPOT_AT]);
    expect(beside({ x: 9, y: 12 })).toEqual([expect.stringMatching(/outsideRing/), 2, true, SPOT_AT]);
  });

  test('who looks on is told of the talk, and never that the fishing ended or began', () => {
    const t = pond([{ id: 'p:3', position: { x: 12, y: 5 } }], [], { x: 9, y: 6 });
    const seen: any[] = [];
    const see = (act?: () => void) => {
      t.game.beginStep(t.now());
      act?.();
      t.pass(1000);
      seen.push(...(t.game.takeDiff().events ?? []).map((e) => e.data as any).filter((d) => d.kind === 'activityChanged' && d.viewer === 'p:3'));
    };
    see(() => t.input('startConversation', { playerId: 'p:2', invitee: 'p:1' }));
    see(() => t.accept('p:1'));
    see();
    see(() => t.input('leaveConversation', { playerId: 'p:2', conversationId: t.talk().id }));
    see(() => t.input('leaveConversation', { playerId: 'p:1', conversationId: t.talk().id }));
    see();
    expect(seen.map(({ activity, was, members }) => [activity, was, members?.length])).toEqual([['talking', expect.any(String), 1], ['standing', 'talking', 1]]);
  });

  test('eating, which is no work, ends as they talk, as before', () => {
    const t = coinsTown([{ id: 'p:1', carrying: { kind: 'bread', count: 1 } }, { id: 'p:2' }]);
    t.input('eat', { playerId: 'p:1', label: 'bread' });
    expect(t.p('p:1').eating).toBeDefined();
    t.input('startConversation', { playerId: 'p:2', invitee: 'p:1' });
    t.input('acceptInvite', { playerId: 'p:1', conversationId: [...t.game.world.conversations.keys()][0] });
    t.pass(1000);
    expect([t.p('p:1').eating, t.p('p:1').carrying?.count]).toEqual([undefined, 1]);
  });
});
