import { Game } from './game';
import { SerializedPlayer } from './player';
import { SerializedWorldMap } from './worldMap';
import {
  inMainArea,
  isWalkable,
  nearestWalkable,
  pathCrossesBlocked,
  validateWorldMap,
  worldMapsEqual,
} from './mapRefresh';
import { Path } from '../util/types';
import { defaultWorldMap } from '../map';

const SIZE = 10;
const emptyLayer = () => Array.from({ length: SIZE }, () => Array(SIZE).fill(-1));

function makeMap(blocked: Array<[number, number]> = []): SerializedWorldMap {
  const objectTiles = emptyLayer();
  for (const [x, y] of blocked) {
    objectTiles[x][y] = 1;
  }
  return {
    width: SIZE,
    height: SIZE,
    tileSetUrl: '',
    tileSetDimX: 32,
    tileSetDimY: 32,
    tileDim: 32,
    bgTiles: [emptyLayer()],
    objectTiles: [objectTiles],
    animatedSprites: [],
  };
}

function player(id: string, x: number, y: number, extra: Partial<SerializedPlayer> = {}) {
  return { id, lastInput: 0, position: { x, y }, facing: { dx: 1, dy: 0 }, speed: 0, ...extra };
}

// A straight path from (x0, y) to (x1, y), one tile per 100ms starting at t0.
function horizontalPath(x0: number, x1: number, y: number, t0: number): Path {
  const dx = Math.sign(x1 - x0);
  return [
    [x0, y, dx, 0, t0],
    [x1, y, dx, 0, t0 + Math.abs(x1 - x0) * 100],
  ];
}

test('refreshMap moves stuck players, re-plans blocked paths, and is idempotent', () => {
  const now = 1000;
  const keptPathfinding = {
    destination: { x: 8, y: 0 },
    started: now,
    state: { kind: 'moving' as const, path: horizontalPath(6, 8, 0, now) },
  };
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const game = new Game(engine, 'world' as any, {
    world: {
      nextId: 100,
      conversations: [],
      agents: [],
      players: [
        // Stands where the new wall goes.
        player('p:1', 5, 4),
        // Stands well clear of it.
        player('p:2', 2, 7, { facing: { dx: 0, dy: -1 } }),
        // Walking through the new wall.
        player('p:3', 1, 2, {
          pathfinding: {
            destination: { x: 8, y: 2 },
            started: now,
            state: { kind: 'moving', path: horizontalPath(1, 8, 2, now) },
          },
        }),
        // Walking on the far side of it.
        player('p:4', 6, 0, { pathfinding: keptPathfinding }),
      ],
    },
    playerDescriptions: [],
    agentDescriptions: [],
    worldMap: makeMap(),
  });
  const get = (id: string) => game.world.players.get(id as any)!;
  const fineBefore = get('p:2').serialize();

  // Wall down column 5 with a gap at y=8.
  const wall: Array<[number, number]> = [];
  for (let y = 1; y < SIZE; y++) if (y !== 8) wall.push([5, y]);
  const result = game.handleInput(now, 'refreshMap', { map: makeMap(wall) }) as any;

  const stuck = get('p:1');
  expect(stuck.position).toEqual({ x: 6, y: 4 });
  expect(result.relocated).toEqual([
    { playerId: 'p:1', from: { x: 5, y: 4 }, to: { x: 6, y: 4 } },
  ]);
  expect(get('p:2').serialize()).toEqual(fineBefore);
  expect(get('p:4').pathfinding).toEqual(keptPathfinding);
  expect(result.replanned).toEqual(['p:3']);
  expect(get('p:3').pathfinding).toEqual({
    destination: { x: 8, y: 2 },
    started: now,
    state: { kind: 'needsPath' },
  });
  // The new map is saved together with the moved players.
  const diff = game.takeDiff();
  expect(diff.worldMap && worldMapsEqual(diff.worldMap, makeMap(wall))).toBe(true);
  expect(diff.world.players.find((p) => p.id === 'p:1')!.position).toEqual({ x: 6, y: 4 });

  // Running the game forward, the walker routes around the wall and nobody
  // ever stands on a blocked cell.
  let t = now;
  game.beginStep(t);
  for (let i = 0; i < 1000 && get('p:3').pathfinding; i++) {
    game.tick(t);
    for (const p of game.world.players.values()) {
      expect(isWalkable(game.worldMap, p.position)).toBe(true);
    }
    t += 100;
  }
  expect(get('p:3').position).toEqual({ x: 8, y: 2 });

  // A second run with the same map changes nothing and writes nothing.
  game.takeDiff();
  const players = [...game.world.players.values()].map((p) => p.serialize());
  const again = game.handleInput(t, 'refreshMap', { map: makeMap(wall) });
  expect(again).toEqual({ changed: false, relocated: [], replanned: [], takenDown: [] });
  expect([...game.world.players.values()].map((p) => p.serialize())).toEqual(players);
  expect(game.takeDiff().worldMap).toBeUndefined();
});

test('map refresh helpers handle the edge cases', () => {
  // Nearest walkable cell: avoids other players, searches through blocked
  // areas, and brings out-of-bounds players back onto the map.
  const map = makeMap([
    [5, 5],
    [5, 4],
    [5, 6],
  ]);
  expect(nearestWalkable(map, { x: 5, y: 5 }, [{ x: 6, y: 5 }])).toEqual({ x: 4, y: 5 });
  const block: Array<[number, number]> = [];
  for (let x = 4; x <= 6; x++) for (let y = 4; y <= 6; y++) block.push([x, y]);
  const to = nearestWalkable(makeMap(block), { x: 5, y: 5 })!;
  expect(Math.abs(to.x - 5) + Math.abs(to.y - 5)).toBe(2);
  expect(nearestWalkable(makeMap(), { x: 12, y: 3 })).toEqual({ x: 9, y: 3 });

  // Only the part of a path still ahead counts: at t=350 the walker is at
  // x=4.5, past the blocked cell at x=2.
  const path = horizontalPath(1, 8, 2, 0);
  expect(pathCrossesBlocked(makeMap([[2, 2]]), path, 50)).toBe(true);
  expect(pathCrossesBlocked(makeMap([[2, 2]]), path, 350)).toBe(false);

  // A malformed map is rejected (it would break collision checks every tick);
  // the real map is accepted.
  const bad = makeMap();
  bad.objectTiles[0][3].pop();
  expect(() => validateWorldMap(bad)).toThrow(/rows/);
  expect(() => validateWorldMap(defaultWorldMap())).not.toThrow();

  // The real map is the new town (64x48, 16 px tiles). Plateau tops such as the knoll are blocked.
  // A bare forest cell on the west edge, walled in by trees, is walkable but can't be walked out of:
  // joining and map refreshes never place anyone there (town-mim).
  const real = defaultWorldMap();
  // The town is 64 wide; the grid goes on east of it, for the room inside the public building (town-4rn.4).
  expect([real.townWidth, real.width, real.height, real.tileDim]).toEqual([64, 86, 48, 16]);
  expect(isWalkable(real, { x: 5, y: 33 })).toBe(false);
  expect(isWalkable(real, { x: 0, y: 2 }) && !inMainArea(real, { x: 0, y: 2 })).toBe(true);
  expect(inMainArea(real, nearestWalkable(real, { x: 0, y: 2 })!)).toBe(true);
  // The bridge crosses the stream; the stream either side of it is blocked.
  expect(isWalkable(real, { x: 25, y: 26 }) && isWalkable(real, { x: 25, y: 27 })).toBe(true);
  expect(isWalkable(real, { x: 25, y: 25 }) || isWalkable(real, { x: 25, y: 28 })).toBe(false);
});
