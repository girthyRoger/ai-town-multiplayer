import { ROAD_SPEED, movementSpeed } from '../../data/characterList';
import { COLLISION_THRESHOLD, NARROW_WAY } from '../constants';
import { EPSILON, compressPath, distance, manhattanDistance, pathPosition, pointsEqual } from '../util/geometry';
import { MinHeap } from '../util/minheap';
import { Path, Point, Vector } from '../util/types';
import { Game } from './game';
import { GameId } from './ids';
import { Player, SerializedPlayer } from './player';
import { paceOf } from './body';
import { isRoadCell } from './tileClasses';
import { standStill } from './work';
import type { SerializedWorldMap, WorldMap } from './worldMap';

type PathCandidate = {
  position: Point;
  facing?: Vector;
  t: number;
  length: number;
  cost: number;
  prev?: PathCandidate;
};

export { standStill as stopPlayer };

/** Where a player is at a moment since the last step of the engine saved them: further along the walk they are on, if any. */
export const positionAt = ({ position, pathfinding }: Pick<SerializedPlayer, 'position' | 'pathfinding'>, now: number): Point =>
  pathfinding?.state.kind === 'moving' ? pathPosition(pathfinding.state.path as Path, now).position : position;

// A walk given up because the player made no progress for PATHFINDING_NO_PROGRESS_TIMEOUT: the
// player stays where they are and the reason is kept for them to see (town-5gf).
export function giveUpWalk(player: Player, now: number, reason: 'blocked') {
  const destination = player.pathfinding?.destination;
  standStill(player);
  if (destination) {
    player.lastStop = { reason, destination, at: now };
  }
}

// Where those of `players` are who can be in someone's way: not those in a doorway, who are walked through, nor those who are carried.
const inTheWay = (map: WorldMap, players: Player[]) => players.filter((p) => p.liftedBy === undefined).map((p) => p.position).filter((position) => !map.isInDoorway(position));

// The cell nearest to `from`, on foot past `others`, that `wanted` takes, and the steps to it.
function nearestCell(map: WorldMap, from: Point, others: Point[], wanted: (cell: Point) => boolean) {
  // From between two cells: either, if nobody keeps them off it.
  const queue = [Math.floor, Math.ceil]
    .map((whole) => ({ x: whole(from.x), y: whole(from.y), steps: 0 }))
    .filter((cell) => others.every((other) => distance(other, cell) >= COLLISION_THRESHOLD));
  const seen = new Set<number>(queue.map(({ x, y }) => x * map.height + y));
  for (let head = 0; head < queue.length; head++) {
    const { x, y, steps } = queue[head];
    if (wanted({ x, y })) {
      return { cell: { x, y }, steps };
    }
    for (const next of [
      { x: x + 1, y },
      { x: x - 1, y },
      { x, y: y + 1 },
      { x, y: y - 1 },
    ]) {
      const i = next.x * map.height + next.y;
      if (!seen.has(i) && !blockedWithPositions(next, others, map)) {
        seen.add(i);
        queue.push({ ...next, steps: steps + 1 });
      }
    }
  }
  return null;
}

// How many cells it is from `from` to `destination` if no other player is in the way or on it; null
// when it can't be walked to on the map at all. When it can, and nobody is on it, a route cut off by
// other players waits for the way to clear instead of settling for the nearest point (town-5gf).
export function stepsIgnoringPlayers(game: Game, from: Point, destination: Point) {
  if (blockedWithPositions(destination, [], game.worldMap)) {
    return null;
  }
  return nearestCell(game.worldMap, from, [], (cell) => pointsEqual(cell, destination))?.steps ?? null;
}

// How far along a route its walker would run into someone at `spot`; null when they pass them by.
function meets(route: Path, spot: Point): number | null {
  let walked = 0;
  for (let i = 0; i + 1 < route.length; i++) {
    const [[x0, y0], [x1, y1]] = [route[i], route[i + 1]];
    const length = distance({ x: x0, y: y0 }, { x: x1, y: y1 });
    const along = length && ((spot.x - x0) * (x1 - x0) + (spot.y - y0) * (y1 - y0)) / length;
    const nearest = Math.min(Math.max(along, 0), length);
    const share = length && nearest / length;
    if (distance({ x: x0 + share * (x1 - x0), y: y0 + share * (y1 - y0) }, spot) < COLLISION_THRESHOLD) {
      return walked + nearest;
    }
    walked += length;
  }
  return null;
}

// The point so many cells along a route, however fast each part of it is walked.
function pointAlong(route: Path, cells: number): Point {
  for (let i = 0; i + 1 < route.length; i++) {
    const [[x0, y0], [x1, y1]] = [route[i], route[i + 1]];
    const length = distance({ x: x0, y: y0 }, { x: x1, y: y1 });
    if (cells < length) return { x: x0 + (cells / length) * (x1 - x0), y: y0 + (cells / length) * (y1 - y0) };
    cells -= length;
  }
  const [x, y] = route[route.length - 1];
  return { x, y };
}

// The way round everyone else to where `player` is walking. Someone who is walking and still on that spot
// is not in the way from further off: they will have left it.
export function routeRound(game: Game, now: number, player: Player) {
  const { destination } = player.pathfinding!;
  const far = manhattanDistance(player.position, destination) > NARROW_WAY.sidestep;
  const others = [...game.world.players.values()].filter(
    (p) => p.id !== player.id && !(far && p.pathfinding && distance(p.position, destination) < COLLISION_THRESHOLD),
  );
  return findRoute(game, now, player, destination, others);
}

// The way `player` would go if everyone who is walking were out of it.
function routePastWalkers(game: Game, now: number, player: Player) {
  const standing = [...game.world.players.values()].filter((p) => p.id !== player.id && !p.pathfinding);
  return findRoute(game, now, player, player.pathfinding!.destination, standing);
}

// What `player` does about walkers in their way (town-beo), given the `route` round them, if any:
// - 'wait': there is no room to pass them, and they come this way;
// - a route: straight on, as whoever is in the way makes way or goes the same way, or to the nearest cell off their way;
// - null: nothing, and the route holds: nobody walking is in the way, going round them is as good as making way, or
//   there is nowhere to go to make way.
// `ahead`: the walkers in the way.
// Of two who are in each other's way one goes on and the other gives way: the one with fewer steps to where
// they are out of the way, or of two as near to that, the one whose id is the later. So both come to the same.
export function passWalkers(
  game: Game,
  now: number,
  player: Player,
  route: Route | null,
): { next: 'wait' | Route | null; ahead: Player[] } {
  const round = route && !route.newDestination ? route.length : Infinity;
  const straight = routePastWalkers(game, now, player);
  if (!straight || straight.newDestination || round < straight.length + EPSILON) {
    return { next: null, ahead: [] };
  }
  const roomToPass = round <= straight.length + NARROW_WAY.sidestep;
  const others = [...game.world.players.values()].filter((p) => p.id !== player.id);
  const ahead = others.flatMap((other) => {
    const at = other.pathfinding && !game.worldMap.isInDoorway(other.position) ? meets(straight.path, other.position) : null;
    return at !== null && at <= NARROW_WAY.ahead ? [{ other, at, theirs: routePastWalkers(game, now, other)?.path }] : [];
  });
  const answer = (next: 'wait' | Route | null) => ({ next, ahead: ahead.map(({ other }) => other) });
  const opposed = ahead.flatMap(({ other, theirs }) => (theirs && meets(theirs, player.position) !== null ? [{ other, theirs }] : []));
  if (opposed.length === 0) {
    if (roomToPass) {
      return answer(null);
    }
    // Whoever comes along the way to be walked is let out of it first; whoever goes the same way is followed.
    const coming = ahead.some(({ at, theirs }) => {
      for (let cells = 1; theirs && cells + 1 <= at; cells++) {
        if (meets(theirs, pointAlong(straight.path, cells)) !== null) return true;
      }
      return false;
    });
    if (coming) {
      return answer('wait');
    }
    return answer(ahead.some(({ other }) => other.pathfinding!.state.kind === 'moving') ? straight : null);
  }
  const offWay = (from: Player, ways: Path[]) => {
    const past = inTheWay(game.worldMap, [...game.world.players.values()].filter((p) => p.id !== from.id));
    return nearestCell(game.worldMap, from.position, past, (cell) => game.worldMap.isInDoorway(cell) || ways.every((way) => meets(way, cell) === null));
  };
  const mine = offWay(player, opposed.map(({ theirs }) => theirs))?.steps ?? Infinity;
  const first = opposed.filter(({ other }) => {
    const steps = offWay(other, [straight.path])?.steps ?? Infinity;
    return steps === mine ? other.id < player.id : mine < steps;
  });
  if (first.length === 0) {
    return answer(straight);
  }
  if (roomToPass) {
    return answer(null);
  }
  const aside = offWay(player, first.map(({ theirs }) => theirs));
  if (round <= straight.length + 2 * (aside?.steps ?? Infinity)) {
    return answer(null);
  }
  // In a doorway they are out of the way where they are.
  if (aside && pointsEqual(aside.cell, player.position)) {
    return answer('wait');
  }
  return answer(aside && findRoute(game, now, player, aside.cell));
}

// Whether another player stands on `spot`, or so near it that `player` can't stand there.
export function standsOn(game: Game, spot: Point, player: Player) {
  return [...game.world.players.values()].some(
    (p) => p.id !== player.id && !p.pathfinding && p.liftedBy === undefined && distance(p.position, spot) < COLLISION_THRESHOLD,
  );
}

export function movePlayer(
  game: Game,
  now: number,
  player: Player,
  destination: Point,
  allowInConversation?: boolean,
  // The conversation this walk is for, when the engine walks the player to meet their partner.
  meeting?: string,
  // The engine walks them to the next cell of the work they are at (town-8lk.12).
  atWork?: boolean,
) {
  if (Math.floor(destination.x) !== destination.x || Math.floor(destination.y) !== destination.y) {
    throw new Error(`Non-integral destination: ${JSON.stringify(destination)}`);
  }
  const { position } = player;
  // Close enough to current position or destination => no-op.
  if (pointsEqual(position, destination)) {
    return;
  }
  // Don't allow players in a conversation to move.
  const inConversation = [...game.world.conversations.values()].some(
    (c) => c.participants.get(player.id)?.status.kind === 'participating',
  );
  if (inConversation && !allowInConversation) {
    throw new Error(`Can't move when in a conversation. Leave the conversation first!`);
  }
  // Someone on a chair gets up first (town-7lw.1).
  player.standUp(game);
  delete player.lastStop;
  player.pathfinding = {
    destination: destination,
    started: now,
    lastProgress: now,
    state: {
      kind: 'needsPath',
    },
    ...(meeting ? { meeting } : {}),
    ...(atWork ? { atWork } : {}),
  };
  return;
}

// What a cell of road costs, where one of other ground costs 1: the time it takes to walk (town-yw4).
const ROAD_COST = 1 / ROAD_SPEED;
const cellCost = (map: WorldMap, x: number, y: number) => (isRoadCell(map, x, y) ? ROAD_COST : 1);
// What it costs to go from one point to the next, no more than a cell on and in one line: half of a cell's step is on each cell.
function stepCost(map: WorldMap, a: Point, b: Point) {
  const from = cellCost(map, Math.floor(Math.min(a.x, b.x)), Math.floor(Math.min(a.y, b.y)));
  const to = cellCost(map, Math.ceil(Math.max(a.x, b.x)), Math.ceil(Math.max(a.y, b.y)));
  return (distance(a, b) * (from + to)) / 2;
}

// The quickest way. `length`: how long it takes, as the cells of plain ground walked in that time. `newDestination`: as near as it gets, when it does not get there.
export type Route = { path: Path; length: number; newDestination: Point | null };

export function findRoute(
  game: Game,
  now: number,
  player: Player,
  destination: Point,
  // Who is in the way.
  others = [...game.world.players.values()].filter((p) => p.id !== player.id),
): Route | null {
  const otherPositions = inTheWay(game.worldMap, others);
  const minDistances: PathCandidate[][] = [];
  const explore = (current: PathCandidate): Array<PathCandidate> => {
    const { x, y } = current.position;
    const neighbors = [];

    // If we're not on a grid point, first try to move horizontally
    // or vertically to a grid point. Note that this can create very small
    // deltas between the current position and the nearest grid point so
    // be careful to preserve the `facing` vectors rather than trying to
    // derive them anew.
    if (x !== Math.floor(x)) {
      neighbors.push(
        { position: { x: Math.floor(x), y }, facing: { dx: -1, dy: 0 } },
        { position: { x: Math.floor(x) + 1, y }, facing: { dx: 1, dy: 0 } },
      );
    }
    if (y !== Math.floor(y)) {
      neighbors.push(
        { position: { x, y: Math.floor(y) }, facing: { dx: 0, dy: -1 } },
        { position: { x, y: Math.floor(y) + 1 }, facing: { dx: 0, dy: 1 } },
      );
    }
    // Otherwise, just move to adjacent grid points.
    if (x == Math.floor(x) && y == Math.floor(y)) {
      neighbors.push(
        { position: { x: x + 1, y }, facing: { dx: 1, dy: 0 } },
        { position: { x: x - 1, y }, facing: { dx: -1, dy: 0 } },
        { position: { x, y: y + 1 }, facing: { dx: 0, dy: 1 } },
        { position: { x, y: y - 1 }, facing: { dx: 0, dy: -1 } },
      );
    }
    const next = [];
    for (const { position, facing } of neighbors) {
      if (blockedWithPositions(position, otherPositions, game.worldMap)) {
        continue;
      }
      const step = stepCost(game.worldMap, current.position, position);
      const length = current.length + step;
      // At least: as if it were road all the way.
      const remaining = manhattanDistance(position, destination) * ROAD_COST;
      const path = {
        position,
        facing,
        // Movement speed is in tiles per second, on plain ground.
        t: current.t + (step / speed) * 1000,
        length,
        cost: length + remaining,
        prev: current,
      };
      const existingMin = minDistances[position.y]?.[position.x];
      if (existingMin && existingMin.cost <= path.cost + EPSILON) {
        continue;
      }
      minDistances[position.y] ??= [];
      minDistances[position.y][position.x] = path;
      next.push(path);
    }
    return next;
  };

  const speed = movementSpeed * paceOf(player);
  const startingLocation = player.position;
  const startingPosition = { x: startingLocation.x, y: startingLocation.y };
  let current: PathCandidate | undefined = {
    position: startingPosition,
    facing: player.facing,
    t: now,
    length: 0,
    cost: manhattanDistance(startingPosition, destination) * ROAD_COST,
    prev: undefined,
  };
  let bestCandidate = current;
  const minheap = MinHeap<PathCandidate>((p0, p1) => p0.cost > p1.cost);
  while (current) {
    if (pointsEqual(current.position, destination)) {
      break;
    }
    if (
      manhattanDistance(current.position, destination) <
      manhattanDistance(bestCandidate.position, destination)
    ) {
      bestCandidate = current;
    }
    for (const candidate of explore(current)) {
      minheap.push(candidate);
    }
    current = minheap.pop();
  }
  let newDestination = null;
  if (!current) {
    if (bestCandidate.length === 0) {
      return null;
    }
    current = bestCandidate;
    newDestination = current.position;
  }
  const { length } = current;
  const densePath = [];
  let facing = current.facing!;
  while (current) {
    densePath.push({ position: current.position, t: current.t, facing });
    facing = current.facing!;
    current = current.prev;
  }
  densePath.reverse();

  return { path: compressPath(densePath), length, newDestination };
}

/** What keeps a walker from being at `pos` on their way: as `blocked`, but for whoever is in a doorway. */
export function blockedOnWalk(game: Game, pos: Point, walker: Player) {
  const others = [...game.world.players.values()].filter((p) => p.id !== walker.id);
  return blockedWithPositions(pos, inTheWay(game.worldMap, others), game.worldMap);
}

/** What keeps someone from being put, or sent to stand, at `pos`: anyone who is there, in a doorway too. */
export function blocked(game: Game, now: number, pos: Point, playerId?: GameId<'players'>) {
  const otherPositions = [...game.world.players.values()]
    .filter((p) => p.id !== playerId && p.liftedBy === undefined)
    .map((p) => p.position);
  return blockedWithPositions(pos, otherPositions, game.worldMap);
}

export function blockedWithPositions(position: Point, otherPositions: Point[], map: WorldMap) {
  if (isNaN(position.x) || isNaN(position.y)) {
    throw new Error(`NaN position in ${JSON.stringify(position)}`);
  }
  if (position.x < 0 || position.y < 0 || position.x >= map.width || position.y >= map.height) {
    return 'out of bounds';
  }
  for (const layer of map.objectTiles) {
    if (layer[Math.floor(position.x)][Math.floor(position.y)] !== -1) {
      return 'world blocked';
    }
  }
  for (const otherPosition of otherPositions) {
    if (distance(otherPosition, position) < COLLISION_THRESHOLD) {
      return 'player';
    }
  }
  return null;
}
