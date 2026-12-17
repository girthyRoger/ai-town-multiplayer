// Player memory (town-w80.1) through its entry points: `town remember`, `town recall` (its plan
// and the ranking it hands to), the engine's save (time in town) and `town listen` (the
// familiarity hint). The recall action itself only adds the embedding model and vector search.
import { jest } from '@jest/globals';
import { getFunctionName } from 'convex/server';
import { recall as townRecall, recallPlan, remember } from '../town';
import { migrateImportanceWords, recall } from './store';
import { Game } from '../aiTown/game';
import { appendEvents, listen, makeEvent } from '../aiTown/eventLog';
import { SERVED_CONTRACTS } from '../contract';
import { hashSecret } from '../util/signIn';
import { memoryDb } from '../util/memoryDb.forTests';

const contract = SERVED_CONTRACTS[0];
const HOUR = 60 * 60 * 1000;

// A town with Sam (a CLI player) next to Ana and Rosa by the lake; Bo and the mill are out of view.
async function town() {
  const { db, rows } = memoryDb();
  const player = (id: string, x: number, y: number, human?: string) => ({
    id,
    human,
    lastInput: 0,
    position: { x, y },
    facing: { dx: 1, dy: 0 },
    speed: 0,
  });
  const token = 'tat_sam';
  const sam = await db.insert('characters', { owner: 'sam@example.com', name: 'Sam' });
  await db.insert('sessions', {
    characterId: sam,
    accessHash: await hashSecret(token),
    accessExpires: 8.64e15,
    refreshHash: 'unused',
    refreshExpires: 8.64e15,
  });
  const engineId = await db.insert('engines', { running: true, generationNumber: 0 });
  const worldId = await db.insert('worlds', {
    nextId: 10,
    players: [
      player('p:1', 5, 5, sam),
      player('p:2', 6, 5),
      player('p:3', 8, 6),
      player('p:4', 30, 5),
    ],
    conversations: [],
    agents: [],
  });
  await db.insert('worldStatus', {
    worldId,
    engineId,
    isDefault: true,
    lastViewed: 0,
    status: 'running',
  });
  for (const [playerId, name] of [
    ['p:1', 'Sam'],
    ['p:2', 'Ana'],
    ['p:3', 'Rosa'],
    ['p:4', 'Bo'],
  ]) {
    await db.insert('playerDescriptions', {
      worldId,
      playerId,
      name,
      description: '',
      character: 'f1',
    });
  }
  const place = (id: string, name: string, cells: number[][], classId = 'water') => ({
    id,
    name,
    classId,
    description: '',
    height: 0,
    blocksSight: false,
    cells,
  });
  await db.insert('maps', {
    worldId,
    places: [
      place('lake', 'the lake', [
        [5, 7],
        [6, 7],
      ]),
      place('mill', 'the mill', [[40, 5]]),
      place('meadow', 'the meadow', [[4, 9]]),
      // A road right beside Sam: nearer than the lake, but only beside it.
      place(
        'road',
        'the a-road',
        Array.from({ length: 12 }, (_, x) => [x, 4]),
        'ground.path',
      ),
    ],
  });
  const ctx = { db, scheduler: { runAfter: jest.fn(async () => null) } } as any;
  const keep = (text: string, importance?: string | number, as = contract) =>
    (remember as any)._handler(ctx, { token, contract: as, text, importance });
  // What `town recall` returns, without the embedding model (names, or everything).
  const recallAs = async (query?: string, limit = 3) => {
    const plan = await (recallPlan as any)._handler(ctx, { token, contract, query });
    return (await (recall as any)._handler(ctx, { ...plan, limit })) as Array<{
      text: string;
      importance: string;
      inTownAgoMs: number;
    }>;
  };
  // `town recall` itself (the action), as a CLI on contract `as` gets it.
  const handlers: Record<string, any> = {
    'town:recallPlan': recallPlan,
    'playerMemory/store:recall': recall,
  };
  const call = (ref: any, args: any) => handlers[getFunctionName(ref)]._handler(ctx, args);
  const recallAction = async (query?: string, as = contract) =>
    (
      await (townRecall as any)._handler(
        { runQuery: call, runMutation: call },
        { token, contract: as, query },
      )
    ).memories as Array<{ text: string; importance: string | number }>;
  // Sam leaves the town, or comes back, as the engine saves it.
  const world = async () => db.get(worldId);
  const setSamInTown = async (inTown: boolean) => {
    const w = await world();
    const players = inTown
      ? [...w.players, player('p:1', 5, 5, sam)]
      : w.players.filter((p: any) => p.id !== 'p:1');
    await Game.saveDiff(ctx, worldId, { world: { ...w, players }, agentOperations: [] } as any);
  };
  return { db, rows, ctx, sam, worldId, keep, recallAs, recallAction, setSamInTown };
}

describe('town remember and town recall', () => {
  test('a memory is kept in the character’s words, stamped, and recalled by person, place or not at all', async () => {
    const { keep, recallAs, ctx, worldId } = await town();
    const kept = await keep('Ana told me the lake freezes in winter.', 'important');
    // Stamped by the server: the nearest place in view and the people in view.
    expect(kept).toMatchObject({
      importance: 'important',
      place: 'the lake',
      people: ['Ana', 'Rosa'],
    });
    expect((await keep('Quiet afternoon.')).importance).toBe('notable');
    await expect(keep('x'.repeat(1001))).rejects.toThrow(/at most 1000 characters/);
    // The memory gets its embedding just after (for recall by meaning).
    expect(ctx.scheduler.runAfter).toHaveBeenCalledTimes(2);

    // Filed under who it is about (the partner, or named), not everyone in view (town-w80.4).
    expect((await recallAs('ana')).map((m) => m.text)).toEqual([
      'Ana told me the lake freezes in winter.',
    ]);
    expect(await recallAs('Rosa')).toEqual([]);
    expect((await recallAs('Lake', 1)).map((m) => m.text)).toEqual([
      'Ana told me the lake freezes in winter.',
    ]);
    expect(await recallAs('the mill')).toEqual([]);
    expect(await recallAs()).toHaveLength(2);
    // Kept while talking with Rosa: filed under her though the text doesn't name her.
    const w: any = await ctx.db.get(worldId);
    const now = Date.now();
    const talking = { kind: 'participating', started: now };
    await ctx.db.patch(worldId, {
      conversations: [
        {
          id: 'c:1',
          creator: 'p:1',
          created: now,
          numMessages: 2,
          participants: [
            { playerId: 'p:1', invited: now, status: talking },
            { playerId: 'p:3', invited: now, status: talking },
          ],
        },
      ],
    });
    await keep('We talked about the weather.');
    expect((await recallAs('Rosa')).map((m) => m.text)).toEqual(['We talked about the weather.']);
    await ctx.db.patch(worldId, { conversations: w.conversations });
    // Also filed under who and where it names: Bo and the mill are out of view.
    await keep('Rosa says Bo fishes at the mill.');
    expect((await recallAs('Bo')).map((m) => m.text)).toEqual(['Rosa says Bo fishes at the mill.']);
    expect((await recallAs('mill')).map((m) => m.text)).toEqual([
      'Rosa says Bo fishes at the mill.',
    ]);
  });

  test('memories fade only while the character is in the town, and are never deleted', async () => {
    const now = jest.spyOn(Date, 'now');
    try {
      now.mockReturnValue(1_000_000);
      const { keep, recallAs, setSamInTown, rows } = await town();
      await keep('Met Rosa at the lake.');
      now.mockReturnValue(1_000_000 + 2 * HOUR);
      await setSamInTown(false);
      // Two weeks away: nothing fades, nothing goes.
      now.mockReturnValue(1_000_000 + 2 * HOUR + 14 * 24 * HOUR);
      expect((await recallAs('Rosa'))[0].inTownAgoMs).toBe(2 * HOUR);
      await setSamInTown(true);
      now.mockReturnValue(1_000_000 + 3 * HOUR + 14 * 24 * HOUR);
      expect((await recallAs('Rosa'))[0].inTownAgoMs).toBe(3 * HOUR);
      expect(rows('playerMemories')).toHaveLength(1);
    } finally {
      now.mockRestore();
    }
  });
});

describe('importance (town-w80.6)', () => {
  const WORDS = /one of trivial, minor, notable, important, vital \(least to most important\); nothing was kept/;

  test('is one of five words, shown as the word, and ranks recall', async () => {
    const { keep, recallAs, recallAction, rows } = await town();
    expect((await keep('Ana saved my life at the lake.', 'Vital')).importance).toBe('vital');
    await expect(keep('Ana waved.', 'urgent')).rejects.toThrow(WORDS);
    await expect(keep('Ana waved.', 7)).rejects.toThrow(WORDS);
    expect(rows('playerMemories')).toHaveLength(1);
    // Kept later, so more recent, but trivial: the vital memory comes first.
    await keep('Ana waved at me.', 'trivial');
    expect((await recallAs('Ana')).map((m) => [m.text, m.importance])).toEqual([
      ['Ana saved my life at the lake.', 'vital'],
      ['Ana waved at me.', 'trivial'],
    ]);
    expect((await recallAction('Ana')).map((m) => m.importance)).toEqual(['vital', 'trivial']);
  });

  test('a CLI on contract 0.2 still gives and sees 0-9', async () => {
    const { keep, recallAction, rows } = await town();
    const old = '0.2.1';
    expect((await keep('Ana told me about the mill.', 7, old)).importance).toBe(7);
    expect((await keep('Quiet afternoon by the lake.', undefined, old)).importance).toBe(5);
    // Kept as the word of its pair, and shown back as the top of the pair.
    expect((await keep('Ana yawned.', 2, old)).importance).toBe(3);
    expect(rows('playerMemories').map((m: any) => m.importance)).toEqual([
      'important',
      'notable',
      'minor',
    ]);
    await expect(keep('Bad.', 12, old)).rejects.toThrow(/0 \(mundane\) to 9/);
    await expect(keep('Bad.', 'vital', old)).rejects.toThrow(/0 \(mundane\) to 9/);
    expect((await recallAction('Ana', old)).map((m) => m.importance)).toEqual([7, 3]);
    expect((await recallAction('Ana')).map((m) => m.importance)).toEqual(['important', 'minor']);
  });

  test('memories kept with 0-9 get their word, read as it before they are migrated', async () => {
    const { ctx, db, sam, recallAs, rows } = await town();
    for (const [text, importance] of [
      ['Bo fishes at the mill.', 0],
      ['Bo lent me a rod.', 5],
      ['Bo pulled me out of the lake.', 9],
    ] as const) {
      await db.insert('playerMemories', {
        player: sam,
        text,
        importance,
        keptAt: 0,
        keptClock: 0,
        people: [],
        lastRecalledClock: 0,
        recalls: 0,
      });
    }
    expect((await recallAs()).map((m) => m.importance)).toEqual(['vital', 'notable', 'trivial']);
    const migrate = (cursor?: string) =>
      (migrateImportanceWords as any)._handler(ctx, { cursor }) as Promise<number>;
    expect(await migrate()).toBe(3);
    expect(rows('playerMemories').map((m: any) => m.importance)).toEqual([
      'trivial',
      'notable',
      'vital',
    ]);
    expect(await migrate()).toBe(0);
    for (const [n, word] of [
      [1, 'trivial'],
      [2, 'minor'],
      [3, 'minor'],
      [4, 'notable'],
      [6, 'important'],
      [7, 'important'],
      [8, 'vital'],
    ] as const) {
      const id = await db.insert('playerMemories', { ...rows('playerMemories')[0], importance: n });
      await migrate();
      expect((await db.get(id)).importance).toBe(word);
    }
  });
});

describe('the familiarity hint', () => {
  test('someone coming into view, or a place arrived at, is marked when the character has memories of them', async () => {
    const { db, keep, sam, worldId } = await town();
    await keep('Ana told me the lake freezes in winter.');
    await appendEvents(
      db as any,
      worldId,
      [
        makeEvent(
          {
            kind: 'inView',
            viewer: 'p:1',
            other: 'p:2',
            position: { x: 6, y: 5 },
            distance: 1,
            direction: 'east',
            // Walking over to Rosa: named, not shown as her raw id (town-j75).
            status: 'accepted',
            role: 'invitee',
            withPlayer: 'p:3',
            movement: 'standing',
            controlledBy: 'agent',
          },
          ['p:1'],
        ),
        makeEvent(
          {
            kind: 'inView',
            viewer: 'p:1',
            other: 'p:4',
            position: { x: 17, y: 5 },
            distance: 12,
            direction: 'east',
            status: 'free',
            movement: 'standing',
            controlledBy: 'agent',
          },
          ['p:1'],
        ),
        makeEvent(
          {
            kind: 'arrived',
            playerId: 'p:1',
            position: { x: 4, y: 8 },
            destination: { x: 4, y: 8 },
          },
          ['p:1'],
        ),
        makeEvent(
          {
            kind: 'arrived',
            playerId: 'p:1',
            position: { x: 40, y: 6 },
            destination: { x: 40, y: 6 },
          },
          ['p:1'],
        ),
      ],
      () => sam,
    );
    const r: any = await listen(db as any, {
      worldId,
      player: sam,
      listener: 'once',
      follow: true,
    });
    // Ana and the lake are on the memory (the meadow, nearer that arrival, is not); Bo and the
    // mill were out of view when it was kept.
    expect(r.events.map((e: any) => e.familiar ?? null)).toEqual(['Ana', null, 'the lake', null]);
    expect(r.events[0].withName).toBe('Rosa');
  });
});
