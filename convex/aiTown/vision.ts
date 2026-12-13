// Vision (town-lx6.2): what a player can see, and which players and places they can name.
//
// Every place has a sight range set by its height and its size (see VISION in constants.ts). A
// player sees a place when they are within its range of the place's nearest footprint cell, and
// another player when within the player range (VISION.playerRange). Their
// own conversation partner is always visible. Nothing out of view is reported, not even as a
// count. Occlusion (town-5vj) is not modelled yet.
//
// Plain functions over serialized world data, so the player API (convex/town.ts), the built-in
// agents (agent.ts) and tests share one implementation.

import { TILE_CLASS_TREE } from '../../data/tileClasses';
import { COLLISION_THRESHOLD, VISION } from '../constants';
import { distance } from '../util/geometry';
import { Point } from '../util/types';
import type { Place } from './worldMap';
import {
  ConversationLike,
  ConversationRole,
  ConversationState,
  deriveConversationState,
  viewerSide,
} from './conversationState';

export const DIRECTIONS = [
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
  'north',
  'north-east',
] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** Sight range, in cells, of a place `height` tall covering `cells` cells. */
export function sightRange(height: number, cells: number): number {
  return (
    VISION.baseRange + VISION.rangePerHeight * height + VISION.rangePerWidth * Math.sqrt(cells)
  );
}

/** Players have a range of their own rather than the place formula's (see VISION). */
export const PLAYER_SIGHT_RANGE = VISION.playerRange;

/** The vision constants as reported to players (`look --json`). */
export function visionRules() {
  return { ...VISION };
}

export function placeRange(place: Place): number {
  return sightRange(place.height, place.cells.length);
}

/** 8-way compass direction from `from` to `to` (x grows east, y grows south); null if there. */
export function compassDirection(from: Point, to: Point): Direction | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.hypot(dx, dy) < 0.5) {
    return null;
  }
  const octant = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  return DIRECTIONS[((octant % 8) + 8) % 8];
}

/** The footprint cell of `place` nearest to `from`, and the distance to it. */
export function nearestCell(place: Place, from: Point): { cell: Point; distance: number } {
  let best = { cell: { x: NaN, y: NaN }, distance: Infinity };
  for (const [x, y] of place.cells) {
    const d = distance(from, { x, y });
    if (d < best.distance) {
      best = { cell: { x, y }, distance: d };
    }
  }
  return best;
}

export function canSeePlayer(from: Point, to: Point): boolean {
  return distance(from, to) <= PLAYER_SIGHT_RANGE;
}

export function canSeePlace(from: Point, place: Place): boolean {
  return nearestCell(place, from).distance <= placeRange(place);
}

// ---------------------------------------------------------------------------
// Movement of a player in view
// ---------------------------------------------------------------------------

export type Movement =
  | { kind: 'standing' }
  | { kind: 'walking'; heading: Direction; relative: 'towards' | 'away' | 'past' };

type PathfindingLike = { state: { kind: string; path?: number[][] } };

/**
 * Whether a player is walking, which way (read a few cells ahead along their current path, so
 * their destination is never revealed), and whether that brings them closer to `viewer`.
 */
export function movementOf(
  position: Point,
  pathfinding: PathfindingLike | undefined,
  viewer: Point,
): Movement {
  const path = pathfinding?.state.kind === 'moving' ? pathfinding.state.path : undefined;
  const ahead = path && path.length >= 2 ? pointAhead(path, position, VISION.headingLookahead) : null;
  const heading = ahead && compassDirection(position, ahead);
  if (!ahead || !heading) {
    return { kind: 'standing' };
  }
  const change = distance(ahead, viewer) - distance(position, viewer);
  const relative =
    change <= -VISION.headingMinChange ? 'towards' : change >= VISION.headingMinChange ? 'away' : 'past';
  return { kind: 'walking', heading, relative };
}

// The point `ahead` cells further along `path` (a polyline of [x, y, ...] entries) from the
// point on it nearest to `position`; the path's end if it is closer than that.
function pointAhead(path: number[][], position: Point, ahead: number): Point {
  let segment = 0;
  let start = { x: path[0][0], y: path[0][1] };
  let bestDistance = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const a = { x: path[i][0], y: path[i][1] };
    const b = { x: path[i + 1][0], y: path[i + 1][1] };
    const length2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const u =
      length2 === 0
        ? 0
        : Math.min(
            1,
            Math.max(0, ((position.x - a.x) * (b.x - a.x) + (position.y - a.y) * (b.y - a.y)) / length2),
          );
    const p = { x: a.x + u * (b.x - a.x), y: a.y + u * (b.y - a.y) };
    const d = distance(p, position);
    if (d < bestDistance) {
      bestDistance = d;
      segment = i;
      start = p;
    }
  }
  let remaining = ahead;
  let current = start;
  for (let i = segment; i < path.length - 1; i++) {
    const end = { x: path[i + 1][0], y: path[i + 1][1] };
    const length = distance(current, end);
    if (length >= remaining) {
      const f = length === 0 ? 0 : remaining / length;
      return { x: current.x + f * (end.x - current.x), y: current.y + f * (end.y - current.y) };
    }
    remaining -= length;
    current = end;
  }
  return current;
}

// ---------------------------------------------------------------------------
// The view: who and what a player can see
// ---------------------------------------------------------------------------

type PlayerLike = { id: string; position: Point; pathfinding?: PathfindingLike };

/** Ids of the players `me` can see: those in range, plus their conversation partner. */
export function visiblePlayerIds(
  me: PlayerLike,
  players: PlayerLike[],
  conversations: ConversationLike[],
): Set<string> {
  const visible = new Set<string>();
  for (const p of players) {
    if (p.id !== me.id && canSeePlayer(me.position, p.position)) {
      visible.add(p.id);
    }
  }
  const mine = conversations.find((c) => c.participants.some((m) => m.playerId === me.id));
  for (const m of mine?.participants ?? []) {
    if (m.playerId !== me.id) {
      visible.add(m.playerId);
    }
  }
  // After the partner left, they are still the one being answered.
  if (mine?.leaving && players.some((p) => p.id === mine.leaving!.leaver)) {
    visible.add(mine.leaving.leaver);
  }
  return visible;
}

export type PlayerInView = {
  playerId: string;
  name: string;
  kind: 'player';
  controlledBy: 'agent' | 'player';
  description: string;
  position: Point;
  distance: number;
  direction: Direction | null;
  // Their conversation state (see conversationState.ts); 'unknown' for an invalid one (logged).
  // 'leaving': their partner has left and they can still reply for a few seconds (they are free
  // to be invited); the one who left is 'free'.
  status: 'free' | ConversationState | 'leaving' | 'unknown';
  // In a conversation: whether they invited or were invited.
  role?: ConversationRole;
  // Who they are inviting / invited by / walking over to / talking with: a name, "you", or
  // "someone" if that person is out of the viewer's view.
  withName?: string;
  withYou?: boolean;
  movement: Movement;
};

export type PlaceInView = {
  id: string;
  name: string;
  kind: string;
  classId: string;
  description: string;
  distance: number;
  direction: Direction | null;
  nearest: Point;
  height: number;
  cells: number;
  range: number;
};

/** What `me` can see: players nearest first, then places nearest first. */
export function viewFrom(opts: {
  me: PlayerLike;
  players: PlayerLike[];
  conversations: ConversationLike[];
  places: Place[];
  info: (playerId: string) => { name: string; description: string } | undefined;
  agentPlayerIds: Set<string>;
}): { players: PlayerInView[]; places: PlaceInView[] } {
  const { me } = opts;
  const visible = visiblePlayerIds(me, opts.players, opts.conversations);
  const conversationOf = new Map<string, ConversationLike>();
  for (const c of opts.conversations) {
    for (const m of c.participants) {
      conversationOf.set(m.playerId, c);
    }
  }
  const players = opts.players
    .filter((p) => visible.has(p.id))
    .map((p): PlayerInView => {
      const conversation = conversationOf.get(p.id);
      const derived = conversation && deriveConversationState(conversation);
      const side = derived && viewerSide(derived, p.id);
      let withPart = {};
      if (side) {
        withPart =
          side.partner === me.id
            ? { withName: 'you', withYou: true }
            : { withName: visible.has(side.partner) ? nameOf(opts.info, side.partner) : 'someone' };
      }
      return {
        playerId: p.id,
        name: nameOf(opts.info, p.id),
        kind: 'player',
        controlledBy: opts.agentPlayerIds.has(p.id) ? 'agent' : 'player',
        description: opts.info(p.id)?.description ?? '',
        position: round2Point(p.position),
        distance: round2(distance(me.position, p.position)),
        direction: compassDirection(me.position, p.position),
        status: !conversation ? 'free' : derived?.leaving ? 'leaving' : derived?.state ?? 'unknown',
        ...(side ? { role: side.role } : {}),
        ...withPart,
        movement: movementOf(p.position, p.pathfinding, me.position),
      };
    });
  players.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));

  const places = opts.places
    .map((place): PlaceInView | null => {
      const { cell, distance: d } = nearestCell(place, me.position);
      const range = placeRange(place);
      if (!(d <= range)) {
        return null;
      }
      return {
        id: place.id,
        name: place.name,
        kind: className(place.classId),
        classId: place.classId,
        description: place.description,
        distance: round2(d),
        direction: compassDirection(me.position, cell),
        nearest: cell,
        height: place.height,
        cells: place.cells.length,
        range: round2(range),
      };
    })
    .filter((p): p is PlaceInView => p !== null);
  places.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
  return { players, places };
}

function nameOf(info: (id: string) => { name: string } | undefined, playerId: string) {
  return info(playerId)?.name ?? playerId;
}

const classNames = new Map(TILE_CLASS_TREE.map((n) => [n.id, n.name.toLowerCase()]));
/** Plain name of a tile class ("open water"), for saying what a place is. */
export function className(classId: string): string {
  return classNames.get(classId) ?? classId.split('.').pop() ?? classId;
}

// ---------------------------------------------------------------------------
// Naming targets and walking to them
// ---------------------------------------------------------------------------

/**
 * Find the one item whose name matches `query`: exactly, else by prefix, else by substring
 * (case-insensitive). Returns several items if the match is ambiguous, none if nothing matches.
 */
export function matchName<T extends { name: string }>(items: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [];
  }
  for (const test of [
    (n: string) => n === q,
    (n: string) => n.startsWith(q),
    (n: string) => n.includes(q),
  ]) {
    const found = items.filter((i) => test(i.name.toLowerCase()));
    if (found.length > 0) {
      return found;
    }
  }
  return [];
}

export type Target =
  | { kind: 'player'; id: string; name: string; position: Point }
  | { kind: 'place'; id: string; name: string; place: Place };

/**
 * Resolve a name typed by `me` to a player (or, unless `playersOnly`, a place) they can see.
 * Anything out of view gets the same answer as a name that does not exist.
 */
export function findTarget(opts: {
  me: PlayerLike;
  players: PlayerLike[];
  conversations: ConversationLike[];
  places: Place[];
  info: (playerId: string) => { name: string } | undefined;
  query: string;
  playersOnly?: boolean;
}): Target | { error: string } {
  const visible = visiblePlayerIds(opts.me, opts.players, opts.conversations);
  const candidates: Target[] = opts.players
    .filter((p) => visible.has(p.id))
    .map((p) => ({ kind: 'player', id: p.id, name: nameOf(opts.info, p.id), position: p.position }));
  if (!opts.playersOnly) {
    for (const place of opts.places) {
      if (canSeePlace(opts.me.position, place)) {
        candidates.push({ kind: 'place', id: place.id, name: place.name, place });
      }
    }
  }
  const query = opts.query.trim();
  if (!query) {
    return { error: opts.playersOnly ? 'Give a player name.' : 'Give the name of a player or place.' };
  }
  const found = matchName(candidates, query);
  if (found.length === 1) {
    return found[0];
  }
  if (found.length > 1) {
    return { error: `"${query}" could be ${found.map((t) => t.name).join(', ')}.` };
  }
  return { error: `You can't see ${query} from here. ${inViewList(opts.me.position, candidates, opts.playersOnly)}` };
}

// "In view: <places, nearest first>, <players, nearest first>." for a refused name, so the
// caller learns what it can name instead.
function inViewList(from: Point, candidates: Target[], playersOnly?: boolean): string {
  const distanceTo = (t: Target) =>
    t.kind === 'player' ? distance(from, t.position) : nearestCell(t.place, from).distance;
  const byDistance = (kind: Target['kind']) =>
    candidates
      .filter((t) => t.kind === kind)
      .map((t) => ({ name: t.name, d: distanceTo(t) }))
      .sort((a, b) => a.d - b.d || a.name.localeCompare(b.name))
      .map((t) => t.name);
  const names = [...byDistance('place'), ...byDistance('player')];
  if (names.length === 0) {
    return playersOnly ? 'Nobody is in view.' : 'Nothing is in view.';
  }
  return `In view: ${names.join(', ')}.`;
}

type GridMap = { width: number; height: number; objectTiles: number[][][] };

function walkableCell(map: GridMap, x: number, y: number) {
  return (
    x >= 0 &&
    y >= 0 &&
    x < map.width &&
    y < map.height &&
    map.objectTiles.every((layer) => layer[x][y] === -1)
  );
}

// How far from a target (in cells, counting diagonals) `move to` may stop when no cell right
// next to it can be reached, e.g. a waterfall surrounded by water and rock.
const MAX_APPROACH_GAP = 3;

/**
 * Where to walk to reach a target covering `cells`: an open cell (walkable, nobody standing on it)
 * on the target, else right next to it (8 neighbours), else up to MAX_APPROACH_GAP cells away;
 * the nearest by walking distance from `from` among the closest of those. Null if none can be
 * reached.
 */
export function approachCell(
  map: GridMap,
  from: Point,
  cells: Point[],
  occupied: Point[] = [],
): Point | null {
  const index = (x: number, y: number) => x * map.height + y;
  // gap[i]: distance (Chebyshev) from the cell to the target, for open cells near it.
  const gap = new Map<number, number>();
  for (const c of cells) {
    for (let dx = -MAX_APPROACH_GAP; dx <= MAX_APPROACH_GAP; dx++) {
      for (let dy = -MAX_APPROACH_GAP; dy <= MAX_APPROACH_GAP; dy++) {
        const x = c.x + dx;
        const y = c.y + dy;
        const g = Math.max(Math.abs(dx), Math.abs(dy));
        const i = index(x, y);
        if (
          (gap.get(i) ?? Infinity) > g &&
          walkableCell(map, x, y) &&
          !occupied.some((o) => distance(o, { x, y }) < COLLISION_THRESHOLD)
        ) {
          gap.set(i, g);
        }
      }
    }
  }
  const start = {
    x: Math.min(Math.max(Math.round(from.x), 0), map.width - 1),
    y: Math.min(Math.max(Math.round(from.y), 0), map.height - 1),
  };
  // Breadth-first from the start, so the first cell found at each gap is the nearest walk.
  const best: Array<Point | undefined> = [];
  const seen = new Uint8Array(map.width * map.height);
  seen[index(start.x, start.y)] = 1;
  const queue: Point[] = [start];
  for (let head = 0; head < queue.length; head++) {
    const { x, y } = queue[head];
    const g = gap.get(index(x, y));
    if (g !== undefined) {
      best[g] ??= { x, y };
      if (g === 0) {
        break;
      }
    }
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      if (walkableCell(map, nx, ny) && !seen[index(nx, ny)]) {
        seen[index(nx, ny)] = 1;
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return best.find((p) => p !== undefined) ?? null;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function round2Point(p: Point) {
  return { x: round2(p.x), y: round2(p.y) };
}
