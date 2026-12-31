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

import { outCold } from './rest';
import { TILE_CLASS_TREE } from '../../data/tileClasses';
import { COLLISION_THRESHOLD, VISION } from '../constants';
import { distance } from '../util/geometry';
import { Point } from '../util/types';
import type { Place } from './worldMap';
import { isRoad, placesOnRoutes, Route, routeOf } from './routes';
import {
  ConversationLike,
  ConversationRole,
  ConversationState,
  deriveConversationState,
  sortConversations,
  viewerSide,
} from './conversationState';
import { playerName, SOMEONE } from './names';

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
export function nearestCell(place: Pick<Place, 'cells'>, from: Point): { cell: Point; distance: number } {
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
export function pointAhead(path: number[][], position: Point, ahead: number): Point {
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

type PlayerLike = {
  id: string;
  position: Point;
  pathfinding?: PathfindingLike;
  hunger?: { faintedFor?: number };
  sleep?: unknown;
  collapsed?: unknown;
  liftedBy?: string;
  seat?: unknown;
  // The room they are in (areas.ts); absent: out in the town.
  inside?: string;
};

/**
 * In the same area (town-4rn.4): both out in the town, or both in the same room. Nothing is seen
 * or heard between areas. (The map also keeps rooms out of range of everything else.)
 */
export const sameArea = (a: { inside?: string }, b: { inside?: string }) => a.inside === b.inside;

/** Whether `me` sees this player with their own eyes: a talk or a pending invite doesn't count. */
export const inSight = (me: PlayerLike, p: PlayerLike) => sameArea(me, p) && canSeePlayer(me.position, p.position);

/** Ids of the players `me` can see: those in range, plus their conversation partner. */
export function visiblePlayerIds(
  me: PlayerLike,
  players: PlayerLike[],
  conversations: ConversationLike[],
): Set<string> {
  const visible = new Set<string>();
  for (const p of players) {
    if (p.id !== me.id && inSight(me, p)) {
      visible.add(p.id);
    }
  }
  // Everyone I have a conversation or a pending invite with (town-vfd: there can be several).
  for (const mine of conversations.filter((c) => c.participants.some((m) => m.playerId === me.id))) {
    for (const m of mine.participants) {
      if (m.playerId !== me.id) {
        visible.add(m.playerId);
      }
    }
    // After the partner left, they are still the one being answered.
    if (mine.leaving && players.some((p) => p.id === mine.leaving!.leaver)) {
      visible.add(mine.leaving.leaver);
    }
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
  // Fainted from hunger (town-3xm.1): seen from outside, so shown; nobody's hunger itself is.
  fainted?: boolean;
  // Asleep (town-4rn.3): seen from outside too.
  asleep?: boolean;
  // Too weak to stand (body.ts); and the name of who carries them, or "you".
  collapsed?: boolean;
  carriedBy?: string;
  // On a chair (town-7lw.1).
  seated?: boolean;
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
  // A road: where it leads each way from the point on it nearest the viewer (town-db9).
  route?: Route;
};

/** What `me` can see: players nearest first, then places nearest first. */
export function viewFrom(opts: {
  me: PlayerLike;
  players: PlayerLike[];
  conversations: ConversationLike[];
  places: Place[];
  info: (playerId: string) => { name: string; description: string } | undefined;
  agentPlayerIds: Set<string>;
  // The map's size, for roads that run off its edge; without it roads get no route.
  map?: { width: number; height: number };
}): { players: PlayerInView[]; places: PlaceInView[] } {
  const { me } = opts;
  const visible = visiblePlayerIds(me, opts.players, opts.conversations);
  const players = opts.players
    .filter((p) => visible.has(p.id))
    .map((p): PlayerInView => {
      const { conversation, derived, side, partner } = shownDoing(
        me,
        p.id,
        opts.conversations,
        visible,
      );
      let withPart = {};
      if (side) {
        withPart =
          partner === me.id
            ? { withName: 'you', withYou: true }
            : { withName: partner ? playerName(opts.info, partner) : SOMEONE };
      }
      return {
        playerId: p.id,
        name: playerName(opts.info, p.id),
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
        ...(p.hunger?.faintedFor !== undefined ? { fainted: true } : {}),
        ...(outCold(p) === 'asleep' ? { asleep: true } : {}),
        ...(p.collapsed ? { collapsed: true } : {}),
        ...(p.liftedBy !== undefined ? { carriedBy: p.liftedBy === me.id ? 'you' : playerName(opts.info, p.liftedBy) } : {}),
        ...(p.seat && inSight(me, p) ? { seated: true } : {}),
      };
    });
  players.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));

  // Named places are out in the town: from inside a room none is seen.
  const places = (me.inside ? [] : opts.places)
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
        ...(opts.map && isRoad(place) ? { route: routeOf(place, opts.places, me.position, opts.map) } : {}),
      };
    })
    .filter((p): p is PlaceInView => p !== null);
  places.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
  return { players, places };
}

/**
 * What `me` is shown a player in view doing (town-vfd): their conversation, else an invite with
 * `me`, else their own invite, else the oldest invite to them; their side of it; and who it is
 * with: `me`, another player `me` can see (`visible`), or null for someone out of view. Ids only:
 * names are for the caller (names.ts).
 */
export function shownDoing(
  me: PlayerLike,
  playerId: string,
  conversations: ConversationLike[],
  visible: Set<string>,
) {
  const { active, outgoing, incoming } = sortConversations(conversations, playerId);
  const withMe = [outgoing, ...incoming].find(
    (c) => c && c.participants.some((m) => m.playerId === me.id),
  );
  const conversation = active ?? withMe ?? outgoing ?? incoming[0];
  const derived = conversation && deriveConversationState(conversation);
  const side = derived ? viewerSide(derived, playerId) : undefined;
  const partner = side
    ? side.partner === me.id || visible.has(side.partner)
      ? side.partner
      : null
    : undefined;
  return { conversation, derived, side, partner };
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

/** The places `me` can name: those in view, and those named on the route of a road in view (town-db9). None from a room. */
export function placesNamed(me: Pick<PlayerLike, 'position' | 'inside'>, places: Place[], map?: { width: number; height: number }): Place[] {
  const inView = me.inside ? [] : places.filter((place) => canSeePlace(me.position, place));
  const onRoutes = map ? placesOnRoutes(inView, places, me.position, map) : [];
  return [...inView, ...onRoutes.filter((p) => !inView.includes(p))];
}

/** Where a spot is from someone, as an event keeps it: which way and how far off, for an older CLI, and which cell (town-zy8). */
export const seenFrom = (from: Point, { x, y }: Point) => ({
  direction: compassDirection(from, { x, y }),
  cells: Math.round(distance(from, { x, y })),
  spot: { x: Math.round(x), y: Math.round(y) },
});

/**
 * Resolve a name typed by `me` to a player (or, unless `playersOnly`, a place) they can see, or a
 * place named on the route of a road they can see (town-db9). Anything else out of view gets the
 * same answer as a name that does not exist.
 */
export function findTarget(opts: {
  me: PlayerLike;
  players: PlayerLike[];
  conversations: ConversationLike[];
  places: Place[];
  info: (playerId: string) => { name: string } | undefined;
  query: string;
  playersOnly?: boolean;
  // The map's size, for roads' routes (see viewFrom).
  map?: { width: number; height: number };
}): Target | { error: string; several?: true } {
  const visible = visiblePlayerIds(opts.me, opts.players, opts.conversations);
  const candidates: Target[] = opts.players
    .filter((p) => visible.has(p.id))
    .map((p) => ({ kind: 'player', id: p.id, name: playerName(opts.info, p.id), position: p.position }));
  if (!opts.playersOnly) {
    for (const place of placesNamed(opts.me, opts.places, opts.map)) candidates.push({ kind: 'place', id: place.id, name: place.name, place });
  }
  // A refusal lists only what is in view, not the places that are nameable through a road's route.
  const seen = candidates.filter((t) => t.kind === 'player' || canSeePlace(opts.me.position, t.place));
  const query = opts.query.trim();
  if (!query) {
    return { error: opts.playersOnly ? 'Give a player name.' : 'Give the name of a player or place.' };
  }
  const found = matchName(candidates, query);
  if (found.length === 1) {
    return found[0];
  }
  if (found.length > 1) {
    return { error: `"${query}" could be ${found.map((t) => t.name).join(', ')}.`, several: true };
  }
  return { error: `You can't see ${query} from here. ${inViewList(opts.me.position, seen, opts.playersOnly)}` };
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

// How far from a target (in cells, counting diagonals) `move to` may stop when no spot at it can
// be reached, e.g. a waterfall surrounded by water and rock.
const MAX_APPROACH_GAP = 3;
// A spot 2 cells out counts as at the target only when it saves more than this many steps over
// the nearest spot on or right next to it (town-03d).
const FAR_SPOT_MIN_SAVING = 3;

export type Approach = {
  // Where to walk to (the start cell when already there).
  x: number;
  y: number;
  // Cells (counting diagonals) from the spot to the target: 0 on it, 1 right next to it.
  gap: number;
  // Walking distance in the engine's steps (one cell east, west, north or south).
  steps: number;
  // Already at the target: standing on it or right next to it, so no need to move.
  already: boolean;
  // No spot on or right next to the target can be reached: the spot is the reachable one
  // nearest to it within MAX_APPROACH_GAP cells.
  stranded: boolean;
};

/**
 * Where to walk to reach a target covering `cells` (town-03d). Being at a target means standing
 * on it or right next to it (8 neighbours). Walking distance is measured in steps as the engine
 * takes them (one cell east, west, north or south over walkable cells), roads or not,
 * and only open cells (walkable, nobody standing there) are chosen. Already there: stay put.
 * Otherwise the spot on or right next to the target that is shortest to walk to, unless a spot 2
 * cells out saves more than FAR_SPOT_MIN_SAVING steps. If no spot on or next to it can be reached,
 * the reachable spot nearest to it within MAX_APPROACH_GAP cells (`stranded`). Null if none.
 * `front`: the target is used only from in front, the row south of it (reach.ts). Only cells south of it
 * count then, and a spot 2 cells out only as `stranded`, since nothing can be done there.
 * `on`: the target is used only by standing on it. Only its own cells count then; one beside it only as `stranded`.
 */
export function approachCell(
  map: GridMap,
  from: Point,
  cells: Point[],
  occupied: Point[] = [],
  front = false,
  on = false,
): Approach | null {
  const index = (x: number, y: number) => x * map.height + y;
  const start = {
    x: Math.min(Math.max(Math.round(from.x), 0), map.width - 1),
    y: Math.min(Math.max(Math.round(from.y), 0), map.height - 1),
  };
  // gap[i]: distance (Chebyshev) from the cell to the target, for cells near it.
  const gap = new Map<number, number>();
  for (const c of cells) {
    for (let dx = -MAX_APPROACH_GAP; dx <= MAX_APPROACH_GAP; dx++) {
      for (let dy = front ? 1 : -MAX_APPROACH_GAP; dy <= MAX_APPROACH_GAP; dy++) {
        const x = c.x + dx;
        const y = c.y + dy;
        const g = Math.max(Math.abs(dx), Math.abs(dy));
        const i = index(x, y);
        if (x >= 0 && y >= 0 && x < map.width && y < map.height && (gap.get(i) ?? Infinity) > g) {
          gap.set(i, g);
        }
      }
    }
  }
  const startGap = gap.get(index(start.x, start.y));
  if (startGap !== undefined && startGap <= (on ? 0 : 1)) {
    return { ...start, gap: startGap, steps: 0, already: true, stranded: false };
  }
  const open = (x: number, y: number) =>
    (x === start.x && y === start.y) ||
    !occupied.some((o) => distance(o, { x, y }) < COLLISION_THRESHOLD);
  // Breadth-first from the start, so the first open cell found at each gap is the shortest walk.
  type Spot = { x: number; y: number; steps: number };
  const best: Array<Spot | undefined> = [];
  // The nearest walk among the spots on (gap 0) or right next to (gap 1) the target.
  const nearest = () =>
    on ? best[0] : best[0] && best[1] ? (best[0].steps <= best[1].steps ? best[0] : best[1]) : best[0] ?? best[1];
  const steps = new Int32Array(map.width * map.height).fill(-1);
  steps[index(start.x, start.y)] = 0;
  const queue: Point[] = [start];
  for (let head = 0; head < queue.length; head++) {
    const { x, y } = queue[head];
    const s = steps[index(x, y)];
    const g = gap.get(index(x, y));
    if (g !== undefined && walkableCell(map, x, y) && open(x, y)) {
      best[g] ??= { x, y, steps: s };
    }
    // Nothing found from here on can be shorter than a spot on or next to the target.
    const near = nearest();
    if (near && s > near.steps) {
      break;
    }
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      if (walkableCell(map, nx, ny) && steps[index(nx, ny)] === -1) {
        steps[index(nx, ny)] = s + 1;
        queue.push({ x: nx, y: ny });
      }
    }
  }
  const near = nearest();
  const far = best[2];
  const pick = (b: Spot, g: number, stranded: boolean): Approach => ({
    x: b.x,
    y: b.y,
    gap: g,
    steps: b.steps,
    already: b.steps === 0,
    stranded,
  });
  if (near) {
    return far && !front && !on && far.steps + FAR_SPOT_MIN_SAVING < near.steps
      ? pick(far, 2, false)
      : pick(near, near === best[0] ? 0 : 1, false);
  }
  // Nothing on or right next to it can be reached: the reachable spot nearest to it.
  for (let g = on ? 1 : 2; g <= MAX_APPROACH_GAP; g++) {
    const spot = best[g];
    if (spot) {
      return pick(spot, g, true);
    }
  }
  return null;
}

/**
 * Where `move x y` walks to (town-5gf): the cell itself if it can be reached from `from` (walking
 * as the engine does, over walkable cells, ignoring other players). Otherwise the reachable open
 * cell nearest to it (fewest east/west/north/south cells away, then shortest walk), with
 * `reachable` false. Null if nothing else can be reached at all.
 */
export function walkTarget(
  map: GridMap,
  from: Point,
  target: Point,
  occupied: Point[] = [],
): { x: number; y: number; reachable: boolean } | null {
  const index = (x: number, y: number) => x * map.height + y;
  const start = {
    x: Math.min(Math.max(Math.round(from.x), 0), map.width - 1),
    y: Math.min(Math.max(Math.round(from.y), 0), map.height - 1),
  };
  const open = (x: number, y: number) =>
    (x === start.x && y === start.y) ||
    !occupied.some((o) => distance(o, { x, y }) < COLLISION_THRESHOLD);
  const seen = new Uint8Array(map.width * map.height);
  seen[index(start.x, start.y)] = 1;
  const queue: Point[] = [start];
  let best: { x: number; y: number; gap: number } | null = null;
  // Breadth-first, so the first cell found at each distance from the target is the shortest walk.
  for (let head = 0; head < queue.length; head++) {
    const { x, y } = queue[head];
    if (x === target.x && y === target.y) {
      return { x, y, reachable: true };
    }
    const gap = Math.abs(x - target.x) + Math.abs(y - target.y);
    if (open(x, y) && (!best || gap < best.gap)) {
      best = { x, y, gap };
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
  return best && { x: best.x, y: best.y, reachable: false };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function round2Point(p: Point) {
  return { x: round2(p.x), y: round2(p.y) };
}
