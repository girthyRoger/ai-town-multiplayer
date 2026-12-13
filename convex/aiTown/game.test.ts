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
}) {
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
      objectTiles: [emptyLayer()],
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
    // Crossed invite: the second is refused, and the error names the busy invitee.
    expect(() =>
      game.handleInput(now, 'startConversation', { playerId: 'p:3', invitee: 'p:1' }),
    ).toThrow('Player p:1 already has an invite or conversation');

    game.handleInput(now, 'acceptInvite', { playerId: 'p:2', conversationId: 'c:100' });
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
