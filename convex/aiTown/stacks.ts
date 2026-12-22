// Carrying (town-ryd.1): a player carries one stack of one kind of thing in their arms, seen by
// others; there is no unseen inventory. A stack is a number of one kind, and it is either in one
// player's arms (`player.carrying`) or on one tile (`world.stacks`). A tile holds one stack. A
// stack on a tile blocks nobody, belongs to nobody, and is a smart object like a berry bush
// (town-a4x.3): known by its kind, showing how many there are, offering `grab`. Unlike a bush it
// is made and unmade while the town runs.
//
// `grab` takes from the stack within reach into the arms; `drop` puts what is carried on the tile
// the player stands on. Both take no time. A player who faints, falls asleep or leaves the town
// drops their stack where they are (`settle`).
//
// The rules here work on plain data, so the engine (the inputs `grab` and `drop`) and the player
// API (which answers before the engine has applied the command) decide in the same way.

import { Infer, v } from 'convex/values';
import { Point } from '../util/types';

// Every kind of stack: how many fit in the arms or on a tile, and the names players may call it
// by. A new kind is a row here and its line in the player API's EFFECTS.
export const STACK_KINDS: Record<string, { limit: number; names: string[] }> = {
  wheat: { limit: 25, names: ['wheat'] },
  flour: { limit: 25, names: ['flour'] },
  bread: { limit: 5, names: ['bread', 'loaf', 'loaves'] },
};
export const isStackKind = (kind: string) => Object.prototype.hasOwnProperty.call(STACK_KINDS, kind);
export const stackLimit = (kind: string) => STACK_KINDS[kind]?.limit ?? 0;

// A stack on a tile. Its id is its tile's, since a tile holds one stack.
export const stackValidator = v.object({
  id: v.string(),
  kind: v.string(),
  count: v.number(),
  x: v.number(),
  y: v.number(),
  // The room it is in (an area's id); absent: out in the town.
  area: v.optional(v.string()),
});
export type Stack = Infer<typeof stackValidator>;

// What a player carries.
export const carryingValidator = v.object({ kind: v.string(), count: v.number() });
export type Carrying = Infer<typeof carryingValidator>;

export const stackId = (x: number, y: number) => `stack:${x},${y}`;

/** "12 wheat", "1 bread" */
export const told = (c: { kind: string; count: number }) => `${c.count} ${c.kind}`;

type Carrier = { position: Point; inside?: string; carrying?: Carrying };
const cellOf = (p: Point) => ({ x: Math.round(p.x), y: Math.round(p.y) });

/** The stacks within a player's reach (their tile and the 8 around it, same area), nearest first, ties north first. */
export function stacksInReach(stacks: Iterable<Stack>, who: { position: Point; inside?: string }): Stack[] {
  const { x, y } = cellOf(who.position);
  const d = (s: Stack) => Math.hypot(s.x - who.position.x, s.y - who.position.y);
  return [...stacks]
    .filter((s) => s.area === who.inside && Math.abs(s.x - x) <= 1 && Math.abs(s.y - y) <= 1)
    .sort((a, b) => d(a) - d(b) || a.y - b.y || a.x - b.x);
}

export type GrabPlan =
  | { ok: true; stack: Stack; taken: number; left: number; holding: Carrying }
  // Why not: nothing (of that kind) in reach; the arms hold another kind; the arms are full; more
  // was asked for than is there.
  | { ok: false; reason: 'none'; kind?: string }
  | { ok: false; reason: 'otherKind'; holding: Carrying; kind: string }
  | { ok: false; reason: 'full'; holding: Carrying }
  | { ok: false; reason: 'tooMany'; there: number; kind: string };

/**
 * What a grab would do. With no kind named, a player who carries something takes more of that;
 * one with empty arms takes from the nearest stack.
 */
export function planGrab(stacks: Iterable<Stack>, who: Carrier, kind?: string, count?: number): GrabPlan {
  const reach = stacksInReach(stacks, who);
  const holding = who.carrying;
  const wanted = kind ?? holding?.kind;
  const stack = wanted ? reach.find((s) => s.kind === wanted) : reach[0];
  if (holding && (kind ? kind !== holding.kind : !stack && reach.length > 0)) {
    return { ok: false, reason: 'otherKind', holding, kind: kind ?? reach[0].kind };
  }
  if (!stack) return { ok: false, reason: 'none', ...(kind ? { kind } : {}) };
  const room = stackLimit(stack.kind) - (holding?.count ?? 0);
  if (holding && room <= 0) return { ok: false, reason: 'full', holding };
  if (count !== undefined && count > stack.count) return { ok: false, reason: 'tooMany', there: stack.count, kind: stack.kind };
  const taken = Math.min(count ?? stack.count, room);
  return {
    ok: true,
    stack,
    taken,
    left: stack.count - taken,
    holding: { kind: stack.kind, count: (holding?.count ?? 0) + taken },
  };
}

export type DropPlan =
  | { ok: true; id: string; x: number; y: number; put: number; onTile: Carrying; holding?: Carrying }
  // Why not: nothing carried; the tile holds another kind; the tile's stack is full; more was
  // asked for than is carried.
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'otherKind'; there: Carrying }
  | { ok: false; reason: 'tileFull'; there: Carrying }
  | { ok: false; reason: 'tooMany'; holding: Carrying };

/** What a drop would do: onto the tile the player stands on, added to a stack of the same kind there. */
export function planDrop(stacks: Map<string, Stack>, who: Carrier, count?: number): DropPlan {
  const holding = who.carrying;
  if (!holding) return { ok: false, reason: 'empty' };
  const { x, y } = cellOf(who.position);
  const id = stackId(x, y);
  const there = stacks.get(id);
  if (there && there.kind !== holding.kind) return { ok: false, reason: 'otherKind', there: { kind: there.kind, count: there.count } };
  const room = stackLimit(holding.kind) - (there?.count ?? 0);
  if (there && room <= 0) return { ok: false, reason: 'tileFull', there: { kind: there.kind, count: there.count } };
  if (count !== undefined && count > holding.count) return { ok: false, reason: 'tooMany', holding };
  const put = Math.min(count ?? holding.count, room);
  const kept = holding.count - put;
  return {
    ok: true,
    id,
    x,
    y,
    put,
    onTile: { kind: holding.kind, count: (there?.count ?? 0) + put },
    ...(kept > 0 ? { holding: { kind: holding.kind, count: kept } } : {}),
  };
}

/** Does the grab: the stack shrinks or goes, the arms fill. */
export function applyGrab(stacks: Map<string, Stack>, who: Carrier, plan: GrabPlan & { ok: true }) {
  if (plan.left > 0) stacks.set(plan.stack.id, { ...plan.stack, count: plan.left });
  else stacks.delete(plan.stack.id);
  who.carrying = plan.holding;
}

/** Does the drop: the tile's stack is made or grows, the arms empty by as much. */
export function applyDrop(stacks: Map<string, Stack>, who: Carrier, plan: DropPlan & { ok: true }) {
  stacks.set(plan.id, {
    id: plan.id,
    kind: plan.onTile.kind,
    count: plan.onTile.count,
    x: plan.x,
    y: plan.y,
    ...(who.inside ? { area: who.inside } : {}),
  });
  if (plan.holding) who.carrying = plan.holding;
  else delete who.carrying;
}

// How far `settle` looks for a tile, in tiles walked.
const SETTLE_REACH = 12;
const AROUND = [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
type Cell = { x: number; y: number };
// Nearest to `from` first, ties north first.
const nearestFirst = (from: Cell) => (a: Cell, b: Cell) =>
  Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y) || a.y - b.y || a.x - b.x;

/** The ground nearest a cell that is not ground itself (a tile a new map has blocked). */
function groundNear(from: Cell, canLie: (x: number, y: number) => boolean): Cell | undefined {
  const cells: Cell[] = [];
  for (let dx = -SETTLE_REACH; dx <= SETTLE_REACH; dx++) {
    for (let dy = -SETTLE_REACH; dy <= SETTLE_REACH; dy++) {
      if (canLie(from.x + dx, from.y + dy)) cells.push({ x: from.x + dx, y: from.y + dy });
    }
  }
  return cells.sort(nearestFirst(from))[0];
}

/**
 * Lays `count` of `kind` on the ground at `from`: on that tile if it can take it, and whatever
 * does not fit on the nearest tiles that can, walking outward (so never through a wall or into
 * another room). `canLie` says whether a tile is ground something can lie on; when `from` is not,
 * the walk starts on the ground nearest it. Returns how many found a place: all of them, unless
 * the ground for SETTLE_REACH tiles around is full.
 */
export function settle(
  stacks: Map<string, Stack>,
  item: Carrying,
  from: Point,
  area: string | undefined,
  canLie: (x: number, y: number) => boolean,
): number {
  const limit = stackLimit(item.kind);
  let left = item.count;
  const at = cellOf(from);
  const start = canLie(at.x, at.y) ? at : groundNear(at, canLie);
  if (!start) return 0;
  const seen = new Set([stackId(start.x, start.y)]);
  let ring = [start];
  for (let steps = 0; left > 0 && ring.length > 0 && steps <= SETTLE_REACH; steps++) {
    const next: Cell[] = [];
    for (const cell of ring) {
      const id = stackId(cell.x, cell.y);
      const there = stacks.get(id);
      const room = there ? (there.kind === item.kind ? limit - there.count : 0) : limit;
      if (left > 0 && room > 0) {
        const put = Math.min(left, room);
        stacks.set(id, { id, kind: item.kind, count: (there?.count ?? 0) + put, x: cell.x, y: cell.y, ...(area ? { area } : {}) });
        left -= put;
      }
      for (const [dx, dy] of AROUND) {
        const n = { x: cell.x + dx, y: cell.y + dy };
        const nid = stackId(n.x, n.y);
        if (seen.has(nid) || !canLie(n.x, n.y)) continue;
        // Not diagonally between two walls.
        if (dx && dy && !canLie(n.x, cell.y) && !canLie(cell.x, n.y)) continue;
        seen.add(nid);
        next.push(n);
      }
    }
    ring = next.sort(nearestFirst(at));
  }
  return item.count - left;
}

/** A whole number of at least one, or undefined when none was given; anything else is a problem. */
export function checkCount(count: number | undefined): number | undefined | { problem: string } {
  if (count === undefined) return undefined;
  if (!Number.isInteger(count) || count < 1) return { problem: 'Give a whole number of at least 1, or none for all of it.' };
  return count;
}

/** Is `query` a kind of stack ("wheat", "the bread", "loaves")? Returns the kind. */
export function stackKindOf(query: string): string | null {
  const q = query.trim().toLowerCase().replace(/^(a|an|the|some)\s+/, '').replace(/\s+/g, ' ');
  for (const [kind, def] of Object.entries(STACK_KINDS)) if (def.names.includes(q)) return kind;
  return null;
}
