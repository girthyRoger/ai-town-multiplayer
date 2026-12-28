import { perceptionEvents, snapshot } from './perception';
import { jest } from '@jest/globals';
import { Game } from './game';
import { HUMAN_IDLE_TOO_LONG, INVITE_TIMEOUT, LEAVE_WINDOW } from '../constants';
import { SerializedPlayer } from './player';
import { QUIET_END_TEXT, QUIET_NUDGE_TEXT, SerializedConversation } from './conversation';
import { SerializedAgent } from './agent';
import { LISTENER_LEASE, appendEvents, eventLogStatus, listen, makeEvent, readDelivered, streamRunning } from './eventLog';
import { memoryDb } from '../util/memoryDb.forTests';
import { clockNow, scorer } from './salience';
import { keepMemory } from '../playerMemory/store';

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
  things?: Array<{ id: string; kind: string; cells: number[][] }>;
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
      ...(opts.things ? { things: opts.things } : {}),
    },
  });
}

// Walls across rows 3, 6 and 9 with one gap each, at alternate ends: a winding way down.
const winding: Array<[number, number]> = [];
for (let x = 0; x < SIZE; x++) {
  if (x !== SIZE - 1) winding.push([x, 3], [x, 9]);
  if (x !== 0) winding.push([x, 6]);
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
  test('walks both humans in walkingOver to cells next to each other, halfway along the walk between them (town-6wn)', () => {
    const now = 1000;
    const game = makeGame({
      players: [player('p:1', 2, 2, { human: 'h', lastInput: now }), player('p:2', 12, 2)],
      conversations: [walkingOverConversation(now)],
    });
    game.tickWalkingOver(now);
    expect(game.world.players.get('p:1' as any)!.pathfinding?.destination).toEqual({ x: 6, y: 2 });
    expect(game.world.players.get('p:2' as any)!.pathfinding?.destination).toEqual({ x: 7, y: 2 });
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

  test('after an accept both stop their own walks and meet, the inviter walking elsewhere too; moving is refused until they talk (town-f08)', () => {
    const now = 1000;
    const conversation = walkingOverConversation(now);
    conversation.participants[1].status = { kind: 'invited' };
    // Both are on walks of their own: the inviter, with the invite pending, far away to the
    // south-east; the invitee to the north-east corner.
    const walk = (x: number, y: number) => ({
      destination: { x, y },
      started: now,
      state: { kind: 'needsPath' as const },
    });
    const game = makeGame({
      players: [
        player('p:1', 2, 2, { pathfinding: walk(18, 18) }),
        player('p:2', 12, 2, { pathfinding: walk(19, 0) }),
      ],
      conversations: [conversation],
    });
    let t = now;
    const step = () => {
      t += 100;
      game.beginStep(t);
      game.tick(t);
    };
    for (let i = 0; i < 20; i++) step();
    game.handleInput(t, 'acceptInvite', { playerId: 'p:2', conversationId: 'c:1' });
    expect(() =>
      game.handleInput(t, 'moveTo', { playerId: 'p:1', destination: { x: 18, y: 18 } }),
    ).toThrow();
    const accepted = t;
    while (game.world.conversations.get('c:1' as any)?.state()?.state === 'accepted' && t < accepted + 30_000) {
      step();
    }
    expect(game.world.conversations.get('c:1' as any)?.state()?.state).toBe('talking');
    // They met on the way, without either having to stop: well within the time a chase took.
    expect(t - accepted).toBeLessThan(15_000);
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

    const { db, rows } = memoryDb();
    await db.insert('worlds', { _id: 'world', ...before });
    for (const [conversationId, author] of [['c:1', 'p:2'], ['c:1', 'p:1'], ['c:9', 'p:3']]) {
      await db.insert('messages', { worldId: 'world', conversationId, author });
    }
    await Game.saveDiff({ db } as any, 'world' as any, game.takeDiff());
    expect(rows('archivedConversations')).toEqual([
      expect.objectContaining({ id: 'c:1', numMessages: 2, reached: 'talking', endReason: 'removed', endedBy: 'p:1' }),
    ]);
    expect(rows('participatedTogether')).toHaveLength(2);
  });
});

describe('event log (town-s9n, town-c3a)', () => {
  // A game whose every step is saved, as the engine does, to an in-memory database; players are
  // told what happens through `listen`, like `town listen`.
  async function town(
    players: SerializedPlayer[],
    names: Record<string, string>,
    walls?: Array<[number, number]>,
  ) {
    const game = makeGame({ players, walls });
    const { db, rows } = memoryDb();
    await db.insert('worlds', { _id: 'world', ...game.world.serialize() });
    for (const [playerId, name] of Object.entries(names)) {
      await db.insert('playerDescriptions', { worldId: 'world', playerId, name, description: '', character: 'f1' });
    }
    let now = 1000;
    const save = () => Game.saveDiff({ db } as any, 'world' as any, game.takeDiff());
    const input = async (name: any, args: any) => {
      game.handleInput(now, name, args);
      await save();
    };
    // The game loop for a second at a time (100 ms ticks), saved after each second.
    const run = async (seconds: number) => {
      for (let s = 0; s < seconds; s++) {
        game.beginStep(now);
        for (let i = 0; i < 10; i++) game.tick((now += 100));
        await save();
      }
    };
    const walk = async (playerId: string, x: number, y: number) => {
      await input('moveTo', { playerId, destination: { x, y } });
      while (game.world.players.get(playerId as any)!.pathfinding) await run(1);
    };
    const listenAs = (player: string, opts: Partial<Parameters<typeof listen>[1]> = {}) =>
      listen(db as any, { worldId: 'world' as any, player, listener: 'once', follow: false, ...opts });
    // A one-shot check: what's new, which is then delivered.
    const check = async (player: string) => {
      const r = await listenAs(player);
      if (r.status !== 'ok') throw new Error(r.status);
      await listenAs(player, { after: r.upTo, done: true });
      return r.events.map(told);
    };
    // Game time passing in long ticks (needs run down by the time since the last tick), the
    // players named keeping themselves from being removed as idle.
    const advance = async (ms: number, active: string[] = []) => {
      for (let left = ms; left > 0; left -= HUMAN_IDLE_TOO_LONG / 2) {
        for (const playerId of active) game.handleInput(now, 'touch', { playerId });
        game.tick((now += Math.min(left, HUMAN_IDLE_TOO_LONG / 2)));
        await save();
      }
    };
    return { game, db, rows, input, run, walk, listenAs, check, advance, clock: () => now };
  }
  // An event as a short line: number, kind, who, and what.
  const told = (e: any) =>
    [e.seq, e.kind, e.with?.name, e.reason ?? e.text, e.kind === 'inView' && e.wakes ? '(wakes)' : undefined]
      .filter((x) => x !== undefined && x !== null)
      .join(' ');

  test("each player is told what happens to them once, in order and numbered, nothing lost between checks and never their own actions; the game's history keeps each event once", async () => {
    // Tess (h1) and Theo (h2) are CLI players; Rosa is not. All three are in view of each other.
    const t = await town(
      [player('p:1', 2, 2, { human: 'h1' }), player('p:2', 3, 2, { human: 'h2' }), player('p:3', 4, 4)],
      { 'p:1': 'Tess', 'p:2': 'Theo', 'p:3': 'Rosa' },
    );
    await t.input('startConversation', { playerId: 'p:2', invitee: 'p:1' }); // c:100
    // Rosa's invite starts and ends before Tess checks.
    await t.input('startConversation', { playerId: 'p:3', invitee: 'p:1' }); // c:101
    await t.input('leaveConversation', { playerId: 'p:3', conversationId: 'c:101' });
    expect(await t.check('h1')).toEqual(['1 invited Theo', '2 invited Rosa', '3 ended Rosa withdrawn']);
    expect(await t.check('p:3')).toEqual([]);

    await t.input('acceptInvite', { playerId: 'p:1', conversationId: 'c:100' });
    await t.run(2);
    await t.input('leaveConversation', {
      playerId: 'p:2',
      conversationId: 'c:100',
      message: { text: 'Bye!', messageUuid: 'u1' },
    });
    await t.input('leaveConversation', { playerId: 'p:1', conversationId: 'c:100' });
    expect(await t.check('h1')).toEqual(['4 talking Theo', '5 message Theo Bye!', '6 partnerLeft Theo']);
    expect(await t.check('h1')).toEqual([]);
    expect(await t.check('h2')).toEqual(['1 accepted Tess', '2 talking Tess']);

    // Each event once in the history, with who was told (nobody, for an ending both caused).
    expect(t.rows('gameEvents').map((e) => [e.kind, e.to])).toEqual([
      ['invited', ['p:1']],
      ['invited', ['p:1']],
      ['ended', ['p:1']],
      ['accepted', ['p:2']],
      ['talking', ['p:2', 'p:1']],
      ['message', ['p:1']],
      ['partnerLeft', ['p:1']],
      ['ended', []],
    ]);

    // A player's own list keeps their last 500 events; the history keeps them all.
    const many = Array.from({ length: 510 }, () => makeEvent({ kind: 'outOfView', viewer: 'p:3', other: 'p:1' }, ['p:3']));
    await appendEvents(t.db as any, 'world' as any, many, (id) => id);
    const rosas = t.rows('playerEvents').filter((r) => r.player === 'p:3');
    expect([rosas.length, rosas[0].seq, rosas[rosas.length - 1].seq]).toEqual([500, 11, 510]);
    expect(t.rows('gameEvents')).toHaveLength(518);
  });

  test('checking now and then, a passer-by who came and went is left out; a follower is told each coming and going', async () => {
    // Tess stands in a corner; Theo walks into view and stays; Rosa walks past and away again.
    const t = await town(
      [player('p:1', 1, 1, { human: 'h1' }), player('p:2', 18, 1), player('p:3', 18, 18)],
      { 'p:1': 'Tess', 'p:2': 'Theo', 'p:3': 'Rosa' },
    );
    await t.walk('p:2', 9, 1);
    await t.walk('p:3', 5, 5);
    await t.walk('p:3', 18, 18);
    // Checking now and then (read without moving on, so the follower sees the same history).
    const once = await t.listenAs('h1');
    expect(once.status === 'ok' && once.events.map(told)).toEqual(['1 inView Theo (wakes)']);
    await t.listenAs('h1', { done: true });
    const followed = await t.listenAs('h1', { listener: 'f', follow: true });
    expect(followed.status === 'ok' && followed.events.map(told)).toEqual([
      '1 inView Theo (wakes)',
      '2 inView Rosa (wakes)',
      '3 outOfView Rosa',
    ]);
    await t.listenAs('h1', { listener: 'f', follow: true, done: true });
    // What the follower was sent isn't told again to a check after it (town-hld.23).
    expect(await t.check('h1')).toEqual([]);

    // Rosa comes into view and stays: told; when she goes, she is told about going.
    await t.walk('p:3', 5, 5);
    expect(await t.check('h1')).toEqual(['4 inView Rosa (wakes)']);
    await t.walk('p:3', 18, 18);
    expect(await t.check('h1')).toEqual(['5 outOfView Rosa']);
  });

  test('one listener per player: another is refused while it follows, --replace takes over after the last event delivered, and a listener that is gone never blocks', async () => {
    const { db } = memoryDb();
    const worldId = 'world' as any;
    let clock = 1_000_000;
    const now = jest.spyOn(Date, 'now').mockImplementation(() => clock);
    try {
      const add = (n: number) =>
        appendEvents(db as any, worldId, Array.from({ length: n }, () => makeEvent({ kind: 'outOfView', viewer: 'p:1', other: 'p:2' }, ['p:1'])), () => 'h1');
      const as = (listener: string, opts: any = {}) =>
        listen(db as any, { worldId, player: 'h1', listener, follow: true, ...opts }) as Promise<any>;
      const seqs = (r: any) => r.events.map((e: any) => e.seq);
      await add(3);
      expect(seqs(await as('A'))).toEqual([1, 2, 3]);
      // A delivered 1-3 (it says so with its next read).
      clock += 1000;
      expect(seqs(await as('A', { renew: true, after: 3 }))).toEqual([]);
      await add(2);
      expect(await as('B')).toMatchObject({ status: 'busy', since: 1_000_000, delivered: 3 });
      expect(await as('C', { follow: false })).toMatchObject({ status: 'busy' });
      // B takes over and resumes after event 3: nothing is repeated; A learns it was replaced.
      expect(seqs(await as('B', { replace: true }))).toEqual([4, 5]);
      expect(await as('A', { renew: true, after: 3 })).toEqual({ status: 'replaced', by: 'follower' });
      // B is killed after delivering 4 and 5; once its lease runs out it blocks nobody, and the
      // next listener resumes after event 5.
      await as('B', { renew: true, after: 5 });
      await add(1);
      clock += LISTENER_LEASE + 1;
      expect(seqs(await as('D'))).toEqual([6]);
      // A second follower is still refused, but a one-shot `listen` takes over from D
      // (town-6lf): it carries on after the last event D delivered, and D learns a one-shot took
      // over.
      await as('D', { renew: true, after: 6 });
      await add(1);
      expect(await as('E')).toMatchObject({ status: 'busy', delivered: 6 });
      const once = await as('F', { follow: false, replace: true });
      expect(once).toMatchObject({ status: 'ok', cursor: 6, tookOver: { delivered: 6 } });
      expect(seqs(once)).toEqual([7]);
      expect(await as('D', { renew: true, after: 6 })).toEqual({ status: 'replaced', by: 'oneShot' });
      await as('F', { follow: false, done: true, after: 7 });
      // A follower whose player has left the town holds nothing (town-bdq): it isn't following
      // and blocks nobody.
      await as('G');
      await as('G', { renew: true, after: 7, release: true });
      expect(await eventLogStatus(db as any, worldId, 'h1')).toMatchObject({ following: false, delivered: 7 });
      expect(await as('H')).toMatchObject({ status: 'ok', cursor: 7 });
    } finally {
      now.mockRestore();
    }
  });

  test('a stream that can step aside (town-hld.1): a one-shot pauses it, every event is delivered once, and the stream carries on after', async () => {
    const { db } = memoryDb();
    const worldId = 'world' as any;
    let clock = 1_000_000;
    const now = jest.spyOn(Date, 'now').mockImplementation(() => clock);
    try {
      const add = (n: number) =>
        appendEvents(db as any, worldId, Array.from({ length: n }, () => makeEvent({ kind: 'outOfView', viewer: 'p:1', other: 'p:2' }, ['p:1'])), () => 'h1');
      const as = (listener: string, opts: any = {}) =>
        listen(db as any, { worldId, player: 'h1', listener, follow: true, pausable: true, ...opts }) as Promise<any>;
      const seqs = (r: any) => r.events.map((e: any) => e.seq);
      const once = (listener: string, opts: any = {}) => as(listener, { follow: false, ...opts });
      await add(2);
      expect(seqs(await as('S'))).toEqual([1, 2]);
      expect(await streamRunning(db as any, worldId, 'h1')).toBe(true);
      // Two one-shots in a row: each delivers what is new, and the stream only waits meanwhile.
      for (const [o, first, last] of [['O1', 3, 3], ['O2', 4, 5]] as const) {
        await add(last - first + 1);
        clock += 1000;
        const r = await once(o, { replace: true, after: first - 1 });
        // (A one-shot collapses passers-by, so it says how far it delivered rather than each event.)
        expect(r).toMatchObject({ status: 'ok', cursor: first - 1, upTo: last, tookOver: { paused: true } });
        expect(await as('S', { renew: true, after: first - 1 })).toEqual({ status: 'paused' });
        expect(await streamRunning(db as any, worldId, 'h1')).toBe(true);
        await once(o, { done: true, after: last });
      }
      // Delivery is back with the stream, after the one-shots' last event: nothing twice, none lost.
      await add(1);
      expect(seqs(await as('S', { renew: true, after: 2 }))).toEqual([6]);
      // A one-shot that dies without letting go: once its lease runs out the stream takes over again.
      await add(1);
      await once('O3', { replace: true, after: 6 });
      clock += LISTENER_LEASE + 1;
      expect(seqs(await as('S', { renew: true, after: 6 }))).toEqual([7]);
      // A one-shot started just after the stream was sent something, before the stream next asks
      // (town-hld.23): it starts after what the stream was sent, so nothing is told twice.
      await add(1);
      expect(seqs(await as('S', { renew: true, after: 7 }))).toEqual([8]);
      // It is also told the stream woke the player just now, so it needn't wait for something newer.
      expect(await once('O5', { replace: true, after: 7 })).toMatchObject({ status: 'ok', cursor: 8, events: [], tookOver: { paused: true, woke: { upTo: 8, at: clock } } });
      await once('O5', { done: true, after: 8 });
      // Told once: a one-shot moments later isn't told again.
      expect((await once('O6', { replace: true, after: 8 })).tookOver.woke).toBeUndefined();
      await once('O6', { done: true, after: 8 });
      // Nor is one started more than ten seconds after the stream's wake.
      await add(1);
      expect(seqs(await as('S', { renew: true, after: 8 }))).toEqual([9]);
      clock += 5_000;
      await as('S', { renew: true, after: 9 });
      clock += 5_500;
      expect((await once('O7', { replace: true, after: 9 })).tookOver.woke).toBeUndefined();
      await once('O7', { done: true, after: 9 });
      // An older one-shot (not pausable) still stops the stream, as before.
      await once('O4', { replace: true, after: 9, pausable: undefined });
      expect(await as('S', { renew: true, after: 9 })).toEqual({ status: 'replaced', by: 'oneShot' });
    } finally {
      now.mockRestore();
    }
  });

  test('a quiet conversation (town-a6y): after a minute of silence both are told, and after another it ends, telling both why', async () => {
    const t = await town([player('p:1', 2, 2, { human: 'h1' }), player('p:2', 3, 2, { human: 'h2' })], {
      'p:1': 'Clover',
      'p:2': 'Rowan',
    });
    await t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
    await t.input('acceptInvite', { playerId: 'p:2', conversationId: 'c:100' });
    await t.run(1);
    // Clover says something that sounds like a goodbye; Rowan doesn't answer.
    await t.input('finishSendingMessage', { playerId: 'p:1', conversationId: 'c:100', timestamp: t.clock() });
    await t.check('h1');
    await t.check('h2');
    await t.run(58);
    expect(await t.check('h1')).toEqual([]);
    await t.run(2);
    const nudge = `The town ${QUIET_NUDGE_TEXT}`;
    expect(await t.check('h1')).toEqual([`3 message ${nudge}`]);
    expect(await t.check('h2')).toEqual([`3 message ${nudge}`]);
    // Saying something starts the silence over: told again a minute after it, not before.
    await t.input('finishSendingMessage', { playerId: 'p:2', conversationId: 'c:100', timestamp: t.clock() });
    await t.run(59);
    expect(await t.check('h2')).toEqual([]);
    await t.run(2);
    expect(await t.check('h2')).toEqual([`4 message ${nudge}`]);
    // Still quiet a minute later: it ends on its own, and both are told why.
    await t.run(60);
    const end = `message The town ${QUIET_END_TEXT}`;
    expect(await t.check('h1')).toEqual([`4 message ${nudge}`, `5 ${end}`, '6 ended Rowan timedOut']);
    expect(await t.check('h2')).toEqual([`5 ${end}`, '6 ended Clover timedOut']);
    expect(t.game.world.conversations.size).toBe(0);
  });

  test('accepted players meet on the shortest walk round obstacles, given the time that walk needs; walks to meet are never reported as their own (town-6wn)', async () => {
    // Rosa and Mabel are on either side of three walls: the way round is 87 cells long.
    const t = await town(
      [player('p:1', 0, 0, { human: 'h1' }), player('p:2', 0, 11, { human: 'h2' }), player('p:3', 19, 0, { human: 'h3' })],
      { 'p:1': 'Rosa', 'p:2': 'Mabel', 'p:3': 'Theo' },
      winding,
    );
    const rosa = () => t.game.world.players.get('p:1' as any)!;
    // What each is told about invites, conversations and walks (not who comes into view).
    const news = async (h: string) =>
      (await t.check(h)).map((e) => e.replace(/^\d+ /, '')).filter((e) => !/^(inView|outOfView)/.test(e));
    // Rosa invites Theo and is walked towards him while he decides. He declines: that walk stops
    // there and then, and she is told only that he declined.
    await t.input('startConversation', { playerId: 'p:1', invitee: 'p:3' }); // c:100
    await t.run(3);
    expect(rosa().pathfinding?.meeting).toBe('c:100');
    await t.input('rejectInvite', { playerId: 'p:3', conversationId: 'c:100' });
    expect(rosa().pathfinding).toBeUndefined();
    await t.run(20);
    expect(await news('h1')).toEqual(['ended Theo declined']);

    // Mabel invites Rosa, who accepts. The straight line between them crosses the walls; they
    // meet halfway along the way round, which takes longer than the minute an invite waits.
    await t.input('startConversation', { playerId: 'p:2', invitee: 'p:1' }); // c:101
    await t.input('acceptInvite', { playerId: 'p:1', conversationId: 'c:101' });
    const accepted = t.clock();
    const meeting = t.game.world.conversations.get('c:101' as any)!;
    expect(meeting.meetBy! - accepted).toBeGreaterThan(INVITE_TIMEOUT);
    while (meeting.state()?.state === 'accepted' && t.clock() < accepted + 3 * 60_000) {
      await t.run(1);
    }
    expect(t.game.world.conversations.get('c:101' as any)?.state()?.state).toBe('talking');
    expect(await news('h1')).toEqual(['invited Mabel', 'talking Mabel']);
    expect(await news('h2')).toEqual(['accepted Rosa', 'talking Rosa']);
  });

  describe('with someone standing between the two (town-s8l)', () => {
    // Bram and Rosa in one row with Tess between them; the row above is closed, and the one below too if `corridor`.
    const between = async (corridor: boolean) => {
      const rows = corridor ? [4, 6] : [4];
      const t = await town(
        [player('p:1', 5, 5, { human: 'h1' }), player('p:2', 7, 5, { human: 'h2' }), player('p:3', 6, 5, { human: 'h3' })],
        { 'p:1': 'Bram', 'p:2': 'Rosa', 'p:3': 'Tess' },
        rows.flatMap((y) => Array.from({ length: SIZE }, (_, x): [number, number] => [x, y])),
      );
      await t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
      await t.input('acceptInvite', { playerId: 'p:2', conversationId: 'c:100' });
      return { ...t, state: () => t.game.world.conversations.get('c:100' as any)?.state()?.state };
    };

    test('they meet on a way round, and nobody moves who stands there', async () => {
      const t = await between(false);
      await t.run(10);
      expect([t.state(), t.game.world.players.get('p:3' as any)!.position]).toEqual(['talking', { x: 6, y: 5 }]);
    });

    test('where there is no way round they can still agree, and meet once the way is clear', async () => {
      const t = await between(true);
      await t.run(10);
      expect(t.state()).toBe('accepted');
      t.game.world.players.get('p:3' as any)!.position = { x: 15, y: 5 };
      await t.run(10);
      expect(t.state()).toBe('talking');
    });
  });

  test('crossed invites (town-10c): two players inviting each other at the same moment end up in one conversation, both walk round the lake and meet', async () => {
    // A lake between Rowan, on its north shore, and Sorrel, on its south shore.
    const lake: Array<[number, number]> = [];
    for (let x = 2; x <= 17; x++) for (let y = 6; y <= 13; y++) lake.push([x, y]);
    const t = await town(
      [player('p:1', 9, 2, { human: 'h1' }), player('p:2', 9, 17, { human: 'h2' })],
      { 'p:1': 'Rowan', 'p:2': 'Sorrel' },
      lake,
    );
    // Both invites reach the engine in the same step: Sorrel's first.
    t.game.handleInput(t.clock(), 'startConversation', { playerId: 'p:2', invitee: 'p:1' });
    await t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
    expect([...t.game.world.conversations.keys()]).toEqual(['c:100']);
    const meeting = t.game.world.conversations.get('c:100' as any)!;
    expect(meeting.state()?.state).toBe('accepted');
    await t.run(1);
    for (const id of ['p:1', 'p:2']) {
      expect(t.game.world.players.get(id as any)!.pathfinding?.meeting).toBe('c:100');
    }
    const accepted = t.clock();
    while (meeting.state()?.state === 'accepted' && t.clock() < accepted + 2 * 60_000) await t.run(1);
    expect(t.game.world.conversations.get('c:100' as any)?.state()?.state).toBe('talking');
    const news = async (h: string) =>
      (await t.check(h)).map((e) => e.replace(/^\d+ /, '')).filter((e) => !/^(inView|outOfView)/.test(e));
    expect(await news('h1')).toEqual(['invited Sorrel', 'talking Sorrel']);
    expect(await news('h2')).toEqual(['accepted Rowan', 'talking Rowan']);
    // Nothing ended on the way: no invite of either was closed or timed out.
    expect(t.rows('archivedConversations')).toEqual([]);
  });

  test('hunger (town-3xm.1): runs down from 100 to 0 in 30 minutes of game time, says hungry and starving once each, at 0 does nothing more (town-eno.2), and is kept with the token when the player leaves', async () => {
    const MIN = 60_000;
    // Tess (a CLI player) talks with Theo; Theo and Rosa are built-in characters, with no hunger.
    const t = await town(
      [player('p:1', 2, 2, { hunger: { value: 100 } }), player('p:2', 3, 2), player('p:3', 4, 4)],
      { 'p:1': 'Tess', 'p:2': 'Theo', 'p:3': 'Rosa' },
    );
    const tokenId = await t.db.insert('characters', { name: 'Tess', owner: 'tess@example.com' });
    t.game.world.players.get('p:1' as any)!.human = tokenId;
    const tess = () => t.game.world.players.get('p:1' as any)!;
    const told = async (player: string) => {
      const r = await t.listenAs(player);
      if (r.status !== 'ok') throw new Error(r.status);
      await t.listenAs(player, { after: r.upTo, done: true });
      return r.events.map((e: any) => [e.kind, e.state ?? e.reason ?? e.wakesIn, e.hunger].filter((x) => x !== undefined).join(' '));
    };
    // Game time since hunger started running down (the first tick), both staying active.
    await t.run(1);
    const start = t.game.lastTick!;
    const at = (ms: number) => t.advance(start + ms - t.game.lastTick!, ['p:1']);
    await at(15 * MIN - 1000);
    expect(await told(tokenId)).toEqual([]);
    await at(15 * MIN + 1000);
    await at(22.5 * MIN + 1000);
    expect(await told(tokenId)).toEqual(['hunger hungry 50', 'hunger starving 25']);
    expect(t.game.world.players.get('p:2' as any)!.hunger).toBeUndefined();

    // Tess is talking with Theo when it runs out.
    await at(29 * MIN);
    await t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
    await t.input('acceptInvite', { playerId: 'p:2', conversationId: 'c:100' });
    await t.run(2);
    expect(await told(tokenId)).toEqual(['accepted', 'talking']);

    // At 0 nothing happens to her: she talks on, can move, and stays starving, told nothing more.
    await at(30 * MIN + 1000);
    expect(tess().hunger).toEqual({ value: 0, level: 2 });
    // (The quiet and the message are the town's own: nobody has spoken for a minute.)
    expect(await told(tokenId)).toEqual(['message']);
    expect(await told('p:2')).toEqual(['invited', 'talking', 'quiet', 'message']);
    expect(t.game.world.activeConversation('p:1' as any)?.state()?.state).toBe('talking');
    await t.input('leaveConversation', { playerId: 'p:1', conversationId: 'c:100' });
    await t.input('moveTo', { playerId: 'p:1', destination: { x: 9, y: 9 } });
    expect(tess().pathfinding).toBeDefined();
    await at(35 * MIN);
    expect(tess().fainted).toBe(false);

    // Leaving keeps her hunger with her token.
    await t.input('leave', { playerId: 'p:1' });
    expect((await t.db.get(tokenId)).hunger).toEqual({ value: 0, level: 2 });
  });
});

describe('needs (town-a4x.1)', () => {
  test('social runs down like hunger and is filled by each message in your own conversation; both meters get worse at 50 and 25 and better only at 60 and 35; CLIs on contract 0.4 are told bands only, older ones nothing new', async () => {
    const MIN = 60_000;
    const game = makeGame({
      players: [
        player('p:1', 2, 2, { hunger: { value: 100 }, social: { value: 56.5 } }),
        player('p:2', 3, 2, { hunger: { value: 100 }, social: { value: 86.7 } }),
        player('p:3', 4, 4),
      ],
    });
    const { db } = memoryDb();
    // Tess's CLI speaks contract 0.4 (stored by join and listen); Theo's is older.
    const tess = await db.insert('characters', { name: 'Tess', owner: 'tess@example.com', contract: '0.4.0' });
    const theo = await db.insert('characters', { name: 'Theo', owner: 'theo@example.com' });
    game.world.players.get('p:1' as any)!.human = tess;
    game.world.players.get('p:2' as any)!.human = theo;
    await db.insert('worlds', { _id: 'world', ...game.world.serialize() });
    let now = 1000;
    const save = () => Game.saveDiff({ db } as any, 'world' as any, game.takeDiff());
    const step = async (ms: number) => {
      for (const playerId of ['p:1', 'p:2']) game.handleInput(now, 'touch', { playerId });
      game.tick((now += ms));
      await save();
    };
    const input = async (name: any, args: any) => {
      game.handleInput(now, name, args);
      await save();
    };
    const read = async (key: string, bandsOnly: boolean, deliver: boolean) => {
      const r = await listen(db as any, { worldId: 'world' as any, player: key, listener: 'l', follow: false, tell: { bandsOnly } });
      if (r.status !== 'ok') throw new Error(r.status);
      if (deliver) await listen(db as any, { worldId: 'world' as any, player: key, listener: 'l', follow: false, after: r.upTo, done: true });
      return r.events
        .filter((e: any) => ['social', 'hunger', 'fainted', 'woke'].includes(e.kind))
        .map((e: any) => [e.kind, e.state, e.hunger, e.wakesIn].filter((x) => x !== undefined).join(' '));
    };
    const p = (id: string) => game.world.players.get(id as any)!;
    await step(100);

    // 56.5 to 50 takes 6 minutes of game time: lonely, told once, as a band.
    for (let i = 0; i < 12; i++) await step(MIN / 2);
    await step(1000);
    expect(p('p:1').social).toMatchObject({ level: 1 });
    expect(await read(tess, false, false)).toEqual([]); // an older CLI isn't told
    expect(await read(tess, true, true)).toEqual(['social lonely']);
    expect(p('p:3').social).toBeUndefined(); // built-in characters have none

    // Talking: each message, sent or received, adds 8 to both; better again only at 60.
    await input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
    await input('acceptInvite', { playerId: 'p:2', conversationId: 'c:100' });
    for (let i = 0; i < 5 && p('p:1').pathfinding !== undefined; i++) await step(500);
    await step(500);
    const said = (playerId: string) => input('finishSendingMessage', { playerId, conversationId: 'c:100', timestamp: now });
    await said('p:1'); // about 58: still lonely
    expect(p('p:1').social).toMatchObject({ level: 1 });
    await said('p:2'); // about 66: fine again
    expect(p('p:1').social).toMatchObject({ level: 0 });
    // Theo, at 80 after the same 6 minutes, got 8 for each line too.
    expect(p('p:2').social!.value).toBeCloseTo(96, 0);

    // Hunger has the same bands: hungry at 50 and no second notice on the way down while it
    // stays below 60; on contract 0.4, no numbers.
    p('p:1').hunger = { value: 50.5, level: 0 };
    await step(MIN);
    p('p:1').hunger!.value = 58;
    await step(MIN);
    expect(await read(tess, true, true)).toEqual(['hunger hungry']);
    p('p:1').hunger = { value: 0.01, level: 2 };
    await step(MIN);
    // At 0 nothing more is told: nobody faints (town-eno.2).
    expect(p('p:1').hunger).toEqual({ value: 0, level: 2 });
    expect(await read(tess, true, false)).toEqual([]);
    expect(await read(tess, false, true)).toEqual([]);

    // An older CLI's list never holds the new kinds, so nothing counts as waiting for it.
    p('p:2').social = { value: 50.5, level: 0 };
    await step(MIN);
    expect(p('p:2').social).toMatchObject({ level: 1 });
    expect(await read(theo, true, false)).toEqual([]);

    // A host sets a meter: the band its value gives, without history.
    await input('setSocial', { playerId: 'p:2', value: 55 });
    expect(p('p:2').social).toEqual({ value: 55, level: 0 });
    await input('setHunger', { playerId: 'p:2', value: 20 });
    expect(p('p:2').hunger).toEqual({ value: 20, level: 2 });

    // Leaving keeps social with the character, as hunger.
    await input('leave', { playerId: 'p:2' });
    expect((await db.get(theo)).social).toMatchObject({ level: 0 });
  });
});

describe('commitment (town-a4x.4)', () => {
  test('a wait ends when its condition is perceived or after a while, told each time; doing anything else ends it untold; a walk or meal carries its reason until it ends', async () => {
    const MIN = 60_000;
    // Tess and Theo are CLI players; Theo starts far out of Tess's view.
    const game = makeGame({ players: [player('p:1', 1, 1, { human: 'h1' }), player('p:2', 18, 18, { human: 'h2' })] });
    const { db } = memoryDb();
    await db.insert('worlds', { _id: 'world', ...game.world.serialize() });
    await db.insert('characters', { _id: 'h1', name: 'Tess', contract: '0.4.0' });
    let now = 1000;
    const save = () => Game.saveDiff({ db } as any, 'world' as any, game.takeDiff());
    const input = async (name: any, args: any) => {
      game.handleInput(now, name, args);
      await save();
    };
    const run = async (ms: number) => {
      for (let t = 0; t < ms; t += 500) {
        for (const playerId of ['p:1', 'p:2']) game.handleInput(now, 'touch', { playerId });
        game.tick((now += 500));
      }
      await save();
    };
    const told = async () => {
      const r = await listen(db as any, { worldId: 'world' as any, player: 'h1', listener: 'l', follow: false, tell: { bandsOnly: true } });
      if (r.status !== 'ok') throw new Error(r.status);
      await listen(db as any, { worldId: 'world' as any, player: 'h1', listener: 'l', follow: false, after: r.upTo, done: true });
      return r.events.filter((e: any) => e.kind === 'waitEnded').map((e: any) => `${e.reason} ${e.waited}`);
    };
    const tess = () => game.world.players.get('p:1' as any)!;

    // Until someone comes: Theo walks into view.
    await input('wait', { playerId: 'p:1', condition: { kind: 'someone', seen: [] }, because: 'meeting a friend' });
    expect(tess().commitment).toMatchObject({ kind: 'wait', because: 'meeting a friend' });
    await input('moveTo', { playerId: 'p:2', destination: { x: 6, y: 6 } });
    for (let i = 0; i < 60 && tess().commitment; i++) await run(1000);
    expect(await told()).toEqual(['condition until someone comes']);
    expect(tess().commitment).toBeUndefined();

    // For a while: 5 minutes of game time, then it ends by itself.
    await input('wait', { playerId: 'p:1', condition: { kind: 'while' } });
    await run(4 * MIN);
    expect(await told()).toEqual([]);
    await run(MIN + 1000);
    expect(await told()).toEqual(['timedOut for a while']);

    // Anything else ends a wait, untold; a walk carries its label and reason until it arrives.
    await input('wait', { playerId: 'p:1', condition: { kind: 'while' } });
    await input('moveTo', { playerId: 'p:1', destination: { x: 3, y: 1 }, label: 'the well', because: 'thirsty' });
    expect(tess().commitment).toMatchObject({ kind: 'walk', label: 'the well', because: 'thirsty' });
    for (let i = 0; i < 20 && tess().pathfinding; i++) await run(500);
    expect(tess().commitment).toBeUndefined();
    expect(await told()).toEqual([]);
  });
});

describe('walking (town-5gf)', () => {
  const walls = winding;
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

describe('berry bushes (town-3xm.2)', () => {
  test('eating fills the meter by 5 a second until full, one eater at a time; the bush runs out after half a meal (town-ryd.6), goes bare and regrows after 20 minutes (town-8lk.5 criterion 1); moving stops eating', () => {
    const MIN = 60_000;
    const bush = { id: 'bush:1', kind: 'berry bush', cells: [[5, 5], [6, 5], [7, 5], [5, 6], [6, 6], [7, 6]] };
    const game = makeGame({
      // Tess at the bush's north side, Una at its east side, Vic far away.
      players: [player('p:1', 6, 4, { hunger: { value: 70 } }), player('p:2', 8, 5, { hunger: { value: 40 } }), player('p:3', 15, 15, { hunger: { value: 40 } })],
      walls: bush.cells as Array<[number, number]>,
      things: [bush],
    });
    let now = 1000;
    game.tick(now);
    const tick = (ms: number) => {
      for (let left = ms; left > 0; left -= 100) game.tick((now += Math.min(100, left)));
    };
    const input = (name: any, args: any) => game.handleInput(now, name, args);
    const hunger = (id: string) => Math.round(game.world.players.get(id as any)!.hunger!.value);
    const told = (id: string) =>
      game.events.splice(0).filter((e) => e.data.kind === 'stoppedEating' && e.data.playerId === id).map((e: any) => `${e.data.reason} ${Math.round(e.data.hunger)}`);

    // Out of reach: refused. Next to it: eating, 5 points a second.
    expect(() => input('eat', { playerId: 'p:3', thingId: 'bush:1' })).toThrow('Not next to');
    input('eat', { playerId: 'p:1', thingId: 'bush:1' });
    expect(() => input('eat', { playerId: 'p:2', thingId: 'bush:1' })).toThrow('Someone else');
    tick(4_000);
    expect(hunger('p:1')).toBe(90);
    // Full after 6 s (70 to 100): she stops by herself; the bush has 20 left.
    tick(2_100);
    expect(hunger('p:1')).toBe(100);
    expect(told('p:1')).toEqual(['full 100']);
    expect(game.world.things.get('bush:1')).toMatchObject({ berries: expect.closeTo(20, 0) });

    // Una eats the rest in 4 s: the bush is bare, and stays bare for 20 minutes.
    input('eat', { playerId: 'p:2', thingId: 'bush:1' });
    tick(4_100);
    expect(hunger('p:2')).toBeGreaterThanOrEqual(59);
    expect(told('p:2')).toEqual([`bare ${hunger('p:2')}`]);
    expect(() => input('eat', { playerId: 'p:2', thingId: 'bush:1' })).toThrow('bare');
    tick(20 * MIN - 1_000);
    expect(game.world.things.get('bush:1')?.berries).toBe(0);
    tick(1_000);
    expect(game.world.things.has('bush:1')).toBe(false);

    // Eating again, then walking away: eating stops.
    input('eat', { playerId: 'p:2', thingId: 'bush:1' });
    tick(1_000);
    input('moveTo', { playerId: 'p:2', destination: { x: 12, y: 12 } });
    expect(told('p:2')).toEqual([expect.stringMatching(/^moved /)]);
    expect(game.world.players.get('p:2' as any)!.eating).toBeUndefined();
  });

  test('a bush saved with more berries than a full one holds now is eaten down and goes bare like any other (town-ryd.6)', () => {
    const game = makeGame({
      players: [player('p:1', 6, 4, { hunger: { value: 20 } })],
      things: [{ id: 'bush:1', kind: 'berry bush', cells: [[6, 5]] }],
    });
    game.world.things.set('bush:1', { id: 'bush:1', berries: 70 });
    let now = 1000;
    game.tick(now);
    game.handleInput(now, 'eat', { playerId: 'p:1', thingId: 'bush:1' });
    for (let i = 0; i < 101; i++) game.tick((now += 100));
    expect(game.world.things.get('bush:1')).toMatchObject({ berries: 0, bareFor: expect.any(Number) });
    expect(Math.round(game.world.players.get('p:1' as any)!.hunger!.value)).toBe(70);
    expect(game.events.filter((e) => e.data.kind === 'stoppedEating')).toMatchObject([{ data: { reason: 'bare' } }]);
  });
});

describe('perception (town-a4x.7)', () => {
  test('a CLI player overhears lines said near them, is told of a conversation within earshot, of someone in view starting or stopping what they do (heading and what lies ahead, never where they mean to go), and of a bush in view getting its berries back; older CLIs are told none of it', async () => {
    const now0 = 1000;
    const talking: SerializedConversation = {
      id: 'c:1',
      creator: 'p:2',
      created: now0,
      numMessages: 0,
      participants: [
        { playerId: 'p:2', invited: now0, status: { kind: 'participating', started: now0 } },
        { playerId: 'p:3', invited: now0, status: { kind: 'participating', started: now0 } },
      ],
    };
    // Tess listens. Rowan and Sorrel talk 3 cells east of her; Una stands 6 cells south; Vic (a CLI
    // player) is out of earshot of the talk, 12 cells south of it; a bare bush is near Tess.
    const bush = { id: 'bush:1', kind: 'berry bush', cells: [[3, 5]] };
    const game = makeGame({
      players: [
        player('p:1', 2, 2, { human: 'h1' }),
        player('p:2', 5, 2),
        player('p:3', 6, 2),
        player('p:4', 2, 8),
        player('p:5', 5, 14, { human: 'h5' }),
      ],
      conversations: [talking],
      things: [bush],
      walls: [[3, 5]],
    });
    game.world.things.set('bush:1', { id: 'bush:1', berries: 0, bareFor: 3000 });
    const { db } = memoryDb();
    await db.insert('worlds', { _id: 'world', ...game.world.serialize() });
    // Both CLIs speak contract 0.4 (the new kinds are only stored for those that do).
    await db.insert('characters', { _id: 'h1', name: 'Tess', contract: '0.4.0' });
    await db.insert('characters', { _id: 'h5', name: 'Vic', contract: '0.4.0' });
    for (const [id, name] of [['p:1', 'Tess'], ['p:2', 'Rowan'], ['p:3', 'Sorrel'], ['p:4', 'Una'], ['p:5', 'Vic']]) {
      await db.insert('playerDescriptions', { worldId: 'world', playerId: id, name, description: '', character: 'f1' });
    }
    let now = now0;
    // One engine step: a second of 100 ms ticks, then saved.
    const step = async (inputs: Array<[string, any]> = []) => {
      game.beginStep(now);
      for (const [name, args] of inputs) game.handleInput(now, name as any, args);
      for (let i = 0; i < 10; i++) game.tick((now += 100));
      await Game.saveDiff({ db } as any, 'world' as any, game.takeDiff());
    };
    const PERCEIVED = ['overheard', 'talkingNearby', 'activityChanged', 'thingChanged'];
    const told = async (player: string, bandsOnly: boolean) => {
      const r = await listen(db as any, { worldId: 'world' as any, player, listener: `l${bandsOnly}`, follow: false, tell: { bandsOnly } });
      if (r.status !== 'ok') throw new Error(r.status);
      return r.events
        .filter((e: any) => PERCEIVED.includes(e.kind))
        .map((e: any) =>
          e.kind === 'overheard'
            ? `overheard ${e.speaker.name} (with ${e.members.map((m: any) => m.name).join(', ')}): ${e.text}`
            : e.kind === 'talkingNearby'
              ? `talking nearby ${e.members.map((m: any) => m.name).join(', ')} ${e.cells} ${e.direction}`
              : e.kind === 'thingChanged'
                ? `${e.thing} ${e.change}`
                : `${e.with.name} ${e.was} -> ${e.activity}${e.heading ? ` heading ${e.heading}` : ''}${e.towards ? ` towards ${e.towards}` : ''}${e.members ? ` with ${e.members.map((m: any) => m.name).join(', ')}` : ''} (${e.cells} ${e.direction})`,
        );
    };

    // Una walks to just south of the bush, heading north towards Tess; Vic walks closer to the talk.
    await step([
      ['moveTo', { playerId: 'p:4', destination: { x: 2, y: 4 } }],
      ['moveTo', { playerId: 'p:5', destination: { x: 5, y: 9 } }],
    ]);
    for (let i = 0; i < 12; i++) await step();
    // Rowan says goodbye and leaves: Tess, 3 cells away, overhears it; Vic, 7 away, does not.
    await step([['leaveConversation', { playerId: 'p:2', conversationId: 'c:1', message: { text: 'Bye then', messageUuid: 'u1' } }]]);
    for (let i = 0; i < 25; i++) await step();

    expect(await told('h1', false)).toEqual([]);
    expect(await told('h1', true)).toEqual([
      'Una standing -> walking heading north towards you (5 south)',
      'the berry bush berries',
      'Una walking -> standing (2 south)',
      'Vic walking -> standing (8 south-east)',
      'overheard Rowan (with Sorrel): Bye then',
      'Rowan talking -> standing with Sorrel (3 east)',
    ]);
    // Vic hears only that Rowan and Sorrel are talking, once it is within 9 cells; not the goodbye.
    expect(await told('h5', true)).toEqual([
      'Una standing -> walking heading north towards Tess (7 north-west)',
      'the berry bush berries',
      'talking nearby Rowan, Sorrel 8 north',
      'Una walking -> standing (6 north-west)',
      'Rowan talking -> standing with Sorrel (7 north)',
    ]);
  });
});

describe('salience in shadow mode (town-a4x.5, town-a4x.6)', () => {
  test('each event told to a CLI player keeps a base score; each delivery keeps its novelty, halved per repeat down to 0.1, made new by a change and recovering with time, and its final score; familiarity raises relevance; needs never wear down; players are told nothing new', async () => {
    const { db } = memoryDb();
    let clock = 10_000_000;
    const spy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
    try {
      const worldId = 'world' as any;
      const tess = await db.insert('characters', { name: 'Tess', owner: 'tess@example.com', contract: '0.4.0' });
      await db.insert('townClocks', { player: tess, banked: 0, since: clock });
      for (const [playerId, name] of [['p:2', 'Rowan'], ['p:3', 'Sorrel']]) {
        await db.insert('playerDescriptions', { worldId, playerId, name, description: '', character: 'f1' });
      }
      const world = {
        players: [
          { id: 'p:1', human: tess, position: { x: 0, y: 0 }, hunger: { value: 80 }, social: { value: 80 } },
          { id: 'p:2', position: { x: 3, y: 0 } },
          { id: 'p:3', position: { x: 3, y: 1 } },
        ],
      };
      const tell = (data: any) =>
        appendEvents(db as any, worldId, [makeEvent(data, ['p:1'])], (id) => (id === 'p:1' ? tess : undefined), scorer(db as any, worldId, world as any, clock));
      // One observe; the scores kept on the row of the event it delivered.
      const observe = async () => {
        const r = await listen(db as any, { worldId, player: tess, listener: 'l', follow: false, tell: { bandsOnly: true } });
        if (r.status !== 'ok') throw new Error(r.status);
        await listen(db as any, { worldId, player: tess, listener: 'l', follow: false, after: r.upTo, done: true });
        const rows = await db.query('playerEvents').withIndex('player', (q: any) => q.eq('worldId', worldId).eq('player', tess)).collect();
        const row = rows.find((x: any) => x.seq === r.events[r.events.length - 1].seq);
        const round = (n: number) => Math.round(n * 1000) / 1000;
        return { told: r.events, base: round(row.score.base), novelty: round(row.novelty), final: round(row.final) };
      };
      const rowan = (status: string) => ({
        kind: 'inView', viewer: 'p:1', other: 'p:2', position: { x: 3, y: 0 }, distance: 3, direction: 'east', status,
        movement: { kind: 'standing' }, controlledBy: 'player',
      });

      // A stranger comes into view 3 cells away: intensity 0.4 x relevance 0.3 x proximity 0.8.
      await tell(rowan('free'));
      const first = await observe();
      expect(first).toMatchObject({ base: 0.096, novelty: 1, final: 0.096 });
      // Players are told exactly what they were told before: no scores.
      expect(Object.keys(first.told[0]).sort()).toEqual(
        ['at', 'controlledBy', 'direction', 'distance', 'kind', 'movement', 'position', 'seq', 'status', 'wakes', 'with'],
      );
      // The same again: novelty halves each time, down to 0.1.
      const novelty = [];
      for (let i = 0; i < 4; i++) {
        await tell(rowan('free'));
        novelty.push((await observe()).novelty);
      }
      expect(novelty).toEqual([0.5, 0.25, 0.125, 0.1]);
      // A change in what they are doing makes it new; then it recovers with time (people: 3 h).
      await tell(rowan('talking'));
      expect((await observe()).novelty).toBe(1);
      clock += 3 * 60 * 60_000;
      await tell(rowan('talking'));
      expect((await observe()).novelty).toBe(0.75);

      // A vital memory with Sorrel there: she is someone Tess knows well (relevance ~1, not 0.3).
      const scheduler = { runAfter: async () => {} };
      const now = await clockNow(db as any, tess, clock);
      await keepMemory(db as any, scheduler as any, { player: tess, text: 'Sorrel shared her berries', importance: 'vital', people: ['Sorrel'], now: clock, clock: now });
      await tell({ ...rowan('free'), other: 'p:3', distance: 3 });
      expect((await observe()).base).toBe(0.32);

      // Needs never wear down: hungry twice, novelty 1 both times (intensity 0.5, own: 1 x 1).
      for (let i = 0; i < 2; i++) {
        await tell({ kind: 'hunger', playerId: 'p:1', state: 'hungry', hunger: 50 });
        expect(await observe()).toMatchObject({ base: 0.5, novelty: 1, final: 0.5 });
      }
    } finally {
      spy.mockRestore();
    }
  });
});

describe('wakes (town-a4x.9)', () => {
  test('the log reads again what a player was told, never what is still held, and changes nothing (town-ol3.7)', async () => {
    // The same script twice, once reading the log between every step: the wakes must be the same.
    const script = async (readLog: boolean) => {
      const { db } = memoryDb();
      let clock = 50_000_000;
      const spy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
      try {
        const worldId = 'world' as any;
        const tess = await db.insert('characters', { name: 'Tess', owner: 'tess@example.com', contract: '0.4.3' });
        await db.insert('townClocks', { player: tess, banked: 0, since: clock });
        for (const [playerId, name] of [['p:2', 'Rowan'], ['p:3', 'Sorrel']]) {
          await db.insert('playerDescriptions', { worldId, playerId, name, description: '', character: 'f1' });
        }
        const world = {
          players: [
            { id: 'p:1', human: tess, position: { x: 0, y: 0 }, hunger: { value: 80 }, social: { value: 80 } },
            { id: 'p:2', position: { x: 3, y: 0 } },
            { id: 'p:3', position: { x: 6, y: 0 } },
          ],
        };
        const tell = (data: any) =>
          appendEvents(db as any, worldId, [makeEvent(data, ['p:1'])], (id) => (id === 'p:1' ? tess : undefined), scorer(db as any, worldId, world as any, clock));
        const wakes: string[] = [];
        const logs: string[] = [];
        const log = async (limit = 10) => {
          const events = await readDelivered(db as any, worldId, tess, limit, { bandsOnly: true });
          logs.push(events.map((e) => `#${e.seq} ${e.kind}`).join(', '));
          return events;
        };
        const observe = async (shield: number) => {
          if (readLog) await log();
          const r = await listen(db as any, { worldId, player: tess, listener: 'l', follow: false, tell: { bandsOnly: true }, wake: { shield } });
          if (r.status !== 'ok') throw new Error(r.status);
          if (r.wake) await listen(db as any, { worldId, player: tess, listener: 'l', follow: false, after: r.upTo, done: true });
          wakes.push(r.wake ? `${r.wake.reasons.join('+')}: ${r.events.map((e: any) => e.kind).join(', ')}` : `held ${r.held}`);
          if (readLog) await log();
        };
        const invite = (inviter: string, c: string) => ({ kind: 'invited', conversationId: c, inviter, invitee: 'p:1' });
        // Talking: Rowan's invite from 3 cells wakes; Sorrel's from 6 and being hungry are held.
        await tell(invite('p:2', 'c:1'));
        await observe(0.6);
        clock += 1000;
        await tell(invite('p:3', 'c:2'));
        await tell({ kind: 'hunger', playerId: 'p:1', state: 'hungry', hunger: 50 });
        await observe(0.6);
        const held = await log();
        // The town's nudge gets through, and brings what was held with it.
        clock += 1000;
        await tell({ kind: 'message', conversationId: 'c:0', author: 'town', text: 'It has gone quiet.' });
        await observe(0.6);
        const all = await log();
        const lastTwo = await log(2);
        return { wakes, held, all, lastTwo, logs };
      } finally {
        spy.mockRestore();
      }
    };
    const read = await script(true);
    const unread = await script(false);
    expect(read.wakes).toEqual(['salient: invited', 'held 2', 'salient: invited, hunger, message']);
    expect(unread.wakes).toEqual(read.wakes);
    // While two events are held, the log has only the one that was told, with when it was told.
    expect(read.held.map((e) => [e.seq, e.kind, e.toldAt])).toEqual([[1, 'invited', 50_000_000]]);
    // Once told, they are in it, oldest first, in the words they were told in (bands, no numbers).
    expect(read.all.map((e) => `#${e.seq} ${e.kind}`)).toEqual(['#1 invited', '#2 invited', '#3 hunger', '#4 message']);
    expect(read.all[2]).toMatchObject({ kind: 'hunger', state: 'hungry' });
    expect(read.all[2]).not.toHaveProperty('hunger');
    expect((read.all[0] as any).with.name).toBe('Rowan');
    expect(read.lastTwo.map((e) => e.seq)).toEqual([3, 4]);
  });

  test("a player observing on contract 0.4 is woken by what beats their activity's shield, by their activity's end, by a break-through or after 10 minutes; what is held arrives with the next wake", async () => {
    const { db } = memoryDb();
    let clock = 50_000_000;
    const spy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
    try {
      const worldId = 'world' as any;
      const tess = await db.insert('characters', { name: 'Tess', owner: 'tess@example.com', contract: '0.4.0' });
      await db.insert('townClocks', { player: tess, banked: 0, since: clock });
      for (const [playerId, name] of [['p:2', 'Rowan'], ['p:3', 'Sorrel'], ['p:4', 'Una']]) {
        await db.insert('playerDescriptions', { worldId, playerId, name, description: '', character: 'f1' });
      }
      // Tess with Rowan 3 cells east, Sorrel 6 east, Una 3 south.
      const world = {
        players: [
          { id: 'p:1', human: tess, position: { x: 0, y: 0 }, hunger: { value: 80 }, social: { value: 80 } },
          { id: 'p:2', position: { x: 3, y: 0 } },
          { id: 'p:3', position: { x: 6, y: 0 } },
          { id: 'p:4', position: { x: 0, y: 3 } },
        ],
      };
      const tell = (data: any) =>
        appendEvents(db as any, worldId, [makeEvent(data, ['p:1'])], (id) => (id === 'p:1' ? tess : undefined), scorer(db as any, worldId, world as any, clock));
      // Observe once against a shield: the wake's reasons and what it delivered, or how many are held.
      const observe = async (shield: number) => {
        const r = await listen(db as any, { worldId, player: tess, listener: 'l', follow: false, tell: { bandsOnly: true }, wake: { shield } });
        if (r.status !== 'ok') throw new Error(r.status);
        if (!r.wake) return `held ${r.held}`;
        await listen(db as any, { worldId, player: tess, listener: 'l', follow: false, after: r.upTo, done: true });
        return `${r.wake.reasons.join('+')}: ${r.events.map((e: any) => e.kind).join(', ')}`;
      };
      const TALKING = 0.6;
      const IDLE = 0.05;
      const invite = (inviter: string, c: string) => ({ kind: 'invited', conversationId: c, inviter, invitee: 'p:1' });

      // Talking: an invite from 3 cells gets through (0.64); from 6 cells it doesn't (0.4).
      await tell(invite('p:2', 'c:1'));
      expect(await observe(TALKING)).toBe('salient: invited');
      await tell(invite('p:3', 'c:2'));
      expect(await observe(TALKING)).toBe('held 1');
      // A second invite from Rowan has worn down (0.32): held too. Hungry (0.5): held.
      await tell(invite('p:2', 'c:3'));
      await tell({ kind: 'hunger', playerId: 'p:1', state: 'hungry', hunger: 50 });
      expect(await observe(TALKING)).toBe('held 3');
      // The town's nudge (0.7) reaches a talker, and brings what was held with it.
      await tell({ kind: 'message', conversationId: 'c:0', author: 'town', text: 'It has gone quiet.' });
      expect(await observe(TALKING)).toBe('salient: invited, invited, hunger, message');
      // The conversation's end always wakes.
      await tell({ kind: 'social', playerId: 'p:1', state: 'lonely' });
      expect(await observe(TALKING)).toBe('held 1');
      await tell({ kind: 'ended', conversationId: 'c:0', creator: 'p:2', participants: ['p:1', 'p:2'], reached: 'talking', reason: 'left', by: 'p:2' });
      expect(await observe(TALKING)).toBe('activityEnded: social, ended');
      // Groups (town-a4x.8): someone's way into your group ending is news, held while talking;
      // your own way in ending is the end of what you were doing.
      await tell({ kind: 'joinEnded', conversationId: 'c:6', joiner: 'p:3', via: 'invite', reason: 'declined', members: ['p:1'] });
      expect(await observe(TALKING)).toBe('held 1');
      await tell({ kind: 'joinEnded', conversationId: 'c:7', joiner: 'p:1', via: 'joinIn', reason: 'notWelcomed', members: ['p:2'], self: true });
      expect(await observe(TALKING)).toBe('activityEnded: joinEnded, joinEnded');

      // Idle: lines overheard from Una's talk 3 cells off wear down: 0.144, 0.072 wake, 0.036 held.
      const line = (text: string) => ({ kind: 'overheard', viewer: 'p:1', author: 'p:4', conversationId: 'c:9', members: ['p:4', 'p:5'], text, direction: 'south', cells: 3 });
      const heard = [];
      for (const text of ['one', 'two', 'three']) {
        await tell(line(text));
        heard.push(await observe(IDLE));
      }
      expect(heard).toEqual(['salient: overheard', 'salient: overheard', 'held 1']);

      // Fainted: only a break-through or coming round gets through.
      await tell({ kind: 'message', conversationId: 'c:5', author: 'p:2', text: 'Are you all right?' });
      expect(await observe(Infinity)).toBe('held 2');
      await tell({ kind: 'woke', playerId: 'p:1', hunger: 30, state: 'starving' });
      expect(await observe(Infinity)).toBe('activityEnded: overheard, message, woke');

      // Nothing for 10 minutes since the last wake: a heartbeat, carrying no events.
      clock += 9 * 60_000;
      expect(await observe(IDLE)).toBe('held 0');
      clock += 60_000;
      expect(await observe(IDLE)).toBe('heartbeat: ');

      // Back after half an hour away (town-hld.24): a new stream doesn't open with the heartbeat;
      // it comes ten minutes after the stream started.
      clock += 30 * 60_000;
      const stream = () => listen(db as any, { worldId, player: tess, listener: 'S', follow: true, tell: { bandsOnly: true }, wake: { shield: IDLE } }) as Promise<any>;
      expect(await stream()).toMatchObject({ status: 'ok', held: 0 });
      clock += 10 * 60_000;
      expect((await stream()).wake.reasons).toEqual(['heartbeat']);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('groups (town-a4x.8)', () => {
  test('a talking pair takes newcomers: one joining in is welcomed by a member, one invited by a member walks in and is admitted, one not welcomed is told; every member hears every line; leaving lets the rest go on, and the last one is told everyone else left; the whole group is nudged when quiet', async () => {
    const now0 = 1000;
    const names: Record<string, string> = { 'p:1': 'Ada', 'p:2': 'Ben', 'p:3': 'Cy', 'p:4': 'Dee', 'p:5': 'Eve' };
    const game = makeGame({
      players: [
        player('p:1', 5, 5, { human: 'h1' }),
        player('p:2', 6, 5, { human: 'h2' }),
        player('p:3', 5, 10, { human: 'h3' }),
        player('p:4', 12, 5, { human: 'h4' }),
        player('p:5', 1, 1, { human: 'h5' }),
      ],
      conversations: [
        {
          id: 'c:1',
          creator: 'p:1',
          created: now0,
          numMessages: 0,
          participants: [
            { playerId: 'p:1', invited: now0, status: { kind: 'participating', started: now0 } },
            { playerId: 'p:2', invited: now0, status: { kind: 'participating', started: now0 } },
          ],
        },
      ],
    });
    const { db } = memoryDb();
    await db.insert('worlds', { _id: 'world', ...game.world.serialize() });
    for (const [id, name] of Object.entries(names)) {
      await db.insert('characters', { _id: `h${id.slice(2)}`, name, contract: '0.4.0' });
      await db.insert('playerDescriptions', { worldId: 'world', playerId: id, name, description: '', character: 'f1' });
    }
    let now = now0;
    const step = async (inputs: Array<[string, any]> = [], seconds = 1) => {
      for (let s = 0; s < seconds; s++) {
        game.beginStep(now);
        for (const [name, args] of s === 0 ? inputs : []) game.handleInput(now, name as any, args);
        for (let i = 0; i < 10; i++) game.tick((now += 100));
        await Game.saveDiff({ db } as any, 'world' as any, game.takeDiff());
      }
    };
    const GROUP = ['joining', 'joined', 'admitted', 'joinEnded', 'memberLeft', 'invited', 'accepted', 'message', 'ended'];
    const told = async (h: string) => {
      const r = await listen(db as any, { worldId: 'world' as any, player: h, listener: 'l', follow: false, tell: { bandsOnly: true } });
      if (r.status !== 'ok') throw new Error(r.status);
      await listen(db as any, { worldId: 'world' as any, player: h, listener: 'l', follow: false, after: r.upTo, done: true });
      return r.events
        .filter((e: any) => GROUP.includes(e.kind))
        .map((e: any) =>
          [e.kind, e.with?.name, e.reason, e.text, e.by, e.members?.length ? `(${e.members.map((m: any) => m.name).join(', ')})` : undefined, e.group?.length ? `[${e.group.map((m: any) => m.name).join(', ')}]` : undefined]
            .filter((x) => x !== undefined && x !== null)
            .join(' '),
        );
    };
    const members = () => [...game.world.conversations.get('c:1' as any)!.participants.keys()].map((id) => names[id]).sort();

    // Cy joins in: Ada and Ben are told; Cy walks into the ring and waits; Ben welcomes her.
    await step([['joinIn', { playerId: 'p:3', conversationId: 'c:1', label: 'Ada' }]]);
    expect(await told('h1')).toEqual(['joining Cy']);
    expect(await told('h2')).toEqual(['joining Cy']);
    await step([], 8);
    const cy = game.world.players.get('p:3' as any)!;
    expect(cy.pathfinding).toBeUndefined();
    expect(Math.hypot(cy.position.x - 5.5, cy.position.y - 5)).toBeLessThanOrEqual(2.5);
    expect(members()).toEqual(['Ada', 'Ben']);
    await step([['welcome', { playerId: 'p:2', conversationId: 'c:1', joiner: 'p:3' }]]);
    expect(members()).toEqual(['Ada', 'Ben', 'Cy']);
    expect(await told('h1')).toEqual(['joined Cy Ben (Ben)']);
    expect(await told('h3')).toEqual(['admitted Cy Ben (Ada, Ben)']);

    // Ada invites Dee into it: Dee is told who is in it, accepts, walks in and is admitted.
    await step([['inviteToGroup', { playerId: 'p:1', conversationId: 'c:1', invitee: 'p:4' }]]);
    expect(await told('h4')).toEqual(['invited Ada [Ben, Cy]']);
    await step([['answerGroupInvite', { playerId: 'p:4', conversationId: 'c:1', accept: true }]]);
    expect(await told('h1')).toEqual(['accepted Dee']);
    await step([], 10);
    expect(members()).toEqual(['Ada', 'Ben', 'Cy', 'Dee']);
    expect(await told('h4')).toEqual(['admitted Dee Ada (Ada, Ben, Cy)']);
    expect(await told('h2')).toEqual(['joined Cy you (Ada)', 'joined Dee Ada (Ada, Cy)']);

    // Eve joins in and nobody welcomes her: after a minute in the ring she is told.
    await step([['joinIn', { playerId: 'p:5', conversationId: 'c:1' }]]);
    await step([], 75);
    expect(members()).toEqual(['Ada', 'Ben', 'Cy', 'Dee']);
    expect(await told('h5')).toEqual(['joinEnded Eve notWelcomed (Ada, Ben, Cy, Dee)']);
    // The members were told she was joining; and, after a minute of quiet, the whole group is nudged.
    const nudge = `message The town ${QUIET_NUDGE_TEXT}`;
    expect(await told('h3')).toEqual(['joined Dee Ada (Ada, Ben)', 'joining Eve', nudge]);
    expect(await told('h1')).toEqual(['joined Dee you (Ben, Cy)', 'joining Eve', nudge]);
    await told('h2');

    // Dee leaves with a goodbye: everyone hears it and the group goes on without her.
    await step([['leaveConversation', { playerId: 'p:4', conversationId: 'c:1', message: { text: 'Bye all', messageUuid: 'u1' } }]]);
    expect(members()).toEqual(['Ada', 'Ben', 'Cy']);
    expect(await told('h1')).toEqual(['message Dee Bye all', 'memberLeft Dee left (Ben, Cy)']);
    expect(await told('h3')).toEqual(['message Dee Bye all', 'memberLeft Dee left (Ada, Ben)']);
    // Ben, then Cy: down to two, Ada can still reply for a short time, as in any conversation of
    // two (town-hld.38); then it ends, and she is told who was in it at the end and who left.
    await step([['leaveConversation', { playerId: 'p:2', conversationId: 'c:1' }]]);
    await step([['leaveConversation', { playerId: 'p:3', conversationId: 'c:1' }]]);
    const c1 = game.world.conversations.get('c:1' as any)!;
    expect(c1.leaving?.leaver).toBe('p:3');
    expect(c1.state()).toMatchObject({ state: 'talking', leaving: { remaining: 'p:1' } });
    await step([], 22);
    expect(game.world.conversations.size).toBe(0);
    const ada = await listen(db as any, { worldId: 'world' as any, player: 'h1', listener: 'l', follow: false, tell: { bandsOnly: true } });
    if (ada.status !== 'ok') throw new Error(ada.status);
    expect(
      ada.events.map((e: any) => `${e.kind} ${e.with?.name} ${e.reason ?? ''}${e.group ? ' group' : ''}${e.kind === 'ended' ? ` (${e.members.map((m: any) => m.name)}) by ${e.byName}` : ''}`),
    ).toEqual(['memberLeft Ben left', 'partnerLeft Cy ', 'ended Cy left group (Cy) by Cy']);
    // The archive keeps everyone who was in it.
    const archived = (await db.query('archivedConversations').collect()) as any[];
    expect(archived.find((c) => c.id === 'c:1').participants.sort()).toEqual(['p:1', 'p:2', 'p:3', 'p:4']);
  });

  test('the first welcome is the one credited, a later one changes nothing; someone welcomed still joins after one of the two leaves, and it is a conversation again (town-hld.9, town-hld.39, town-hld.2)', () => {
    const game = makeGame({
      players: [player('p:1', 5, 5, { human: 'h1' }), player('p:2', 6, 5, { human: 'h2' }), player('p:3', 5, 14, { human: 'h3' })],
      conversations: [
        {
          id: 'c:1',
          creator: 'p:1',
          created: 1000,
          numMessages: 0,
          participants: [
            { playerId: 'p:1', invited: 1000, status: { kind: 'participating', started: 1000 } },
            { playerId: 'p:2', invited: 1000, status: { kind: 'participating', started: 1000 } },
          ],
        },
      ],
    });
    let now = 1000;
    const step = (inputs: Array<[string, any]> = [], seconds = 1) => {
      for (let s = 0; s < seconds; s++) {
        game.beginStep(now);
        for (const [name, args] of s === 0 ? inputs : []) game.handleInput(now, name as any, args);
        for (let i = 0; i < 10; i++) game.tick((now += 100));
      }
    };
    const c = game.world.conversations.get('c:1' as any)!;
    // Cy joins in from 9 cells away; Ben welcomes her while she walks, then Ada does too.
    step([['joinIn', { playerId: 'p:3', conversationId: 'c:1' }]]);
    step([['welcome', { playerId: 'p:2', conversationId: 'c:1', joiner: 'p:3' }]]);
    step([['welcome', { playerId: 'p:1', conversationId: 'c:1', joiner: 'p:3' }]]);
    expect(c.arrivals[0]).toMatchObject({ status: 'walking', welcomed: true, welcomedBy: 'p:2' });
    // Ada leaves before Cy arrives: Ben can still reply, and Cy is still on her way in.
    step([['leaveConversation', { playerId: 'p:1', conversationId: 'c:1' }]]);
    expect(c.leaving?.leaver).toBe('p:1');
    expect(c.arrivals.map((a) => a.playerId)).toEqual(['p:3']);
    // Cy arrives within the time to reply: she and Ben are talking, credited to Ben's welcome.
    step([], 12);
    expect(game.world.conversations.get('c:1' as any)).toBe(c);
    expect(c.leaving).toBeUndefined();
    expect([...c.participants.keys()]).toEqual(['p:2', 'p:3']);
    expect(c.participants.get('p:3' as any)!.welcomedBy).toBe('p:2');
    expect(c.formerMembers).toEqual(['p:1']);
    expect(c.state()?.state).toBe('talking');
    // A welcome for someone already in is not an error.
    step([['welcome', { playerId: 'p:2', conversationId: 'c:1', joiner: 'p:3' }]]);
    // It goes on past the time to reply.
    step([], 15);
    expect(game.world.conversations.has('c:1' as any)).toBe(true);
  });

  test('someone walking in to join my conversation is not told to me as walking towards something; a bystander still sees the walk (town-hld.11)', () => {
    const at = (id: string, x: number, y: number, extra: object = {}) => ({ id, position: { x, y }, human: `h${id}`, ...extra });
    const path = [[5, 12, 0, -1, 0], [5, 8, 0, -1, 4000]];
    const conversations = [
      {
        id: 'c:1',
        participants: ['p:1', 'p:2'].map((playerId) => ({ playerId, status: { kind: 'participating' } })),
        arrivals: [{ playerId: 'p:3', status: 'walking' }],
      },
    ];
    const world = (walking: boolean) => ({
      players: [at('p:1', 5, 5), at('p:2', 6, 5), at('p:3', 5, 12, walking ? { pathfinding: { state: { kind: 'moving', path } } } : {}), at('p:4', 8, 12)],
      conversations,
      things: [],
      states: new Map(),
      places: [],
    });
    const before = snapshot(world(false).players, conversations, [], new Map());
    const seen = perceptionEvents(before, world(true) as any)
      .filter((e) => e.data.kind === 'activityChanged')
      .map((e) => e.to[0]);
    expect(seen).toEqual(['p:4']);
  });

  test('two players left diagonally next to each other start talking (town-hld.41)', () => {
    const game = makeGame({
      players: [player('p:1', 5, 5, { human: 'h1' }), player('p:2', 6, 6, { human: 'h2' })],
      conversations: [
        {
          id: 'c:1',
          creator: 'p:1',
          created: 1000,
          numMessages: 0,
          participants: [
            { playerId: 'p:1', invited: 1000, status: { kind: 'walkingOver' } },
            { playerId: 'p:2', invited: 1000, status: { kind: 'walkingOver' } },
          ],
        },
      ],
    });
    game.beginStep(1000);
    game.tick(1100);
    expect(game.world.conversations.get('c:1' as any)!.state()?.state).toBe('talking');
  });

  test('walking off stops joining: the members are told, and the newcomer is no longer walked in', () => {
    const game = makeGame({
      players: [player('p:1', 5, 5, { human: 'h1' }), player('p:2', 6, 5, { human: 'h2' }), player('p:3', 5, 12, { human: 'h3' })],
      conversations: [
        {
          id: 'c:1',
          creator: 'p:1',
          created: 0,
          numMessages: 0,
          participants: ['p:1', 'p:2'].map((playerId) => ({ playerId, invited: 0, status: { kind: 'participating' as const, started: 1000 } })),
        },
      ],
    });
    game.handleInput(1000, 'joinIn', { playerId: 'p:3', conversationId: 'c:1' });
    const c = game.world.conversations.get('c:1' as any)!;
    expect(c.arrivals.map((a) => a.status)).toEqual(['walking']);
    game.handleInput(1500, 'moveTo', { playerId: 'p:3', destination: { x: 1, y: 18 } });
    expect(c.arrivals).toEqual([]);
    expect(game.world.players.get('p:3' as any)!.pathfinding?.destination).toEqual({ x: 1, y: 18 });
    expect(game.events.filter((e) => e.data.kind === 'joinEnded').map((e) => [(e.data as any).reason, e.to])).toEqual([['withdrawn', ['p:1', 'p:2']]]);
  });

  test('a group of six is full: nobody joins in or is invited into it', () => {
    const now0 = 1000;
    const six = ['p:1', 'p:2', 'p:3', 'p:4', 'p:5', 'p:6'];
    const game = makeGame({
      players: [...six.map((id, i) => player(id, 5 + (i % 3), 5 + Math.floor(i / 3), { human: `h${i}` })), player('p:7', 12, 12, { human: 'h7' })],
      conversations: [
        {
          id: 'c:1',
          creator: 'p:1',
          created: now0,
          numMessages: 0,
          grown: true,
          participants: six.map((playerId) => ({ playerId, invited: now0, status: { kind: 'participating' as const, started: now0 } })),
        },
      ],
    });
    expect(() => game.handleInput(now0, 'joinIn', { playerId: 'p:7', conversationId: 'c:1' })).toThrow(/full/);
    expect(() => game.handleInput(now0, 'inviteToGroup', { playerId: 'p:1', conversationId: 'c:1', invitee: 'p:7' })).toThrow(/full/);
  });
});
