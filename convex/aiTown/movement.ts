import { movementSpeed } from '../../data/characters';
import { COLLISION_THRESHOLD } from '../constants';
import { compressPath, distance, manhattanDistance, pathPosition, pointsEqual } from '../util/geometry';
import { MinHeap } from '../util/minheap';
import { Path, Point, Vector } from '../util/types';
import { Game } from './game';
import { GameId } from './ids';
import { Player, SerializedPlayer } from './player';
import { standStill } from './work';
import { WorldMap } from './worldMap';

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

// Whether `destination` is somewhere `player` could walk to if no other player were in the way or
// on it: a walkable cell connected to theirs on the map. When it is, and nobody is on it, a route
// cut off by other players waits for the way to clear instead of settling for the nearest point
// (town-5gf).
export function reachableIgnoringPlayers(game: Game, player: Player, destination: Point) {
  const map = game.worldMap;
  if (blockedWithPositions(destination, [], map)) {
    return false;
  }
  const start = { x: Math.round(player.position.x), y: Math.round(player.position.y) };
  const seen = new Set<number>([start.x * map.height + start.y]);
  const queue: Point[] = [start];
  for (let head = 0; head < queue.length; head++) {
    const { x, y } = queue[head];
    if (x === destination.x && y === destination.y) {
      return true;
    }
    for (const next of [
      { x: x + 1, y },
      { x: x - 1, y },
      { x, y: y + 1 },
      { x, y: y - 1 },
    ]) {
      const i = next.x * map.height + next.y;
      if (!seen.has(i) && !blockedWithPositions(next, [], map)) {
        seen.add(i);
        queue.push(next);
      }
    }
  }
  return false;
}

// The other players on `spot`, or so near it that `player` can't stand there.
export function playersOn(game: Game, spot: Point, player: Player) {
  return [...game.world.players.values()].filter(
    (p) => p.id !== player.id && distance(p.position, spot) < COLLISION_THRESHOLD,
  );
}

// What `player`, as near their spot as they can get, does about the players on it (town-hda):
// - 'end' the walk there: someone stands on it, or they are in each other's way for good;
// - 'wait': whoever is on it is walking, so moves on, or gets there first;
// - a cell to step back to: they keep each other off their spots, and the other one is nearer
//   theirs (so gets it), as when two walk to the same one.
export function atTakenSpot(
  game: Game,
  now: number,
  player: Player,
  spot: Point,
  on: Player[],
): 'end' | 'wait' | Point {
  if (on.some((p) => !p.pathfinding)) {
    return 'end';
  }
  const { x, y } = player.position;
  const mine = distance(player.position, spot);
  const first = on.filter((p) => {
    const theirs = p.pathfinding!.destination;
    if (distance(player.position, theirs) >= COLLISION_THRESHOLD) return false;
    // A walk to meet a partner is the engine's and never steps back.
    if (p.pathfinding!.meeting) return true;
    const left = distance(p.position, theirs);
    return left < mine || (left === mine && p.id < player.id);
  });
  if (first.length === 0) {
    return 'wait';
  }
  // The cells either side of them, on the line they walk along.
  const cells = [
    { x: Math.floor(x), y: Math.floor(y) },
    { x: Math.ceil(x), y: Math.ceil(y) },
  ];
  const back = cells.find(
    (cell) =>
      !pointsEqual(cell, player.position) &&
      !blocked(game, now, cell, player.id) &&
      first.every((p) => distance(cell, p.pathfinding!.destination) >= COLLISION_THRESHOLD),
  );
  return back ?? 'end';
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

export function findRoute(game: Game, now: number, player: Player, destination: Point) {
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
      const segmentLength = distance(current.position, position);
      const length = current.length + segmentLength;
      if (blocked(game, now, position, player.id)) {
        continue;
      }
      const remaining = manhattanDistance(position, destination);
      const path = {
        position,
        facing,
        // Movement speed is in tiles per second.
        t: current.t + (segmentLength / movementSpeed) * 1000,
        length,
        cost: length + remaining,
        prev: current,
      };
      const existingMin = minDistances[position.y]?.[position.x];
      if (existingMin && existingMin.cost <= path.cost) {
        continue;
      }
      minDistances[position.y] ??= [];
      minDistances[position.y][position.x] = path;
      next.push(path);
    }
    return next;
  };

  const startingLocation = player.position;
  const startingPosition = { x: startingLocation.x, y: startingLocation.y };
  let current: PathCandidate | undefined = {
    position: startingPosition,
    facing: player.facing,
    t: now,
    length: 0,
    cost: manhattanDistance(startingPosition, destination),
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
  const densePath = [];
  let facing = current.facing!;
  while (current) {
    densePath.push({ position: current.position, t: current.t, facing });
    facing = current.facing!;
    current = current.prev;
  }
  densePath.reverse();

  return { path: compressPath(densePath), newDestination };
}

export function blocked(game: Game, now: number, pos: Point, playerId?: GameId<'players'>) {
  const otherPositions = [...game.world.players.values()]
    .filter((p) => p.id !== playerId)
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
