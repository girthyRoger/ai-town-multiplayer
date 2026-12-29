import { jest } from '@jest/globals';
import { Game } from './game';
import { inMainArea } from './mapRefresh';
import { findRoute } from './movement';
import { oldTown } from './oldTown.forTests';
import { defaultWorldMap } from '../map';
import { isRoadCell, tileProps, topTile } from './tileClasses';
import { SerializedWorldMap } from './worldMap';

// Walks to a spot another player is on, near or also heading for (town-hda), through the real
// engine: steps of 1 s, inputs applied at their start, ticks of 16 ms.
const SIZE = 20;

type At = [x: number, y: number];

function makeGame(at: At[], walls: At[] = [], worldMap?: SerializedWorldMap) {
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
    worldMap: worldMap ?? {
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
      ends.push(`${data.playerId} ${data.kind} ${cell(data.position)} for ${cell(data.destination)}${data.reason ? ` ${data.reason}` : ''}${data.front ? `, in front of ${data.front}` : ''}`);
    }
  }
  return { ends: ends.sort(), seconds: second };
}

const positions = (game: Game) => [...game.world.players.values()].map((p) => p.position);

// Backoffs are random: each case holds for short, long and mixed ones.
let seed = 0;
beforeEach(() => {
  jest.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807 + 11) % 2147483647) / 2147483647);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());
const eachSeed = (check: () => void, seeds = 30) => {
  for (let s = 1; s <= seeds; s++) {
    seed = s * 7919;
    check();
  }
};

test('an arrival tells what they stand in front of, if anything (town-zy8.8)', () => {
  const walk = (to: At) => run(makeGame([[37, 28]], [], oldTown()), { 0: { 1: to } }).ends;
  expect(walk([37, 26])).toEqual(['p:1 arrived 37,26 for 37,26, in front of the stand']);
  expect(walk([36, 28])).toEqual(['p:1 arrived 36,28 for 36,28']);
});

describe('walks to a spot someone else is on, near or heading for (town-hda)', () => {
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

describe('walkers who meet where there is no room to pass (town-beo)', () => {
  type Walk = [from: At, to: At];
  const SEEDS = 10;
  // What a walk may take longer than with nobody else about: a few cells back out of the way and
  // forward again, and looking for a way again up to a second later, a few times.
  const MAKING_WAY = 15;

  // Only the cells drawn with a dot are open.
  const wallsOf = (rows: string[]) => {
    const walls: At[] = [];
    for (let x = 0; x < SIZE; x++) for (let y = 0; y < SIZE; y++) if (rows[y]?.[x] !== '.') walls.push([x, y]);
    return walls;
  };
  // Everyone sets out at once.
  const cross = (walks: Walk[], walls: At[], map?: SerializedWorldMap) =>
    run(makeGame(walks.map(([from]) => from), walls, map), { 0: Object.fromEntries(walks.map(([, to], i) => [i + 1, to])) });
  const arrivals = (walks: Walk[]) => walks.map(([, to], i) => `p:${i + 1} arrived ${to} for ${to}`).sort();
  const alone = (walks: Walk[], walls: At[]) => Math.max(...walks.map((walk) => cross([walk], walls).seconds));

  // A building of 5 by 6 cells, with one cell to walk on all round it.
  const RING = wallsOf(['.......', ...Array(6).fill('.#####.'), '.......']);
  // Two rooms, and between them a way of one cell.
  const HALL = wallsOf(['...######...', '............', '...######...']);

  test.each<[string, Walk[], At[]]>([
    ['along a building', [[[0, 0], [2, 7]], [[3, 7], [1, 0]]], RING],
    ['round its corner', [[[2, 0], [0, 6]], [[1, 7], [4, 0]]], RING],
    ['in the only way between two rooms', [[[0, 0], [10, 0]], [[11, 2], [1, 2]]], HALL],
  ])('two, %s: both arrive, little later than each alone', (_, walks, walls) => {
    const unhindered = alone(walks, walls);
    eachSeed(() => {
      const { ends, seconds } = cross(walks, walls);
      expect(ends).toEqual(arrivals(walks));
      expect(seconds).toBeLessThanOrEqual(unhindered + MAKING_WAY);
    }, SEEDS);
  });

  test('two who swap places on open ground step round each other, a few seconds later than alone', () => {
    const walks: Walk[] = [[[5, 10], [13, 10]], [[13, 10], [5, 10]]];
    const unhindered = alone(walks, []);
    eachSeed(() => {
      const { ends, seconds } = cross(walks, []);
      expect(ends).toEqual(arrivals(walks));
      expect(seconds).toBeLessThanOrEqual(unhindered + 5);
    }, SEEDS);
  });

  test.each<[string, Walk[]]>([
    ['two and two', [[[0, 0], [10, 0]], [[1, 0], [11, 0]], [[11, 2], [1, 2]], [[10, 2], [0, 2]]]],
    ['three and one', [[[0, 0], [10, 0]], [[11, 2], [1, 2]], [[1, 0], [11, 0]], [[2, 0], [9, 0]]]],
  ])('%s, in the only way between two rooms: all arrive, one after another', (_, walks) => {
    const unhindered = alone(walks, HALL);
    eachSeed(() => {
      const { ends, seconds } = cross(walks, HALL);
      expect(ends).toEqual(arrivals(walks));
      expect(seconds).toBeLessThanOrEqual(walks.length * unhindered);
    }, SEEDS);
  });

  test('one deep in a way with no other end backs out of all of it for the one who comes out, and is not given up for it', () => {
    const deadEnd = wallsOf(['#################...', '....................', '#################...']);
    eachSeed(() => {
      // The one who comes out stands in the way until the other is there.
      const game = makeGame([[2, 1], [19, 1]], deadEnd);
      const { ends, seconds } = run(game, { 0: { 2: [0, 1] }, 22: { 1: [19, 0] } });
      expect(ends).toEqual(['p:1 arrived 19,0 for 19,0', 'p:2 arrived 0,1 for 0,1']);
      // Longer without getting nearer than a walk is otherwise given up after.
      expect(seconds).toBeGreaterThan(55);
    }, SEEDS);
  });

  test('someone stops in the way as they get there: goes the long way round, and is not given up for it', () => {
    eachSeed(() => {
      const { ends } = cross([[[0, 0], [0, 6]], [[0, 7], [0, 4]]], RING);
      expect(ends).toEqual(['p:1 arrived 0,6 for 0,6', 'p:2 arrived 0,4 for 0,4']);
    }, SEEDS);
  });

  test('two shut in with each other, with nowhere to make way: both are told they are blocked, after 20 s', () => {
    eachSeed(() => {
      const { ends, seconds } = cross([[[0, 0], [6, 0]], [[6, 0], [0, 0]]], wallsOf(['.......']));
      expect(ends).toHaveLength(2);
      expect(ends.every((end) => end.endsWith(' blocked'))).toBe(true);
      expect(seconds).toBeGreaterThan(20);
      expect(seconds).toBeLessThan(30);
    }, SEEDS);
  });

  test('sixteen crossing round a building: every walk ends, all but one or two where they were bound for', () => {
    // One cell wide to the west of the building, open ground to the other sides.
    const rows = [...Array(5).fill('..............'), ...Array(6).fill('.#####........'), ...Array(5).fill('..............')];
    const open = rows.flatMap((row, y) => [...row].flatMap((cell, x): At[] => (cell === '.' ? [[x, y]] : [])));
    let there = 0;
    eachSeed(() => {
      const cells = open.map((cell) => ({ cell, at: Math.random() })).sort((a, b) => a.at - b.at).map(({ cell }) => cell);
      const { ends } = cross(cells.slice(0, 16).map((from, i): Walk => [from, cells[16 + i]]), wallsOf(rows));
      expect(ends).toHaveLength(16);
      there += ends.filter((end) => end.includes(' arrived ')).length;
    }, 3);
    expect(there).toBeGreaterThanOrEqual(3 * 16 - 2);
  });

  // A survey, to be run by hand (about a minute): pairs who swap sides of a building of 5 by 6 cells, at every
  // fourth place on the town map where one fits with a cell to walk on round it.
  test.skip('survey: swapping sides of a building on the town map', () => {
    const map = defaultWorldMap();
    const [w, h] = [5, 6];
    const box = (x: number, y: number, dx: number, dy: number) => Array.from({ length: dx * dy }, (_, i): At => [x + (i % dx), y + Math.floor(i / dx)]);
    const things = new Set(map.things!.flatMap(({ cells }) => cells.map(String)));
    const open = ([x, y]: At) => !things.has(String([x, y])) && map.objectTiles.every((layer) => layer[x]?.[y] === -1);
    const grass = ([x, y]: At) => tileProps(topTile(map, x, y))?.classId === 'ground.grass';
    const places = box(1, 1, map.townWidth! - w - 1, map.height - h - 1).filter(([x, y]) => box(x - 1, y - 1, w + 2, h + 2).every(open) && box(x, y, w, h).every(grass));
    const seconds: number[] = [];
    let blocked = 0;
    for (const [x, y] of places.filter((_, i) => i % 4 === 0)) {
      const closed = new Set(box(x, y, w, h).map(String));
      const objectTiles = map.objectTiles.map((layer) => layer.map((column, cx) => column.map((tile, cy) => (closed.has(String([cx, cy])) ? 0 : tile))));
      const across: Walk[] = [[[x - 1, y + 2], [x + 5, y + 2]], [[x + 2, y - 1], [x + 2, y + 6]], [[x - 1, y + 2], [x + 5, y + 3]], [[x + 2, y - 1], [x + 1, y + 6]]];
      for (const [a, b] of across) {
        eachSeed(() => {
          const { ends, seconds: took } = cross([[a, b], [b, a]], [], { ...map, objectTiles });
          seconds.push(took);
          blocked += ends.filter((end) => end.endsWith(' blocked')).length;
        }, 3);
      }
    }
    seconds.sort((a, b) => a - b);
    process.stdout.write(`${JSON.stringify({ places: places.length, pairs: seconds.length, median: seconds[seconds.length >> 1], longest: seconds.at(-1), blocked })}\n`);
    expect(seconds.at(-1)).toBeLessThan(60);
  }, 600_000);
});

test('someone who comes in when every random cell tried is blocked is put on open ground all the same', () => {
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const world = { nextId: 100, conversations: [], agents: [], players: [] };
  const game = new Game(engine, 'world' as any, { world, playerDescriptions: [], agentDescriptions: [], worldMap: oldTown() });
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

describe('roads are quicker to walk on (town-yw4)', () => {
  // A road two rows wide, rows 10 and 11, from one side of the map to the other.
  const ROAD = (() => {
    const town = defaultWorldMap();
    const [x, y] = town.places!.find((p) => p.id === 'north-road')!.cells[0];
    return topTile(town, x, y);
  })();
  const route = (from: At, to: At, others: At[] = []) => {
    const game = makeGame([from, ...others]);
    for (const column of game.worldMap.bgTiles[0]) column.fill(ROAD, 10, 12);
    const { path, length } = findRoute(game, 0, [...game.world.players.values()][0], { x: to[0], y: to[1] })!;
    return { corners: path.map(([x, y]) => `${x},${y}`), seconds: path[path.length - 1][4] / 1000, length };
  };

  test('a cell of road takes four fifths of the time of one of grass, and half a step is walked on each', () => {
    expect(route([2, 3], [12, 3]).seconds).toBeCloseTo(10 / 0.75);
    expect(route([2, 10], [12, 10]).seconds).toBeCloseTo(8 / 0.75);
    // Off the road: one step on it, one half on it, one on grass.
    expect(route([2, 10], [2, 13]).seconds).toBeCloseTo((0.8 + 0.9 + 1) / 0.75);
  });

  test('of ways as long as each other the one by the road is taken', () => {
    const { corners, length } = route([2, 6], [16, 14]);
    // 14 cells across, all on the road.
    expect(length).toBeCloseTo(14 * 0.8 + 3 + 0.9 + 0.8 + 0.9 + 2);
    expect(corners.some((c) => /^2,1[01]$/.test(c)) && corners.some((c) => /^16,1[01]$/.test(c))).toBe(true);
  });

  test('a short way off is walked to a road, and a long one is not', () => {
    expect(route([1, 9], [18, 9]).corners).toContain('18,10');
    expect(route([1, 5], [18, 5]).corners).toEqual(['1,5', '18,5']);
    expect(route([8, 9], [9, 9]).corners).toEqual(['8,9', '9,9']);
  });

  test('from part of the way between two cells it takes what is left of that step', () => {
    const whole = route([5, 9], [5, 10]).seconds;
    for (const y of [9.2, 9.5, 9.8]) expect(route([5, y], [5, 10]).seconds).toBeCloseTo(whole * (10 - y));
  });

  test('on the town map every route is the quickest there is, and bridges are roads', () => {
    const worldMap = defaultWorldMap();
    const bridge = worldMap.places!.find((p) => p.classId === 'ground.bridge')!;
    expect(bridge.cells.every(([x, y]) => isRoadCell(worldMap, x, y))).toBe(true);
    const cost = ([x, y]: At) => (isRoadCell(worldMap, x, y) ? 0.8 : 1);
    const from: At = [33, 22];
    // Every cell's quickest time by going over all steps until none gets quicker.
    const { width, height } = worldMap;
    const best = new Map<string, number>([[`${from}`, 0]]);
    for (let queue: At[] = [from]; queue.length; ) {
      const cell = queue.shift()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const next: At = [cell[0] + dx, cell[1] + dy];
        if (next[0] < 0 || next[1] < 0 || next[0] >= width || next[1] >= height || worldMap.objectTiles.some((l) => l[next[0]][next[1]] !== -1)) continue;
        const to = best.get(`${cell}`)! + (cost(cell) + cost(next)) / 2;
        if (to > (best.get(`${next}`) ?? Infinity) - 1e-9) continue;
        best.set(`${next}`, to);
        queue.push(next);
      }
    }
    const game = makeGame([from], [], worldMap);
    const [player] = game.world.players.values();
    const ends = [...best.keys()].filter((_, i) => i % 9 === 1);
    expect(ends.length).toBeGreaterThan(100);
    for (const end of ends) {
      const [x, y] = end.split(',').map(Number);
      expect(findRoute(game, 0, player, { x, y })!.length).toBeCloseTo(best.get(end)!, 2);
    }
  });
});
