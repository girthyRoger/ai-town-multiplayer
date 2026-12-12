import { Game } from './game';
import { HUMAN_IDLE_TOO_LONG, INVITE_TIMEOUT } from '../constants';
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
