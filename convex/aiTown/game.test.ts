import { Game } from './game';
import { HUMAN_IDLE_TOO_LONG, INVITE_TIMEOUT, LEAVE_WINDOW } from '../constants';
import { SerializedPlayer } from './player';
import { SerializedConversation } from './conversation';
import { SerializedAgent } from './agent';

const SIZE = 20;
const emptyLayer = () => Array.from({ length: SIZE }, () => Array(SIZE).fill(-1));

function player(id: string, x: number, y: number, extra: Partial<SerializedPlayer> = {}) {
  return {
    id,
    lastInput: 0,
    position: { x, y },
    facing: { dx: 1, dy: 0 },
    speed: 0,
    ...extra,
  };
}

function makeGame(opts: {
  players: SerializedPlayer[];
  conversations?: SerializedConversation[];
  agents?: SerializedAgent[];
  // Cells that can't be walked on, as [x, y].
  walls?: Array<[number, number]>;
}) {
  const objects = emptyLayer();
  for (const [x, y] of opts.walls ?? []) {
    objects[x][y] = 1;
  }
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  return new Game(engine, 'world' as any, {
    world: {
      nextId: 100,
      players: opts.players,
      conversations: opts.conversations ?? [],
      agents: opts.agents ?? [],
    },
    playerDescriptions: [],
    agentDescriptions: [],
    worldMap: {
      width: SIZE,
      height: SIZE,
      tileSetUrl: '',
      tileSetDimX: 32,
      tileSetDimY: 32,
      tileDim: 32,
      bgTiles: [emptyLayer()],
      objectTiles: [objects],
      animatedSprites: [],
    },
  });
}

function walkingOverConversation(invited: number): SerializedConversation {
  return {
    id: 'c:1',
    creator: 'p:1',
    created: invited,
    numMessages: 0,
    participants: [
      { playerId: 'p:1', invited, status: { kind: 'walkingOver' } },
      { playerId: 'p:2', invited, status: { kind: 'walkingOver' } },
    ],
  };
}

describe('idle kick', () => {
  const now = 10 * HUMAN_IDLE_TOO_LONG;

  test('kicks a human who has not sent anything for too long', () => {
    const game = makeGame({ players: [player('p:1', 1, 1, { human: 'h', lastInput: 0 })] });
    game.tick(now);
    expect(game.world.players.size).toBe(0);
  });

  test('any input naming the player refreshes its activity', () => {
    const game = makeGame({ players: [player('p:1', 1, 1, { human: 'h', lastInput: 0 })] });
    game.handleInput(now - 1000, 'moveTo', { playerId: 'p:1', destination: null });
    expect(game.world.players.get('p:1' as any)!.lastInput).toBe(now - 1000);
    game.tick(now);
    expect(game.world.players.size).toBe(1);
  });

  test('the touch input keeps a player active', () => {
    const game = makeGame({ players: [player('p:1', 1, 1, { human: 'h', lastInput: 0 })] });
    game.handleInput(now, 'touch', { playerId: 'p:1' });
    game.tick(now + HUMAN_IDLE_TOO_LONG - 1);
    expect(game.world.players.size).toBe(1);
  });

  test('a failing input still counts as activity', () => {
    const game = makeGame({ players: [player('p:1', 1, 1, { human: 'h', lastInput: 0 })] });
    expect(() =>
      game.handleInput(now, 'acceptInvite', { playerId: 'p:1', conversationId: 'c:9' }),
    ).toThrow();
    expect(game.world.players.get('p:1' as any)!.lastInput).toBe(now);
  });
});

describe('auto-walk for players without an agent', () => {
  test('walks a human in walkingOver towards the midpoint', () => {
    const now = 1000;
    const game = makeGame({
      players: [player('p:1', 2, 2, { human: 'h', lastInput: now }), player('p:2', 12, 2)],
      conversations: [walkingOverConversation(now)],
    });
    game.tickWalkingOver(now);
    expect(game.world.players.get('p:1' as any)!.pathfinding?.destination).toEqual({ x: 7, y: 2 });
    expect(game.world.players.get('p:2' as any)!.pathfinding?.destination).toEqual({ x: 7, y: 2 });
  });

  test('walks straight to the other player when close', () => {
    const now = 1000;
    const game = makeGame({
      players: [player('p:1', 2, 2), player('p:2', 5, 2)],
      conversations: [walkingOverConversation(now)],
    });
    game.tickWalkingOver(now);
    expect(game.world.players.get('p:1' as any)!.pathfinding?.destination).toEqual({ x: 5, y: 2 });
  });

  test('leaves agent-controlled players to their agent', () => {
    const now = 1000;
    const game = makeGame({
      players: [player('p:1', 2, 2), player('p:2', 12, 2)],
      conversations: [walkingOverConversation(now)],
      agents: [{ id: 'a:1', playerId: 'p:2' }],
    });
    game.tickWalkingOver(now);
    expect(game.world.players.get('p:1' as any)!.pathfinding).toBeDefined();
    expect(game.world.players.get('p:2' as any)!.pathfinding).toBeUndefined();
  });

  test('does not move invited players', () => {
    const now = 1000;
    const conversation = walkingOverConversation(now);
    conversation.participants[1].status = { kind: 'invited' };
    const game = makeGame({
      players: [player('p:1', 2, 2), player('p:2', 12, 2)],
      conversations: [conversation],
    });
    game.tickWalkingOver(now);
    expect(game.world.players.get('p:2' as any)!.pathfinding).toBeUndefined();
  });

  test('gives up after INVITE_TIMEOUT', () => {
    const game = makeGame({
      players: [player('p:1', 2, 2), player('p:2', 12, 2)],
      conversations: [walkingOverConversation(0)],
    });
    game.tickWalkingOver(INVITE_TIMEOUT + 1);
    expect(game.world.conversations.size).toBe(0);
  });

  test('accepting an invite stops the player so they can walk over', () => {
    const now = 1000;
    const conversation = walkingOverConversation(now);
    conversation.participants[1].status = { kind: 'invited' };
    const game = makeGame({
      players: [
        player('p:1', 2, 2),
        player('p:2', 12, 2, {
          pathfinding: {
            destination: { x: 18, y: 18 },
            started: now,
            state: { kind: 'needsPath' },
          },
        }),
      ],
      conversations: [conversation],
    });
    game.handleInput(now, 'acceptInvite', { playerId: 'p:2', conversationId: 'c:1' });
    game.tickWalkingOver(now);
    expect(game.world.players.get('p:2' as any)!.pathfinding?.destination).toEqual({ x: 7, y: 2 });
  });
});

describe('conversation state and endings (town-1oq)', () => {
  const conversationId = (game: Game) => [...game.world.conversations.keys()][0];
  const stateOf = (game: Game) => game.world.conversations.get(conversationId(game))?.state();

  test('states, crossed invites, leaving, decline, time-out and removal are all recorded', () => {
    let now = 1000;
    const game = makeGame({
      players: [player('p:1', 2, 2), player('p:2', 3, 2), player('p:3', 6, 2)],
    });
    game.handleInput(now, 'startConversation', { playerId: 'p:1', invitee: 'p:2' });
    expect(stateOf(game)).toMatchObject({ state: 'invited', inviter: 'p:1', invitee: 'p:2' });
    // Crossed invite (town-vfd): p:2 inviting p:1 back accepts p:1's invite instead.
    game.handleInput(now, 'startConversation', { playerId: 'p:2', invitee: 'p:1' });
    expect(game.world.conversations.size).toBe(1);
    expect(stateOf(game)?.state).toBe('accepted');
    game.tick(now);
    expect(stateOf(game)?.state).toBe('talking');
    game.handleInput(now, 'finishSendingMessage', { playerId: 'p:1', conversationId: 'c:100', timestamp: now });

    // p:1 leaves while talking: free at once, and p:2 can still reply.
    now += 1000;
    game.handleInput(now, 'leaveConversation', { playerId: 'p:1', conversationId: 'c:100' });
    expect(stateOf(game)).toMatchObject({ state: 'talking', leaving: { leaver: 'p:1', remaining: 'p:2' } });
    expect(game.world.playerConversation(game.world.players.get('p:1' as any)!)).toBeUndefined();
    game.handleInput(now, 'startConversation', { playerId: 'p:1', invitee: 'p:3' });
    // p:2 replies twice, then leaves with a goodbye, sent in the same input as the leave: it
    // ends as left by p:1.
    game.handleInput(now, 'finishSendingMessage', { playerId: 'p:2', conversationId: 'c:100', timestamp: now });
    game.handleInput(now, 'finishSendingMessage', { playerId: 'p:2', conversationId: 'c:100', timestamp: now });
    expect(game.world.conversations.has('c:100' as any)).toBe(true);
    game.handleInput(now, 'leaveConversation', {
      playerId: 'p:2',
      conversationId: 'c:100',
      message: { text: 'Bye!', messageUuid: 'u1' },
    });
    expect(game.world.conversations.has('c:100' as any)).toBe(false);
    expect(game.newMessages).toEqual([{ conversationId: 'c:100', author: 'p:2', text: 'Bye!', messageUuid: 'u1' }]);
    // p:3 declines p:1's invite.
    game.handleInput(now, 'rejectInvite', { playerId: 'p:3', conversationId: 'c:101' });

    // p:2 invites p:3 and nobody answers in time.
    game.handleInput(now, 'startConversation', { playerId: 'p:2', invitee: 'p:3' });
    game.tickWalkingOver(now + INVITE_TIMEOUT + 1);

    // p:1 and p:2 talk again; p:2 leaves and p:1 says nothing in time.
    game.handleInput(now, 'startConversation', { playerId: 'p:1', invitee: 'p:2' });
    game.handleInput(now, 'acceptInvite', { playerId: 'p:2', conversationId: 'c:103' });
    game.tick(now);
    game.handleInput(now, 'leaveConversation', { playerId: 'p:2', conversationId: 'c:103' });
    game.tick(now + LEAVE_WINDOW + 1);

    // p:1 invites p:3, who accepts; p:1 leaves the town on the way: nobody can reply.
    game.handleInput(now, 'startConversation', { playerId: 'p:1', invitee: 'p:3' });
    game.handleInput(now, 'acceptInvite', { playerId: 'p:3', conversationId: 'c:104' });
    game.handleInput(now, 'leave', { playerId: 'p:1' });

    // p:2 and p:3 talk; p:3 leaves and invites p:2 straight away, which closes what was left of
    // the conversation (an invite from or to p:2 would do the same).
    now += LEAVE_WINDOW + 2;
    game.handleInput(now, 'startConversation', { playerId: 'p:2', invitee: 'p:3' });
    game.handleInput(now, 'acceptInvite', { playerId: 'p:3', conversationId: 'c:105' });
    game.world.players.get('p:3' as any)!.position = { x: 4, y: 2 };
    game.tick(now);
    game.handleInput(now, 'leaveConversation', { playerId: 'p:3', conversationId: 'c:105' });
    game.handleInput(now, 'startConversation', { playerId: 'p:3', invitee: 'p:2' });
    expect(stateOf(game)).toMatchObject({ state: 'invited', inviter: 'p:3', invitee: 'p:2' });

    expect(
      game.endedConversations.map((c) => [c.id, c.reached, c.endReason, c.endedBy, c.afterLeave]),
    ).toEqual([
      ['c:100', 'talking', 'left', 'p:1', { messages: 3, closed: 'left' }],
      ['c:101', 'invited', 'declined', 'p:3', undefined],
      ['c:102', 'invited', 'timedOut', undefined, undefined],
      ['c:103', 'talking', 'left', 'p:2', { messages: 0, closed: 'timedOut' }],
      ['c:104', 'accepted', 'removed', 'p:1', undefined],
      ['c:105', 'talking', 'left', 'p:3', { messages: 0, closed: 'invite' }],
    ]);
    expect(game.endedConversations[0]).toMatchObject({ numMessages: 4, participants: ['p:2', 'p:1'] });
  });

  test('several pending invites: only a conversation blocks, --force, and invites closed on accepting (town-vfd)', () => {
    const now = 1000;
    const game = makeGame({
      players: [
        player('p:1', 2, 2),
        player('p:2', 4, 2),
        player('p:3', 6, 2),
        player('p:4', 8, 2, { human: 'h4' }),
        player('p:5', 10, 2),
      ],
      agents: [{ id: 'a:1', playerId: 'p:5' }],
    });
    const invite = (from: string, to: string, force?: boolean) =>
      game.handleInput(now, 'startConversation', { playerId: from, invitee: to, ...(force ? { force } : {}) });
    const mine = (id: string) => {
      const m = game.world.playerConversations(id as any);
      return { active: m.active?.id, outgoing: m.outgoing?.id, incoming: m.incoming.map((c) => c.id) };
    };
    // Pending invites never block the invitee: p:3 gets two at once.
    invite('p:1', 'p:3'); // c:100
    invite('p:2', 'p:3'); // c:101
    expect(mine('p:3')).toEqual({ active: undefined, outgoing: undefined, incoming: ['c:100', 'c:101'] });
    // An invite to p:3 is waiting: p:3's own invite needs force, and then theirs stay waiting.
    expect(() => invite('p:3', 'p:4')).toThrow('invitedYou');
    invite('p:3', 'p:4', true); // c:102
    expect(mine('p:3')).toEqual({ active: undefined, outgoing: 'c:102', incoming: ['c:100', 'c:101'] });
    // p:3 invites p:1 back: crossed, so p:1's invite is accepted, and every other pending invite
    // to or from p:3 closes as "in conversation" by p:3.
    invite('p:3', 'p:1');
    expect(mine('p:3')).toEqual({ active: 'c:100', outgoing: undefined, incoming: [] });
    expect(game.world.conversations.get('c:100' as any)!.state()?.state).toBe('accepted');
    // Only a conversation blocks.
    expect(() => invite('p:2', 'p:1')).toThrow('inviteeBusy');
    expect(() => invite('p:1', 'p:2')).toThrow('busy');
    // One invite of your own at a time; force replaces it (the old one is withdrawn).
    invite('p:4', 'p:2'); // c:103
    expect(() => invite('p:4', 'p:5')).toThrow('waiting');
    invite('p:4', 'p:5', true); // c:104
    // A built-in agent with two invites answers the oldest (from a human: accepted), and the
    // other closes.
    invite('p:2', 'p:5'); // c:105
    game.world.agents.get('a:1' as any)!.tick(game, now);
    expect(mine('p:5')).toEqual({ active: 'c:104', outgoing: undefined, incoming: [] });

    expect(game.endedConversations.map((c) => [c.id, c.reached, c.endReason, c.endedBy])).toEqual([
      ['c:101', 'invited', 'inConversation', 'p:3'],
      ['c:102', 'invited', 'inConversation', 'p:3'],
      ['c:103', 'invited', 'withdrawn', 'p:4'],
      ['c:105', 'invited', 'inConversation', 'p:5'],
    ]);
  });

  test('after a leave, crossing messages are delivered and only the time limit closes it', () => {
    const now = 1000;
    const talking = (): SerializedConversation => ({
      id: 'c:1',
      creator: 'p:1',
      created: now,
      numMessages: 0,
      participants: [
        { playerId: 'p:1', invited: now, status: { kind: 'participating', started: now } },
        { playerId: 'p:2', invited: now, status: { kind: 'participating', started: now } },
      ],
    });
    // p:1 says goodbye and leaves in one input; p:2's reply, written before they knew, comes after
    // it, and p:2 keeps talking: everything is delivered until the time is up.
    let game = makeGame({ players: [player('p:1', 2, 2), player('p:2', 3, 2)], conversations: [talking()] });
    game.handleInput(now, 'leaveConversation', {
      playerId: 'p:1',
      conversationId: 'c:1',
      message: { text: 'Bye', messageUuid: 'u1' },
    });
    for (let i = 0; i < 5; i++) {
      game.handleInput(now + i * 1000, 'finishSendingMessage', { playerId: 'p:2', conversationId: 'c:1', timestamp: now });
    }
    game.tick(now + LEAVE_WINDOW);
    expect(game.world.conversations.has('c:1' as any)).toBe(true);
    game.tick(now + LEAVE_WINDOW + 1);
    expect(game.endedConversations).toMatchObject([
      { id: 'c:1', endReason: 'left', endedBy: 'p:1', numMessages: 6, afterLeave: { messages: 5, closed: 'timedOut' } },
    ]);
    // A message that arrives after the end is not counted by the engine (and was never stored).
    game.handleInput(now + LEAVE_WINDOW + 2, 'finishSendingMessage', { playerId: 'p:2', conversationId: 'c:1', timestamp: now });
    expect(game.endedConversations).toHaveLength(1);

    // Both leave with a goodbye at the same moment: both goodbyes are delivered, and it ends as
    // left by whoever was processed first.
    game = makeGame({ players: [player('p:1', 2, 2), player('p:2', 3, 2)], conversations: [talking()] });
    game.handleInput(now, 'leaveConversation', { playerId: 'p:2', conversationId: 'c:1', message: { text: 'Bye 2', messageUuid: 'u2' } });
    game.handleInput(now, 'leaveConversation', { playerId: 'p:1', conversationId: 'c:1', message: { text: 'Bye 1', messageUuid: 'u1' } });
    expect(game.newMessages.map((m) => m.author)).toEqual(['p:2', 'p:1']);
    expect(game.endedConversations).toMatchObject([
      { id: 'c:1', endedBy: 'p:2', numMessages: 2, afterLeave: { messages: 1, closed: 'left' } },
    ]);
  });

  test('the archive counts stored messages, even one the engine saw after the end', async () => {
    const now = 1000;
    const talking: SerializedConversation = {
      id: 'c:1',
      creator: 'p:1',
      created: now,
      numMessages: 0,
      participants: [
        { playerId: 'p:1', invited: now, status: { kind: 'participating', started: now } },
        { playerId: 'p:2', invited: now, status: { kind: 'participating', started: now } },
      ],
    };
    const game = makeGame({ players: [player('p:1', 2, 2), player('p:2', 3, 2)], conversations: [talking] });
    const before = game.world.serialize();
    // p:1 says something and leaves the town in the same step; their message input comes after.
    game.handleInput(now, 'finishSendingMessage', { playerId: 'p:2', conversationId: 'c:1', timestamp: now });
    game.handleInput(now, 'leave', { playerId: 'p:1' });
    game.handleInput(now, 'finishSendingMessage', { playerId: 'p:1', conversationId: 'c:1', timestamp: now });

    const stored = [
      { conversationId: 'c:1', author: 'p:2' },
      { conversationId: 'c:1', author: 'p:1' },
      { conversationId: 'c:9', author: 'p:3' },
    ];
    const inserted: Array<{ table: string; doc: any }> = [];
    const query = (table: string) => ({
      withIndex: (_index: string, range: (q: any) => any) => {
        const eqs: Record<string, unknown> = {};
        const q = { eq: (field: string, value: unknown) => ((eqs[field] = value), q) };
        range(q);
        return {
          collect: async () =>
            table === 'messages' ? stored.filter((m) => m.conversationId === eqs.conversationId) : [],
        };
      },
    });
    const db = {
      get: async () => before,
      query,
      insert: async (table: string, doc: any) => inserted.push({ table, doc }),
      replace: async () => {},
    };
    await Game.saveDiff({ db } as any, 'world' as any, game.takeDiff());
    const archived = inserted.filter((i) => i.table === 'archivedConversations').map((i) => i.doc);
    expect(archived).toEqual([
      expect.objectContaining({ id: 'c:1', numMessages: 2, reached: 'talking', endReason: 'removed', endedBy: 'p:1' }),
    ]);
    expect(inserted.filter((i) => i.table === 'participatedTogether')).toHaveLength(2);
  });
});

describe('walking (town-5gf)', () => {
  // Walls across rows 3, 6 and 9 with one gap each, at alternate ends: a winding way down.
  const walls: Array<[number, number]> = [];
  for (let x = 0; x < SIZE; x++) {
    if (x !== SIZE - 1) walls.push([x, 3], [x, 9]);
    if (x !== 0) walls.push([x, 6]);
  }
  // Run the game loop until p:1 stops walking, as the engine does, in 100 ms ticks.
  function walk(game: Game, start: number) {
    const me = () => game.world.players.get('p:1' as any)!;
    let t = start;
    let lastMoved = start;
    let position = me().position;
    while (me().pathfinding && t < start + 10 * 60 * 1000) {
      t += 100;
      game.beginStep(t);
      game.tick(t);
      if (me().position.x !== position.x || me().position.y !== position.y) {
        position = me().position;
        lastMoved = t;
      }
    }
    return { me: me(), stoppedAt: t, lastMoved };
  }

  test('a walk that takes well over a minute still arrives', () => {
    const now = 1000;
    const game = makeGame({ players: [player('p:1', 0, 0)], walls });
    game.handleInput(now, 'moveTo', { playerId: 'p:1', destination: { x: 0, y: 11 } });
    const { me, stoppedAt } = walk(game, now);
    expect(me.position).toEqual({ x: 0, y: 11 });
    expect(me.lastStop).toBeUndefined();
    // 87 steps at 0.75 cells/s.
    expect(stoppedAt - now).toBeGreaterThan(100_000);
  });

  test('a walk blocked by another player ends after 20 s without progress, saying why', () => {
    const now = 1000;
    // p:2 stands in the only gap on the way.
    const game = makeGame({ players: [player('p:1', 0, 4), player('p:2', 0, 6)], walls });
    game.handleInput(now, 'moveTo', { playerId: 'p:1', destination: { x: 0, y: 8 } });
    const { me, stoppedAt, lastMoved } = walk(game, now);
    // As near as it gets, then waits for the way to clear before giving up.
    expect(me.position).toEqual({ x: 0, y: 5 });
    expect(stoppedAt - lastMoved).toBeGreaterThanOrEqual(20_000);
    expect(stoppedAt - lastMoved).toBeLessThanOrEqual(21_000);
    expect(me.lastStop).toEqual({ reason: 'blocked', destination: { x: 0, y: 8 }, at: stoppedAt });
  });
});
