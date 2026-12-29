//! Finding a way, and what to do about others who are in it (aiTown/movement.ts, util/minheap.ts).
use crate::geo::*;
use crate::map::Map;
use crate::model::Player;
use std::collections::HashMap;

pub const SPEED: f64 = 0.75;
const ROAD_COST: f64 = 1.0 / 1.25;
pub const COLLISION: f64 = 0.75;
const SIDESTEP: f64 = 4.0;
const AHEAD: f64 = 8.0;

pub fn blocked(map: &Map, at: Point, others: &[Point]) -> bool {
    at.x < 0.0
        || at.y < 0.0
        || at.x >= map.width as f64
        || at.y >= map.height as f64
        || !map.walkable(at.x.floor() as i32, at.y.floor() as i32)
        || others.iter().any(|o| distance(*o, at) < COLLISION)
}

/// The cell nearest on foot past `others` that is wanted, and the steps to it.
fn nearest_cell(map: &Map, from: Point, others: &[Point], wanted: impl Fn(Point) -> bool) -> Option<(Point, f64)> {
    let mut seen = vec![false; (map.width * map.height) as usize];
    let mut queue: Vec<(i32, i32, i32)> = vec![];
    for (x, y) in [(from.x.floor(), from.y.floor()), (from.x.ceil(), from.y.ceil())] {
        if others.iter().all(|o| distance(*o, pt(x, y)) >= COLLISION) {
            queue.push((x as i32, y as i32, 0));
        }
    }
    for (x, y, _) in &queue {
        seen[map.index(*x, *y)] = true;
    }
    let mut head = 0;
    while head < queue.len() {
        let (x, y, steps) = queue[head];
        head += 1;
        let at = pt(x as f64, y as f64);
        if wanted(at) {
            return Some((at, steps as f64));
        }
        for (nx, ny) in [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)] {
            if map.walkable(nx, ny) && !seen[map.index(nx, ny)] && !blocked(map, pt(nx as f64, ny as f64), others) {
                seen[map.index(nx, ny)] = true;
                queue.push((nx, ny, steps + 1));
            }
        }
    }
    None
}
pub fn steps_ignoring_players(map: &Map, from: Point, to: Point) -> Option<f64> {
    if blocked(map, to, &[]) {
        return None;
    }
    nearest_cell(map, from, &[], |c| c == to).map(|f| f.1)
}

/// How far along a route its walker would run into someone at `spot`.
fn meets(route: &[Step], spot: Point) -> Option<f64> {
    let mut walked = 0.0;
    for w in route.windows(2) {
        let ([x0, y0, ..], [x1, y1, ..]) = (w[0], w[1]);
        let length = distance(pt(x0, y0), pt(x1, y1));
        let along = if length != 0.0 { ((spot.x - x0) * (x1 - x0) + (spot.y - y0) * (y1 - y0)) / length } else { 0.0 };
        let nearest = along.max(0.0).min(length);
        let share = if length != 0.0 { nearest / length } else { 0.0 };
        if distance(pt(x0 + share * (x1 - x0), y0 + share * (y1 - y0)), spot) < COLLISION {
            return Some(walked + nearest);
        }
        walked += length;
    }
    None
}
fn point_along(route: &[Step], mut cells: f64) -> Point {
    for w in route.windows(2) {
        let ([x0, y0, ..], [x1, y1, ..]) = (w[0], w[1]);
        let length = distance(pt(x0, y0), pt(x1, y1));
        if cells < length {
            return pt(x0 + (cells / length) * (x1 - x0), y0 + (cells / length) * (y1 - y0));
        }
        cells -= length;
    }
    let last = route[route.len() - 1];
    pt(last[0], last[1])
}

#[derive(Clone)]
pub struct Route {
    pub path: Path,
    /// How long it takes, as the cells of plain ground walked in that time.
    pub length: f64,
    /// As near as it gets, when it does not get there.
    pub short: Option<Point>,
}
struct Candidate {
    at: Point,
    facing: Vector,
    t: f64,
    length: f64,
    prev: Option<u32>,
}

/// The heap of util/minheap.ts, with its ways: of two that cost the same, which comes first is part of the rules.
struct Heap(Vec<(f64, u32)>);
impl Heap {
    fn push(&mut self, new: (f64, u32)) {
        self.0.push(new);
        let mut i = self.0.len() - 1;
        while i >> 1 > 0 {
            let up = self.0[i >> 1];
            if new.0 > up.0 {
                break;
            }
            self.0[i] = up;
            i >>= 1;
        }
        self.0[i] = new;
    }
    fn pop(&mut self) -> Option<u32> {
        if self.0.len() == 1 {
            return None;
        }
        let end = self.0.len() - 1;
        let (value, last) = (self.0[1], self.0[end]);
        let mut i = 1;
        while i << 1 < end {
            let mut next = i << 1;
            if self.0[next].0 > self.0[next + 1].0 {
                next += 1;
            }
            let down = self.0[next];
            if down.0 > last.0 {
                break;
            }
            self.0[i] = down;
            i = next;
        }
        self.0[i] = last;
        self.0.truncate(end);
        Some(value.1)
    }
}

fn step_cost(map: &Map, a: Point, b: Point) -> f64 {
    let cost = |x: f64, y: f64| if map.is_road(x as i32, y as i32) { ROAD_COST } else { 1.0 };
    let from = cost(a.x.min(b.x).floor(), a.y.min(b.y).floor());
    let to = cost(a.x.max(b.x).ceil(), a.y.max(b.y).ceil());
    (distance(a, b) * (from + to)) / 2.0
}

pub fn find_route(map: &Map, now: f64, walker: &Player, to: Point, others: &[Point]) -> Option<Route> {
    let mut found: Vec<Candidate> = Vec::with_capacity(256);
    // The least that a point has cost: on cells by their place, and between them, where a walker may start, by themselves.
    let mut least: Vec<f64> = vec![f64::INFINITY; (map.width * map.height) as usize];
    let mut between: HashMap<(u64, u64), f64> = HashMap::new();
    let start = walker.position;
    found.push(Candidate { at: start, facing: walker.facing, t: now, length: 0.0, prev: None });
    let (mut current, mut best) = (Some(0u32), 0u32);
    let mut heap = Heap(vec![(0.0, 0)]);
    while let Some(i) = current {
        let at = found[i as usize].at;
        if at == to {
            break;
        }
        if manhattan(at, to) < manhattan(found[best as usize].at, to) {
            best = i;
        }
        let (x, y) = (at.x, at.y);
        let (fx, fy) = (x.floor(), y.floor());
        let mut next: [(Point, f64, f64); 4] = [(at, 0.0, 0.0); 4];
        let mut n = 0;
        let mut add = |p: Point, dx: f64, dy: f64| {
            next[n] = (p, dx, dy);
            n += 1;
        };
        if x != fx {
            add(pt(fx, y), -1.0, 0.0);
            add(pt(fx + 1.0, y), 1.0, 0.0);
        }
        if y != fy {
            add(pt(x, fy), 0.0, -1.0);
            add(pt(x, fy + 1.0), 0.0, 1.0);
        }
        if x == fx && y == fy {
            add(pt(x + 1.0, y), 1.0, 0.0);
            add(pt(x - 1.0, y), -1.0, 0.0);
            add(pt(x, y + 1.0), 0.0, 1.0);
            add(pt(x, y - 1.0), 0.0, -1.0);
        }
        for (p, dx, dy) in &next[..n] {
            if blocked(map, *p, others) {
                continue;
            }
            let from = &found[i as usize];
            let step = step_cost(map, at, *p);
            let length = from.length + step;
            let cost = length + manhattan(*p, to) * ROAD_COST;
            let known = if p.x == p.x.floor() && p.y == p.y.floor() {
                &mut least[map.index(p.x as i32, p.y as i32)]
            } else {
                between.entry((p.x.to_bits(), p.y.to_bits())).or_insert(f64::INFINITY)
            };
            if *known <= cost + EPSILON {
                continue;
            }
            *known = cost;
            let t = from.t + (step / SPEED) * 1000.0;
            found.push(Candidate { at: *p, facing: Vector { dx: *dx, dy: *dy }, t, length, prev: Some(i) });
            heap.push((cost, found.len() as u32 - 1));
        }
        current = heap.pop();
    }
    let (last, short) = match current {
        Some(i) => (i, None),
        None if found[best as usize].length == 0.0 => return None,
        None => (best, Some(found[best as usize].at)),
    };
    let mut dense: Path = vec![];
    let mut facing = found[last as usize].facing;
    let mut at = Some(last);
    while let Some(i) = at {
        let c = &found[i as usize];
        dense.push([c.at.x, c.at.y, facing.dx, facing.dy, c.t]);
        facing = c.facing;
        at = c.prev;
    }
    dense.reverse();
    Some(Route { path: compress(dense), length: found[last as usize].length, short })
}

/// The way round everyone else, but for someone who is walking and still on that spot, seen from further off.
pub fn route_round(map: &Map, now: f64, players: &[Player], me: usize) -> Option<Route> {
    let player = &players[me];
    let to = player.pathfinding.as_ref()?.destination;
    let far = manhattan(player.position, to) > SIDESTEP;
    let others: Vec<Point> = players.iter().enumerate().filter(|(i, p)| *i != me && !(far && p.pathfinding.is_some() && distance(p.position, to) < COLLISION)).map(|(_, p)| p.position).collect();
    find_route(map, now, player, to, &others)
}
fn route_past_walkers(map: &Map, now: f64, players: &[Player], me: usize) -> Option<Route> {
    let to = players[me].pathfinding.as_ref()?.destination;
    let standing: Vec<Point> = players.iter().enumerate().filter(|(i, p)| *i != me && p.pathfinding.is_none()).map(|(_, p)| p.position).collect();
    find_route(map, now, &players[me], to, &standing)
}

pub enum Next {
    Hold,
    Wait,
    Take(Route),
}
/// What a walker does about walkers in their way, given the route round them, if any; and those who are.
pub fn pass_walkers(map: &Map, now: f64, players: &[Player], me: usize, route: Option<&Route>) -> (Next, Vec<usize>) {
    let player = &players[me];
    let round = route.filter(|r| r.short.is_none()).map_or(f64::INFINITY, |r| r.length);
    let Some(straight) = route_past_walkers(map, now, players, me).filter(|s| s.short.is_none() && round >= s.length + EPSILON) else {
        return (Next::Hold, vec![]);
    };
    let room_to_pass = round <= straight.length + SIDESTEP;
    struct Ahead {
        other: usize,
        at: f64,
        theirs: Option<Path>,
    }
    let ahead: Vec<Ahead> = (0..players.len())
        .filter(|i| *i != me && players[*i].pathfinding.is_some())
        .filter_map(|other| {
            let at = meets(&straight.path, players[other].position).filter(|at| *at <= AHEAD)?;
            Some(Ahead { other, at, theirs: route_past_walkers(map, now, players, other).map(|r| r.path) })
        })
        .collect();
    let who: Vec<usize> = ahead.iter().map(|a| a.other).collect();
    let opposed: Vec<(usize, &Path)> = ahead.iter().filter_map(|a| a.theirs.as_ref().filter(|t| meets(t, player.position).is_some()).map(|t| (a.other, t))).collect();
    if opposed.is_empty() {
        if room_to_pass {
            return (Next::Hold, who);
        }
        let coming = ahead.iter().any(|a| {
            let Some(theirs) = &a.theirs else { return false };
            let mut cells = 1.0;
            while cells + 1.0 <= a.at {
                if meets(theirs, point_along(&straight.path, cells)).is_some() {
                    return true;
                }
                cells += 1.0;
            }
            false
        });
        if coming {
            return (Next::Wait, who);
        }
        let moving = ahead.iter().any(|a| players[a.other].pathfinding.as_ref().is_some_and(|p| p.path().is_some()));
        return (if moving { Next::Take(straight) } else { Next::Hold }, who);
    }
    let off_way = |from: usize, ways: &[&Path]| {
        let past: Vec<Point> = players.iter().enumerate().filter(|(i, _)| *i != from).map(|(_, p)| p.position).collect();
        nearest_cell(map, players[from].position, &past, |c| ways.iter().all(|w| meets(w, c).is_none()))
    };
    let mine = off_way(me, &opposed.iter().map(|o| o.1).collect::<Vec<_>>()).map_or(f64::INFINITY, |o| o.1);
    let first: Vec<&(usize, &Path)> = opposed
        .iter()
        .filter(|(other, _)| {
            let steps = off_way(*other, &[&straight.path]).map_or(f64::INFINITY, |o| o.1);
            if steps == mine { players[*other].id < player.id } else { mine < steps }
        })
        .collect();
    if first.is_empty() {
        return (Next::Take(straight), who);
    }
    if room_to_pass {
        return (Next::Hold, who);
    }
    let aside = off_way(me, &first.iter().map(|o| o.1).collect::<Vec<_>>());
    if round <= straight.length + 2.0 * aside.map_or(f64::INFINITY, |a| a.1) {
        return (Next::Hold, who);
    }
    let others: Vec<Point> = players.iter().enumerate().filter(|(i, _)| *i != me).map(|(_, p)| p.position).collect();
    match aside.and_then(|(cell, _)| find_route(map, now, player, cell, &others)) {
        Some(r) => (Next::Take(r), who),
        None => (Next::Hold, who),
    }
}
/// Whether another player stands on a spot, or so near it that nobody else can.
pub fn stands_on(players: &[Player], spot: Point, me: usize) -> bool {
    players.iter().enumerate().any(|(i, p)| i != me && p.pathfinding.is_none() && distance(p.position, spot) < COLLISION)
}

/// Where a command to walk somewhere goes: there, or the open cell nearest to it that can be reached (`walkTarget`, vision.ts).
pub fn walk_target(map: &Map, from: Point, target: Cell, occupied: &[Point]) -> Option<(Cell, bool)> {
    let start = [(round(from.x) as i32).clamp(0, map.width - 1), (round(from.y) as i32).clamp(0, map.height - 1)];
    let mut seen = vec![false; (map.width * map.height) as usize];
    seen[map.index(start[0], start[1])] = true;
    let mut queue = vec![start];
    let mut best: Option<(Cell, i32)> = None;
    let mut head = 0;
    while head < queue.len() {
        let c = queue[head];
        head += 1;
        if c == target {
            return Some((c, true));
        }
        let gap = (c[0] - target[0]).abs() + (c[1] - target[1]).abs();
        if best.is_none_or(|b| gap < b.1) && (c == start || !occupied.iter().any(|o| distance(*o, cell_pt(&c)) < COLLISION)) {
            best = Some((c, gap));
        }
        for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
            let next = [c[0] + dx, c[1] + dy];
            if map.walkable(next[0], next[1]) && !seen[map.index(next[0], next[1])] {
                seen[map.index(next[0], next[1])] = true;
                queue.push(next);
            }
        }
    }
    best.map(|b| (b.0, false))
}
