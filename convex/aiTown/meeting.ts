// Where two players who agreed to talk meet (town-6wn). They meet on the shortest walk between
// them, round the lake or any other obstacle, each walking about half of it: the inviter to the
// middle of the walk, the invitee to the cell next to it. Walks are measured in the engine's steps
// (movement.ts: one cell east, west, north or south at a time over walkable cells), roads or not; players who are
// walking are left out, as they move on. Used by the engine to walk the players, and by the player API to
// say at once when two players can't reach each other at all.
import { movementSpeed } from '../../data/characterList';
import { COLLISION_THRESHOLD, CONVERSATION_DISTANCE, INVITE_TIMEOUT } from '../constants';
import { distance } from '../util/geometry';
import { Point } from '../util/types';
import { knows } from '../contract';
import { Work, doingSince } from './crafting';
import type { EatingFood } from './foods';

type GridMap = { width: number; height: number; objectTiles: number[][][] };

// How long a meeting may take: the longer of the two walks, twice over (players in the way,
// re-planning), plus some slack, and never less than an invite has to be answered.
const MEETING_SLACK = 20_000;
export function meetingTime(steps: number) {
  return Math.max(INVITE_TIMEOUT, (2 * steps * 1000) / movementSpeed + MEETING_SLACK);
}

function walkable(map: GridMap, x: number, y: number) {
  return (
    x >= 0 &&
    y >= 0 &&
    x < map.width &&
    y < map.height &&
    map.objectTiles.every((layer) => layer[x]?.[y] === -1)
  );
}

const cellOf = (map: GridMap, p: Point) => ({
  x: Math.min(Math.max(Math.round(p.x), 0), map.width - 1),
  y: Math.min(Math.max(Math.round(p.y), 0), map.height - 1),
});

/**
 * The shortest walk from `from` to `to`, as the cells walked through, both ends included (one
 * cell when they are on the same cell). Null when there is no way at all. `standing`: where others stand still; the way goes
 * round them where it can (town-s8l), and as if they were not there where it can't, as they may yet move on.
 */
export function shortestWalk(map: GridMap, from: Point, to: Point, standing: Point[] = []): Point[] | null {
  return (standing.length ? walkPast(map, from, to, standing) : null) ?? walkPast(map, from, to, []);
}

function walkPast(map: GridMap, from: Point, to: Point, standing: Point[]): Point[] | null {
  const start = cellOf(map, from);
  const end = cellOf(map, to);
  const index = (x: number, y: number) => x * map.height + y;
  const prev = new Int32Array(map.width * map.height).fill(-1);
  prev[index(start.x, start.y)] = index(start.x, start.y);
  const queue: Point[] = [start];
  for (let head = 0; head < queue.length; head++) {
    const { x, y } = queue[head];
    if (x === end.x && y === end.y) {
      const cells: Point[] = [];
      for (let i = index(x, y); ; i = prev[i]) {
        cells.push({ x: Math.floor(i / map.height), y: i % map.height });
        if (i === index(start.x, start.y)) break;
      }
      return cells.reverse();
    }
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      // The other player's own cell counts as reachable even if they stand somewhere odd.
      const open = (walkable(map, nx, ny) && !standing.some((p) => distance(p, { x: nx, y: ny }) < COLLISION_THRESHOLD)) || (nx === end.x && ny === end.y);
      if (open && nx >= 0 && ny >= 0 && nx < map.width && ny < map.height && prev[index(nx, ny)] === -1) {
        prev[index(nx, ny)] = index(x, y);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return null;
}

/** Who goes on with their work or their meal through a talk, and what that is. */
export type GoesOn = Array<{ playerId: string; doing: Work | EatingFood }>;
/**
 * Who walks once an invite is accepted, and who goes on with what, as one of the two (`me`) is told it; `w`: the other. Nothing when
 * nobody goes on with anything, nor to a CLI that has no word for it. `keepsSeat`: who stays at a table while the other comes.
 */
export function comingText({ here, goesOn, keepsSeat }: { here?: boolean; goesOn?: GoesOn; keepsSeat?: string }, me: string, w: string, contract: string | undefined): string | undefined {
  if (keepsSeat) return keepsSeat === me ? `${w} walks over to you, and you keep your seat.` : `You walk over to ${w}, who keeps their seat.`;
  if (!goesOn?.length || goesOn.some(({ doing }) => !knows(contract, doingSince(doing)!))) return undefined;
  const mine = goesOn.find((g) => g.playerId === me)?.doing;
  const theirs = goesOn.find((g) => g.playerId !== me)?.doing;
  if (here) return `You can talk from where you are, and ${[mine && `you go on ${mine}`, theirs && `${w} goes on ${theirs}`].filter(Boolean).join(' and ')}.`;
  return mine ? `${w} walks over to you, and you go on ${mine}.` : `You walk over to ${w}, who goes on ${theirs}.`;
}

/**
 * Where to walk to someone who stays where they are (`to`): the free cell near enough to talk that is the shortest walk away,
 * and how many cells that is. `others`: where everyone but the walker stands. Null when there is none that can be walked to.
 */
export function walkBeside(map: GridMap, from: Point, to: Point, others: Point[]): { spot: Point; steps: number } | null {
  const reach = Math.ceil(CONVERSATION_DISTANCE);
  const { x, y } = cellOf(map, to);
  const near: Point[] = [];
  for (let dx = -reach; dx <= reach; dx++) {
    for (let dy = -reach; dy <= reach; dy++) {
      const cell = { x: x + dx, y: y + dy };
      if (distance(cell, to) < CONVERSATION_DISTANCE && walkable(map, cell.x, cell.y) && !others.some((o) => distance(o, cell) < COLLISION_THRESHOLD)) near.push(cell);
    }
  }
  const walks = near.flatMap((spot) => {
    const walk = shortestWalk(map, from, spot);
    return walk ? [{ spot, steps: walk.length - 1 }] : [];
  });
  return walks.sort((a, b) => a.steps - b.steps || distance(a.spot, to) - distance(b.spot, to))[0] ?? null;
}

export type MeetingPlan = {
  // Where the inviter and the invitee walk to: next to each other on the shortest walk.
  inviter: Point;
  invitee: Point;
  // The longer of the two walks, in cells.
  steps: number;
};

/** Where an inviter and an invitee meet, or null when they can't reach each other at all. `standing`: see shortestWalk. */
export function meetingPlan(map: GridMap, inviter: Point, invitee: Point, standing: Point[] = []): MeetingPlan | null {
  const walk = shortestWalk(map, inviter, invitee, standing);
  if (!walk) {
    return null;
  }
  if (walk.length === 1) {
    return { inviter: walk[0], invitee: walk[0], steps: 0 };
  }
  const last = walk.length - 1;
  const k = Math.floor((last - 1) / 2);
  return { inviter: walk[k], invitee: walk[k + 1], steps: Math.max(k, last - (k + 1)) };
}
