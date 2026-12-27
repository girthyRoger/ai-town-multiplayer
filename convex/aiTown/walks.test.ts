import { jest } from '@jest/globals';
import { Game } from './game';
import { inMainArea } from './mapRefresh';
import { defaultWorldMap } from '../map';

// Walks to a spot another player is on, near or also heading for (town-hda), through the real
// engine: steps of 1 s, inputs applied at their start, ticks of 16 ms.
const SIZE = 20;

type At = [x: number, y: number];

function makeGame(at: At[], walls: At[] = []) {
  const layer = () => Array.from({ length: SIZE }, () => Array(SIZE).fill(-1));
  const objects = layer();
  for (const [x, y] of walls) objects[x][y] = 1;
  return new Game({ _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any, 'world' as any, {
    world: {
      nextId: 100,
      players: at.map(([x, y], i) => ({
        id: `p:${i + 1}`,
        human: `h${i + 1}`,
        lastInput: 0,
        position: { x, y },
        facing: { dx: 1, dy: 0 },
        speed: 0,
      })),
      conversations: [],
      agents: [],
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
      bgTiles: [layer()],
      objectTiles: [objects],
      animatedSprites: [],
    },
  });
}

// Sends `moves` (by second, then player number) and runs until everyone has stood still for a step.
// Returns how each walk ended, as told, with positions as the CLI shows them, and the seconds taken.
function run(game: Game, moves: Record<number, Record<number, At>>, now = 1000) {
  const ends: string[] = [];
  let second = 0;
  const last = Math.max(...Object.keys(moves).map(Number));
  const walking = () => [...game.world.players.values()].some((p) => p.pathfinding);
  for (; second <= last || walking(); second++) {
    if (second > 120) throw new Error('Still walking after two minutes');
    game.beginStep(now);
    for (const [n, [x, y]] of Object.entries(moves[second] ?? {})) {
      game.handleInput(now, 'moveTo', { playerId: `p:${n}`, destination: { x, y } });
    }
    for (const end = now + 1000; now < end; ) game.tick((now += 16));
    for (const { data } of game.events.splice(0) as any[]) {
      if (data.kind !== 'arrived' && data.kind !== 'stopped') continue;
      const cell = (p: any) => `${Math.round(p.x)},${Math.round(p.y)}`;
      ends.push(`${data.playerId} ${data.kind} ${cell(data.position)} for ${cell(data.destination)}${data.reason ? ` ${data.reason}` : ''}`);
    }
  }
  return { ends: ends.sort(), seconds: second };
}

const positions = (game: Game) => [...game.world.players.values()].map((p) => p.position);

describe('walks to a spot someone else is on, near or heading for (town-hda)', () => {
  // Backoffs are random: each case holds for short, long and mixed ones.
  let random: ReturnType<typeof jest.spyOn>;
  let seed = 0;
  beforeEach(() => {
    random = jest.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807 + 11) % 2147483647) / 2147483647);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());
  const eachSeed = (check: () => void) => {
    for (let s = 1; s <= 30; s++) {
      seed = s * 7919;
      check();
    }
  };

  test.each<[string, At, At]>([
    ['from opposite sides', [5, 10], [15, 10]],
    ['from two sides at a corner', [5, 10], [10, 5]],
    ['one behind the other', [5, 10], [4, 10]],
    ['one much nearer', [8, 10], [18, 10]],
    ['one arriving a little earlier', [5, 10], [14, 10]],
  ])('two sent to the same cell in the same step, %s: one gets it, the other ends next to it', (_, a, b) => {
    eachSeed(() => {
      const game = makeGame([a, b]);
      const { ends, seconds } = run(game, { 0: { 1: [10, 10], 2: [10, 10] } });
      expect(ends).toHaveLength(2);
      expect(ends.filter((e) => e.endsWith(' arrived 10,10 for 10,10'))).toHaveLength(1);
      expect(ends.filter((e) => e.endsWith(' for 10,10 blocked'))).toHaveLength(1);
      const off = positions(game).map((p) => Math.abs(p.x - 10) + Math.abs(p.y - 10)).sort();
      expect(off[0]).toBe(0);
      expect(off[1]).toBeGreaterThanOrEqual(0.75);
      expect(off[1]).toBeLessThanOrEqual(1);
      expect(seconds).toBeLessThan(25);
    });
  });

  test('sent to a cell someone stands on: ends next to it', () => {
    eachSeed(() => {
      const far = makeGame([[5, 10], [10, 10]]);
      expect(run(far, { 0: { 1: [10, 10] } }).ends).toEqual(['p:1 arrived 9,10 for 9,10']);
      // From the cell next to it there is nowhere nearer.
      const near = makeGame([[9, 10], [10, 10]]);
      const { ends, seconds } = run(near, { 0: { 1: [10, 10] } });
      expect(ends).toEqual(['p:1 stopped 9,10 for 10,10 blocked']);
      expect(seconds).toBeLessThan(3);
    });
  });

  test('the cell is taken while on the way: ends next to it, without a wait', () => {
    eachSeed(() => {
      const game = makeGame([[4, 10], [10, 8]]);
      const { ends, seconds } = run(game, { 0: { 1: [10, 10], 2: [10, 10] } });
      expect(ends).toEqual(['p:1 stopped 9,10 for 10,10 blocked', 'p:2 arrived 10,10 for 10,10']);
      expect(seconds).toBeLessThan(13);
    });
  });

  test('someone walking past the cell as they get there: waits for them to pass, then arrives', () => {
    eachSeed(() => {
      // They cross at (10, 10) about 5 cells into both walks.
      const game = makeGame([[5, 10], [10, 5]]);
      const { ends } = run(game, { 0: { 1: [10, 10], 2: [10, 15] } });
      expect(ends).toEqual(['p:1 arrived 10,10 for 10,10', 'p:2 arrived 10,15 for 10,15']);
    });
  });

  test('two bound for neighbouring cells who keep each other off them: both walks end soon', () => {
    eachSeed(() => {
      const game = makeGame([[15, 10], [5, 10]]);
      const { ends, seconds } = run(game, { 0: { 1: [10, 10], 2: [11, 10] } });
      expect(ends).toHaveLength(2);
      expect(ends.join('; ')).not.toContain('unreachable');
      expect(seconds).toBeLessThan(25);
    });
  });

  test('someone standing part of a cell off the spot: within half a cell of it is arriving, not "0 cells short"', () => {
    eachSeed(() => {
      const game = makeGame([[14, 10], [9.5, 10]]);
      expect(run(game, { 0: { 1: [10, 10] } }).ends).toHaveLength(1);
      // Settled for the nearest cell when planned; now they stop there while the walk is on its way.
      const late = makeGame([[14, 10], [7, 10]]);
      late.handleInput(1000, 'moveTo', { playerId: 'p:1', destination: { x: 10, y: 10 } });
      late.tick(1016);
      late.world.players.get('p:2' as any)!.position = { x: 9.5, y: 10 };
      const { ends } = run(late, { 0: {} });
      expect(ends).toEqual(['p:1 arrived 10,10 for 10,10']);
    });
  });

  test('alone: arrives exactly at the spot', () => {
    const game = makeGame([[5, 10]]);
    expect(run(game, { 0: { 1: [10, 12] } }).ends).toEqual(['p:1 arrived 10,12 for 10,12']);
    expect(positions(game)).toEqual([{ x: 10, y: 12 }]);
  });

  test('from a rounding error short of the cell, on a route that takes no time: arrives', () => {
    const game = makeGame([[8, 2.9999999999999987]]);
    expect(run(game, { 0: { 1: [8, 3] } }, 16888).ends).toEqual(['p:1 arrived 8,3 for 8,3']);
  });

  test('a walled-off spot is still unreachable, also with someone standing on it', () => {
    const walls: At[] = [[9, 10], [11, 10], [10, 9], [10, 11]];
    // Next to the wall: nowhere nearer.
    expect(run(makeGame([[8, 10]], walls), { 0: { 1: [10, 10] } }).ends).toEqual(['p:1 stopped 8,10 for 10,10 unreachable']);
    expect(run(makeGame([[8, 10], [10, 10]], walls), { 0: { 1: [10, 10] } }).ends).toEqual(['p:1 stopped 8,10 for 10,10 unreachable']);
    // The wall itself.
    expect(run(makeGame([[8, 10]], walls), { 0: { 1: [9, 10] } }).ends).toEqual(['p:1 stopped 8,10 for 9,10 unreachable']);
  });
});

test('someone who comes in when every random cell tried is blocked is put on open ground all the same', () => {
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const world = { nextId: 100, conversations: [], agents: [], players: [] };
  const game = new Game(engine, 'world' as any, { world, playerDescriptions: [], agentDescriptions: [], worldMap: defaultWorldMap() });
  // Always the cell in the corner.
  const random = jest.spyOn(Math, 'random').mockReturnValue(0);
  try {
    game.handleInput(1000, 'join', { name: 'Tess', character: 'f1', description: '', tokenIdentifier: 'tess' });
  } finally {
    random.mockRestore();
  }
  const [tess] = [...game.world.players.values()];
  expect(inMainArea(game.worldMap, { x: 0, y: 0 })).toBe(false);
  expect(inMainArea(game.worldMap, tess.position)).toBe(true);
});
