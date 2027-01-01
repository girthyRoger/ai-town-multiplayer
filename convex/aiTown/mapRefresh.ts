// Pushing a changed map (e.g. a corrected collision mask in data/town-map.js)
// into a world that is already running.
//
// The engine keeps the world map in memory for the length of each runStep
// action and writes it back to the `maps` document whenever descriptions are
// modified (e.g. on every join), and it rewrites the whole `worlds` document
// every step. So neither document can be safely edited from outside the
// engine. Instead `convex/map.ts` (`map:refresh`) queues a `refreshMap` input carrying
// the new map, and the engine applies it here: it swaps the in-memory map,
// moves anyone standing on a now-blocked cell, makes anyone whose path crosses
// one re-plan, and saves the new map in the same mutation as the moved players.
//
// The planning functions are pure (plain data in, plain data out) so they can be
// unit tested without Convex.

import { bedOf } from './rest';
import { v } from 'convex/values';
import { Point } from '../util/types';
import { Path } from '../util/types';
import { blockedWithPositions } from './movement';
import { inputHandler } from './inputHandler';
import { SerializedWorldMap, WorldMap, serializedWorldMap } from './worldMap';
import type { Game } from './game';
import type { Moved, Pathfinding } from './player';
import { areaAt, townWidth } from './areas';
import { CONTAINERS } from './containers';
import { moveStack } from './putBy';
import { townOf } from './command';
import { footprint, isBuild } from './builds';
import { listNames } from './names';
import { canBeBuiltOn } from './gap';
import { mapNow } from './mapNow';
import { standsAt } from './merchant';
import { ownerOf } from './homes';
import { mustEmpty, nameOf, takeDown } from './takeDown';
import { chairAt } from './seating';
import { pointsEqual } from '../util/geometry';
import { groundProblem, thingsByCell } from './farming';
import { plotId } from './soil';
import { isTree } from './trees';

type MapShape = Pick<WorldMap, 'width' | 'height' | 'objectTiles'> & { townWidth?: number };

// Deep equality of two serialized maps (plain JSON-like values).
// Maps saved before places (or things) existed have no such field; treat that as none.
export function worldMapsEqual(a: SerializedWorldMap, b: SerializedWorldMap): boolean {
  return valuesEqual(
    { ...a, places: a.places ?? [], things: a.things ?? [], areas: a.areas ?? [], townWidth: townWidth(a) },
    { ...b, places: b.places ?? [], things: b.things ?? [], areas: b.areas ?? [], townWidth: townWidth(b) },
  );
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (!valuesEqual(a[i], b[i])) {
        return false;
      }
    }
    return true;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(b)) {
    const aKeys = Object.keys(a).filter((k) => (a as any)[k] !== undefined);
    const bKeys = Object.keys(b).filter((k) => (b as any)[k] !== undefined);
    if (aKeys.length !== bKeys.length) {
      return false;
    }
    return aKeys.every((k) => valuesEqual((a as any)[k], (b as any)[k]));
  }
  return false;
}

// A malformed object layer would make `blockedWithPositions` throw on every
// tick and wedge the engine, so check the shape before anything is applied.
// Layers are indexed `layer[x][y]`.
export function validateWorldMap(map: SerializedWorldMap) {
  const { width, height } = map;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid map size ${width}x${height}`);
  }
  const checkLayers = (name: string, layers: number[][][]) => {
    layers.forEach((layer, i) => {
      if (layer.length !== width) {
        throw new Error(`${name}[${i}] has ${layer.length} columns, expected ${width}`);
      }
      layer.forEach((column, x) => {
        if (column.length !== height) {
          throw new Error(`${name}[${i}][${x}] has ${column.length} rows, expected ${height}`);
        }
      });
    });
  };
  checkLayers('objectTiles', map.objectTiles);
  checkLayers('bgTiles', map.bgTiles);
}

// Walkable for the engine: in bounds and no object-layer tile. Same rule the
// engine uses for collisions (`blockedWithPositions`), minus other players.
export function isWalkable(map: MapShape, position: Point): boolean {
  return blockedWithPositions(position, [], map as WorldMap) === null;
}

/** Where a stack can lie in an area (town-ryd.1): on any walkable cell of it; players don't block one. */
export function groundOf(map: MapShape & Pick<SerializedWorldMap, 'areas'>, area: string | undefined) {
  return (x: number, y: number) => isWalkable(map, { x, y }) && areaAt(map.areas, { x, y })?.id === area;
}

/** Where goods can lie that nobody has put there themselves: ground of the area that players can get to, to fetch them. */
export function openGround(map: MapShape & Pick<SerializedWorldMap, 'areas'>, area: string | undefined) {
  const ground = groundOf(map, area);
  return (x: number, y: number) => ground(x, y) && (area !== undefined || inMainArea(map, { x, y }));
}

// The town's main walkable area (town-mim): the largest set of walkable cells connected by the
// engine's steps (one cell east, west, north or south; see findRoute in movement.ts). A cell
// outside it, such as a bare forest cell walled in by trees, can't be walked out of, so
// players are never placed there (joining, map refresh). Cached per object layer set.
const mainAreas = new WeakMap<number[][][], Uint8Array>();
export function inMainArea(map: MapShape, cell: Point): boolean {
  const { width, height } = map;
  const x = Math.floor(cell.x);
  const y = Math.floor(cell.y);
  if (x < 0 || y < 0 || x >= width || y >= height) {
    return false;
  }
  let area = mainAreas.get(map.objectTiles);
  if (!area) {
    area = mainWalkableArea(map);
    mainAreas.set(map.objectTiles, area);
  }
  // Past the town's own columns, undefined.
  return area[x * height + y] === 1;
}

function mainWalkableArea(map: MapShape): Uint8Array {
  const { height } = map;
  // A room is no part of it, and there is a room for every building that players put up.
  const width = townWidth(map);
  const component = new Int32Array(width * height).fill(-1);
  const sizes: number[] = [];
  for (let sx = 0; sx < width; sx++) {
    for (let sy = 0; sy < height; sy++) {
      if (component[sx * height + sy] !== -1 || !isWalkable(map, { x: sx, y: sy })) {
        continue;
      }
      const id = sizes.length;
      component[sx * height + sy] = id;
      const queue = [[sx, sy]];
      for (let head = 0; head < queue.length; head++) {
        const [x, y] = queue[head];
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = x + dx;
          const ny = y + dy;
          if (
            nx >= 0 &&
            ny >= 0 &&
            nx < width &&
            ny < height &&
            component[nx * height + ny] === -1 &&
            isWalkable(map, { x: nx, y: ny })
          ) {
            component[nx * height + ny] = id;
            queue.push([nx, ny]);
          }
        }
      }
      sizes.push(queue.length);
    }
  }
  const main = sizes.indexOf(Math.max(...sizes));
  return Uint8Array.from(component, (c) => (c === main ? 1 : 0));
}

// Nearest walkable grid cell to `position` in the main area, or, for someone in a room (`inside`,
// areas.ts), on that room's floor: outside it they could use no door. Searches breadth-first outwards
// from the cell the player is on. Prefers cells not occupied by another player
// (`otherPositions`); only if there is none anywhere does it fall back to a
// walkable cell that is occupied. Among cells at the same search distance, the
// one closest (Euclidean) to `position` wins. Returns null if nothing on the
// map is walkable.
export function nearestWalkable(
  map: MapShape,
  position: Point,
  otherPositions: Point[] = [],
  inside?: string,
): Point | null {
  const { width, height } = map;
  const ground = openGround(map, inside);
  const allowed = ({ x, y }: Point) => ground(x, y);
  const start = {
    x: Math.min(Math.max(Math.floor(position.x), 0), width - 1),
    y: Math.min(Math.max(Math.floor(position.y), 0), height - 1),
  };
  const seen = new Uint8Array(width * height);
  seen[start.x * height + start.y] = 1;
  let frontier: Point[] = [start];
  let fallback: Point | null = null;
  const closest = (cells: Point[]) => {
    let best: Point | null = null;
    let bestDistance = Infinity;
    for (const cell of cells) {
      const d = (cell.x - position.x) ** 2 + (cell.y - position.y) ** 2;
      if (d < bestDistance) {
        best = cell;
        bestDistance = d;
      }
    }
    return best;
  };
  while (frontier.length > 0) {
    const walkable = frontier.filter(allowed);
    const free = walkable.filter(
      (cell) => blockedWithPositions(cell, otherPositions, map as WorldMap) === null,
    );
    if (free.length > 0) {
      return closest(free);
    }
    if (!fallback && walkable.length > 0) {
      fallback = closest(walkable);
    }
    const next: Point[] = [];
    for (const { x, y } of frontier) {
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[nx * height + ny]) {
          continue;
        }
        seen[nx * height + ny] = 1;
        next.push({ x: nx, y: ny });
      }
    }
    frontier = next;
  }
  return fallback;
}

// Does the part of `path` still ahead of the player at time `now` pass through
// a cell that isn't walkable on `map`? Paths are [x, y, dx, dy, t] tuples joined
// by straight segments.
export function pathCrossesBlocked(map: MapShape, path: Path, now: number): boolean {
  const step = 0.25;
  for (let i = 0; i < path.length - 1; i++) {
    const [x1, y1, , , t1] = path[i + 1];
    if (t1 < now) {
      continue;
    }
    let [x0, y0, , , t0] = path[i];
    if (t0 < now && t1 > t0) {
      // Only check from where the player is now.
      const f = (now - t0) / (t1 - t0);
      x0 += f * (x1 - x0);
      y0 += f * (y1 - y0);
    }
    const length = Math.hypot(x1 - x0, y1 - y0);
    const samples = Math.max(1, Math.ceil(length / step));
    for (let s = 0; s <= samples; s++) {
      const point = { x: x0 + ((x1 - x0) * s) / samples, y: y0 + ((y1 - y0) * s) / samples };
      if (!isWalkable(map, point)) {
        return true;
      }
    }
  }
  return false;
}

export type PlayerSnapshot = {
  id: string;
  position: Point;
  inside?: string;
  pathfinding?: Pathfinding;
};

export type RefreshPlan = {
  // Players standing on a cell that isn't walkable, and where they go.
  relocations: Array<{ playerId: string; from: Point; to: Point }>;
  // Players (relocated or not) whose current movement must be re-planned.
  replan: string[];
};

// Decide who has to move and who has to re-plan on `map`. Players are handled
// in order and each relocated player's new cell counts as occupied for the
// ones after it.
export function planMapRefresh(map: MapShape, players: PlayerSnapshot[], now: number): RefreshPlan {
  const positions = new Map(players.map((p) => [p.id, p.position]));
  const relocations: RefreshPlan['relocations'] = [];
  const replan: string[] = [];
  for (const player of players) {
    let moved = false;
    if (!isWalkable(map, player.position)) {
      const others = [...positions.entries()]
        .filter(([id]) => id !== player.id)
        .map(([, position]) => position);
      const to = nearestWalkable(map, player.position, others, player.inside);
      if (to) {
        relocations.push({ playerId: player.id, from: player.position, to });
        positions.set(player.id, to);
        moved = true;
      }
    }
    const pathfinding = player.pathfinding;
    if (!pathfinding) {
      continue;
    }
    // A relocated player's old path starts from the wrong place; anyone else
    // re-plans only if the rest of their path runs into a blocked cell.
    // ('needsPath' and 'waiting' players will route on the new map anyway.)
    if (
      moved ||
      (pathfinding.state.kind === 'moving' &&
        pathCrossesBlocked(map, pathfinding.state.path as Path, now))
    ) {
      replan.push(player.id);
    }
  }
  return { relocations, replan };
}

/**
 * Ground has been blocked: whoever stands on it goes to the nearest free cell, with what lies on it, and whoever's path
 * crosses it plans again. It tells nobody: `makeWay` does, but for a new map.
 */
export function clearBlocked(game: Game, now: number): RefreshPlan {
  const map = game.worldMap;
  // A sleeper in a bed lies on the bed's cell, which is blocked like any furniture: they stay. So
  // does someone on a chair.
  const players = [...game.world.players.values()].filter((p) => !bedOf(p) && !p.seat);
  const plan = planMapRefresh(map, players, now);
  for (const { playerId, to } of plan.relocations) {
    const player = game.world.players.get(playerId as any)!;
    player.position = to;
    player.speed = 0;
  }
  for (const playerId of plan.replan) {
    const player = game.world.players.get(playerId as any)!;
    if (player.pathfinding) {
      // Keep the destination and route again from the current position.
      player.pathfinding.state = { kind: 'needsPath' };
    }
  }
  // A stack on a tile that is now blocked goes to the nearest ground that can take it, where
  // players can get to it (town-ryd.1).
  for (const stack of [...game.world.stacks.values()]) {
    if (!groundOf(map, stack.area)(stack.x, stack.y)) moveStack(game.world, stack, stack, stack.area, openGround(map, stack.area));
  }
  return plan;
}

/** The map as it is now has blocked some ground: `clearBlocked`, and whoever is moved is told so, and is not at what they were any more. */
export function makeWay(game: Game, now: number, why: Moved) {
  for (const { playerId } of clearBlocked(game, now).relocations) game.world.players.get(playerId as any)!.movedAside(game, now, why);
}

export type RefreshResult = {
  changed: boolean;
  relocated: Array<{ playerId: string; from: Point; to: Point }>;
  replanned: string[];
  // What players had put up on ground that is no longer plain grass on the new map: gone, as when it is taken down.
  takenDown: string[];
};

/**
 * The ids of what players put up that a new map has no ground for, which is taken down as it comes. It throws, with whose it is, if
 * anything of someone's is still in one: it is not for the new map to lose that, so the town keeps the map it has until they have
 * emptied it, or left it for so long that it is nobody's. `map:refresh` waits for that answer, so that whoever deploys it is told.
 */
export function groundLost(game: Game, now: number, serialized: SerializedWorldMap): string[] {
  const { placed, things } = game.world;
  // What players put up fits among itself, so each is held against the map alone, and only by the ground that it stands on: it is not
  // for a new barrel beside it to take a house from someone. A tree that is felled is not in its way either.
  const bare = mapNow(serialized, new Map(), things);
  const thingAt = thingsByCell(bare);
  const lost = [...placed.values()].filter((p) => isBuild(p.kind) && p.area === undefined && footprint(p).some(([x, y]) => !canBeBuiltOn(bare, x, y, thingAt.get(plotId(x, y))))).map((p) => p.id);
  const before = townOf(game, now);
  // Furniture is given back whole.
  const full = lost.filter((id) => mustEmpty(before, id).some((left) => !('furniture' in left)));
  const called = (id: string) => `${nameOf(before, placed.get(id)!)} (${id}, owner: ${ownerOf(placed, { id })!.name})`;
  if (full.length) throw new Error(`The map stays as it is: the new one has no ground for ${listNames(full.map(called))}, and there is something in it. Once its owner has emptied it, or it is abandoned, run map:refresh again.`);
  return lost;
}

/** A table or a chair that is gone or has moved: whoever sits there gets up, back to the floor (town-7lw.1). */
export function leaveLostSeats(game: Game, map: Pick<WorldMap, 'things'> = game.worldMap) {
  for (const p of game.world.players.values()) {
    const table = p.seat && map.things.find((t) => t.id === p.seat!.thingId);
    const chair = table?.kind === p.seat?.kind && table && chairAt(table, p.seat!.chair);
    if (p.seat && !(chair && pointsEqual(chair.position, p.position))) p.standUp(game, 'moved');
  }
}

// Apply a new map to the running game. A no-op if the map is unchanged.
// Players who are moved are not told so: no message, no wait state. Of what is taken down for it, those are who were in it, and its owner.
export function applyMapRefresh(game: Game, now: number, serialized: SerializedWorldMap): RefreshResult {
  if (worldMapsEqual(game.worldMap.serialize(), serialized)) {
    return { changed: false, relocated: [], replanned: [], takenDown: [] };
  }
  validateWorldMap(serialized);
  const takenDown = groundLost(game, now, serialized);
  const map = new WorldMap(serialized);
  // A tree felled stays so where the new map has it too; of one that is gone, or stands somewhere else now, nothing
  // is kept (town-8lk.2). An id is its tree's place.
  const { things, placed, soil } = game.world;
  const trees = new Set(map.things.filter(isTree).map((t) => t.id));
  for (const { id, felledFor } of [...things.values()]) if (felledFor !== undefined && !trees.has(id)) things.delete(id);
  map.rejoin(placed, things, standsAt(game.world));
  leaveLostSeats(game, map);

  game.worldMap = map;
  // Makes `takeDiff` write the new map to the `maps` document in the same
  // mutation that saves the moved players.
  game.descriptionsModified = true;
  const plan = clearBlocked(game, now);
  for (const id of takenDown) game.happened(takeDown(townOf(game, now), id, true));
  if (takenDown.length) console.log(`Taken down, as their ground is gone on the new map: ${takenDown.join(', ')}`);
  // Soil on a tile that is no longer plain grass is gone, with what grew in it (town-ryd.2).
  for (const { id, x, y } of [...soil.values()]) {
    if (groundProblem(map, x, y)) soil.delete(id);
  }
  // A barrel, an oven or a fire keeps what is in it by its id, wherever it stands now; one that is no
  // longer on the map is gone, with what was in it (town-ryd.4, town-ryd.6).
  const kinds = new Map(map.things.map((t) => [t.id, t.kind]));
  for (const { id, water, flour, holds, burnsFor } of [...things.values()]) {
    if ((water || flour || holds || burnsFor) && !((kinds.get(id) ?? '') in CONTAINERS)) things.delete(id);
  }
  return { changed: true, relocated: plan.relocations, replanned: plan.replan, takenDown };
}

export const mapInputs = {
  refreshMap: inputHandler({
    args: { map: v.object(serializedWorldMap) },
    handler: (game, now, args) => applyMapRefresh(game, now, args.map),
  }),
};
