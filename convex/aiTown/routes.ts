// Roads as routes (town-db9): where a road in view leads, worked out from where the player is.
//
// A road is a ground.path place long enough to lead somewhere (ROUTES.minLength); the crossroads,
// a short ground.path place, is where roads meet, not a road. A road's cells are ordered from one
// end to the other by walking distance along it. From the road cell nearest the player, each way
// runs to its end: past the places beside the road (within ROUTES.reach of it) in the order they
// are first passed, to the place it ends at (a path or bridge it joins first, else the place
// beside its last cell) or off the edge of the map. Places beside the road only where the player
// is (ROUTES.here) are not "past" either way, and other roads are reached at the ends, not passed.
//
// Plain functions over the places, like vision.ts; look (viewFrom) and move to (findTarget) share
// them, so every place a route names is one move to accepts.

import { ROUTES } from '../constants';
import { boxDistance, distance } from '../util/geometry';
import { Point } from '../util/types';
import type { Place } from './worldMap';
import { compassDirection, Direction } from './vision';

export type Edge = 'north' | 'south' | 'east' | 'west';
export type RouteStop = { id: string; name: string };
export type RouteWay = {
  // From where the route starts towards the way's end.
  direction: Direction | null;
  // Cells along the road to its end.
  length: number;
  // Places beside the road, in the order they are passed.
  past: RouteStop[];
  // The place the road ends at, or null when it runs off the map (edge) or just stops.
  to: RouteStop | null;
  edge?: Edge;
};
export type Route = {
  // Standing on the road: the route starts where the player stands.
  onRoad: boolean;
  // The road cell the route starts from: the one nearest the player.
  from: Point;
  // Each way along the road from there (one at an end of the road, none on a one-cell road).
  ways: RouteWay[];
};

const key = (x: number, y: number) => `${x},${y}`;
const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

// Walking distance from (x, y) to each cell of `cells`, along them.
function walk(cells: Set<string>, x: number, y: number): Map<string, number> {
  const dist = new Map([[key(x, y), 0]]);
  const queue = [[x, y]];
  for (let i = 0; i < queue.length; i++) {
    const [cx, cy] = queue[i];
    for (const [dx, dy] of STEPS) {
      const k = key(cx + dx, cy + dy);
      if (cells.has(k) && !dist.has(k)) {
        dist.set(k, dist.get(key(cx, cy))! + 1);
        queue.push([cx + dx, cy + dy]);
      }
    }
  }
  return dist;
}

function farthest(dist: Map<string, number>): { cell: Point; at: number } {
  let best = { cell: { x: NaN, y: NaN }, at: -1 };
  for (const [k, d] of dist) {
    if (d > best.at) {
      const [x, y] = k.split(',').map(Number);
      best = { cell: { x, y }, at: d };
    }
  }
  return best;
}

// The road's cells ordered from one end (`along` 0) to the other (`along` length).
function ordered(road: Place) {
  const cells = new Set(road.cells.map(([x, y]) => key(x, y)));
  const [x0, y0] = road.cells[0];
  const start = farthest(walk(cells, x0, y0)).cell;
  const along = walk(cells, start.x, start.y);
  const end = farthest(along);
  return { along, start, end: end.cell, length: end.at };
}

export function isRoad(place: Place): boolean {
  return place.classId === 'ground.path' && place.cells.length > 0 && ordered(place).length >= ROUTES.minLength;
}

function edgeOf(cell: Point, map: { width: number; height: number }): Edge | undefined {
  if (cell.y === 0) return 'north';
  if (cell.y === map.height - 1) return 'south';
  if (cell.x === 0) return 'west';
  if (cell.x === map.width - 1) return 'east';
  return undefined;
}

const stop = (p: Place): RouteStop => ({ id: p.id, name: p.name });
const joins = (p: Place) => p.classId === 'ground.path' || p.classId === 'ground.bridge';

/** Where `road` leads each way from its cell nearest `from`. */
export function routeOf(
  road: Place,
  places: Place[],
  from: Point,
  map: { width: number; height: number },
): Route {
  const { along, start, end } = ordered(road);
  const at = (c: Point) => along.get(key(c.x, c.y)) ?? 0;
  let here = start;
  for (const [x, y] of road.cells) {
    if (distance(from, { x, y }) < distance(from, here)) here = { x, y };
  }
  const t0 = at(here);
  const onRoad = along.has(key(Math.round(from.x), Math.round(from.y)));

  // Where along the road each other place is beside it.
  const beside = places
    .filter((p) => p.id !== road.id)
    .map((p) => {
      const ts: number[] = [];
      for (const [x, y] of road.cells) {
        if (boxDistance(p.cells, { x, y }) <= ROUTES.reach && p.cells.some(([px, py]) => distance({ x, y }, { x: px, y: py }) <= ROUTES.reach)) {
          ts.push(at({ x, y }));
        }
      }
      return { place: p, ts };
    })
    .filter((b) => b.ts.length > 0);

  const ways: RouteWay[] = [];
  for (const [last, sign] of [
    [start, -1],
    [end, 1],
  ] as const) {
    const tEnd = at(last);
    const steps = Math.abs(tEnd - t0);
    if (steps <= ROUTES.here) continue;
    const edge = edgeOf(last, map);
    let to: Place | null = null;
    if (!edge) {
      const atEnd = beside
        .filter((b) => b.ts.includes(tEnd))
        .map((b) => ({
          place: b.place,
          d: Math.min(...b.place.cells.map(([x, y]) => distance(last, { x, y }))),
        }))
        .sort((a, b) => Number(joins(b.place)) - Number(joins(a.place)) || a.d - b.d);
      to = atEnd[0]?.place ?? null;
    }
    const past = beside
      .filter((b) => b.place !== to && b.place.classId !== 'ground.path')
      .map((b) => {
        const ahead = b.ts
          .map((t) => (t - t0) * sign)
          .filter((d) => d > ROUTES.here);
        return { place: b.place, first: ahead.length ? Math.min(...ahead) : -1 };
      })
      .filter((b) => b.first >= 0)
      .sort((a, b) => a.first - b.first || a.place.name.localeCompare(b.place.name))
      .map((b) => stop(b.place));
    ways.push({
      direction: compassDirection(here, last),
      length: steps,
      past,
      to: to && stop(to),
      ...(edge ? { edge } : {}),
    });
  }
  return { onRoad, from: here, ways };
}

/** Every place named on the route of a road in `roadsInView`, seen from `from`. */
export function placesOnRoutes(
  roadsInView: Place[],
  places: Place[],
  from: Point,
  map: { width: number; height: number },
): Place[] {
  const ids = new Set<string>();
  for (const road of roadsInView.filter(isRoad)) {
    for (const way of routeOf(road, places, from, map).ways) {
      for (const s of [...way.past, ...(way.to ? [way.to] : [])]) ids.add(s.id);
    }
  }
  return places.filter((p) => ids.has(p.id));
}
