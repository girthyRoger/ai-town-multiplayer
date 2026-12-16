// Player memory (town-w80.1) through its entry points: `town remember`, `town recall` (its plan
// and the ranking it hands to), the engine's save (time in town) and `town listen` (the
// familiarity hint). The recall action itself only adds the embedding model and vector search.
import { jest } from '@jest/globals';
import { recallPlan, remember } from '../town';
import { recall } from './store';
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
  const keep = (text: string, importance?: number) =>
    (remember as any)._handler(ctx, { token, contract, text, importance });
  // What `town recall` returns, without the embedding model (names, or everything).
  const recallAs = async (query?: string, limit = 3) => {
    const plan = await (recallPlan as any)._handler(ctx, { token, contract, query });
    return (await (recall as any)._handler(ctx, { ...plan, limit })) as Array<{
      text: string;
      inTownAgoMs: number;
    }>;
  };
  // Sam leaves the town, or comes back, as the engine saves it.
  const world = async () => db.get(worldId);
  const setSamInTown = async (inTown: boolean) => {
    const w = await world();
    const players = inTown
      ? [...w.players, player('p:1', 5, 5, sam)]
      : w.players.filter((p: any) => p.id !== 'p:1');
    await Game.saveDiff(ctx, worldId, { world: { ...w, players }, agentOperations: [] } as any);
  };
  return { db, rows, ctx, sam, worldId, keep, recallAs, setSamInTown };
}

describe('town remember and town recall', () => {
  test('a memory is kept in the character’s words, stamped, and recalled by person, place or not at all', async () => {
    const { keep, recallAs, ctx, worldId } = await town();
    const kept = await keep('Ana told me the lake freezes in winter.', 7);
    // Stamped by the server: the nearest place in view and the people in view.
    expect(kept).toMatchObject({ importance: 7, place: 'the lake', people: ['Ana', 'Rosa'] });
    expect((await keep('Quiet afternoon.')).importance).toBe(5);
    await expect(keep('x'.repeat(1001))).rejects.toThrow(/at most 1000 characters/);
    await expect(keep('Bad.', 12)).rejects.toThrow(/0 \(mundane\) to 9/);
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
