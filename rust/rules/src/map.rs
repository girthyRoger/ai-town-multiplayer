//! The map as it is now, what is on it, and all that can be worked out of it once: sight ranges, the water's edge, the
//! ground that players can get to, and where the roads lead (aiTown/worldMap.ts, vision.ts, water.ts, routes.ts, reach.ts).
use crate::geo::*;
use crate::tables::height_of;
use serde::Deserialize;
use std::collections::HashMap;

pub const PLAYER_RANGE: f64 = 12.0;
pub fn sight_range(height: f64, cells: usize) -> f64 {
    8.0 + 3.0 * height + (cells as f64).sqrt()
}
pub const DIRECTIONS: [&str; 8] = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];
pub fn compass(from: Point, to: Point) -> Option<&'static str> {
    let (dx, dy) = (to.x - from.x, to.y - from.y);
    if hypot(dx, dy) < 0.5 {
        return None;
    }
    let octant = round(dy.atan2(dx) / (std::f64::consts::PI / 4.0)) as i32;
    Some(DIRECTIONS[octant.rem_euclid(8) as usize])
}
/// The cell nearest to a point, the first of those as near, and how far it is.
pub fn nearest_cell(cells: &[Cell], from: Point) -> (Cell, f64) {
    let mut best = ([0, 0], f64::INFINITY);
    for c in cells {
        let d = distance(from, cell_pt(c));
        if d < best.1 {
            best = (*c, d);
        }
    }
    best
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Area {
    pub id: String,
    pub name: String,
    pub rect: [i32; 4],
}
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub id: String,
    pub name: String,
    pub class_id: String,
    pub kind: String,
    pub description: String,
    pub height: f64,
    pub cells: Vec<Cell>,
}
impl Place {
    pub fn range(&self) -> f64 {
        sight_range(self.height, self.cells.len())
    }
    pub fn seen_from(&self, from: Point) -> bool {
        let range = self.range();
        self.cells.iter().any(|c| distance(from, cell_pt(c)) <= range)
    }
}
#[derive(Clone, Deserialize)]
pub struct Thing {
    pub id: String,
    pub kind: String,
    pub cells: Vec<Cell>,
    #[serde(default)]
    pub near: Option<String>,
    #[serde(default)]
    pub area: Option<String>,
    #[serde(default)]
    pub to: Option<Cell>,
    #[serde(default)]
    pub leads: Option<String>,
    /// The named place it is by; worked out as the map is read.
    #[serde(skip)]
    pub by: Option<usize>,
}
pub const TREE: &str = "tree";
impl Thing {
    pub fn is_tree(&self) -> bool {
        self.kind == TREE
    }
    pub fn range(&self) -> f64 {
        sight_range(height_of(&self.kind), self.cells.len())
    }
    pub fn seen(&self, from: Point, inside: Option<&str>) -> bool {
        self.area.as_deref() == inside && {
            let range = self.range();
            self.cells.iter().any(|c| distance(from, cell_pt(c)) <= range)
        }
    }
    pub fn in_reach(&self, from: Point) -> bool {
        within_reach(&self.kind, &self.cells, from)
    }
}
pub fn reaches(from: Point, c: &Cell) -> bool {
    let [x, y] = cell_of(from);
    (c[0] - x).abs() <= 1 && (c[1] - y).abs() <= 1
}
pub fn within_reach(kind: &str, cells: &[Cell], from: Point) -> bool {
    if kind == "fishing spot" {
        return cells.contains(&cell_of(from));
    }
    cells.iter().any(|c| reaches(from, c)) && (kind != "stand" || cell_of(from)[1] > cells.iter().map(|c| c[1]).max().unwrap_or(0))
}

struct Road {
    at: HashMap<Cell, i32>,
    start: Cell,
    end: Cell,
    /// The other places beside it, each with where along the road that is.
    beside: Vec<(usize, Vec<i32>)>,
}
pub struct Way {
    pub direction: Option<&'static str>,
    pub length: i32,
    pub past: Vec<usize>,
    pub to: Option<usize>,
    pub edge: Option<&'static str>,
}
pub struct Route {
    pub on_road: bool,
    pub from: Cell,
    pub ways: Vec<Way>,
}
struct Edge {
    cell: Cell,
    range: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Map {
    pub width: i32,
    pub height: i32,
    pub town_width: i32,
    cells: Vec<u8>,
    pub areas: Vec<Area>,
    pub places: Vec<Place>,
    pub things: Vec<Thing>,
    #[serde(skip)]
    main: Vec<bool>,
    #[serde(skip)]
    water: Vec<Edge>,
    #[serde(skip)]
    roads: HashMap<usize, Road>,
    /// What is on a cell that is no tree, for the open ground.
    #[serde(skip)]
    things_at: Vec<bool>,
}
const STEPS: [(i32, i32); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
impl Map {
    /// Works out what is asked for again and again.
    pub fn ready(mut self) -> Self {
        for i in 0..self.things.len() {
            self.things[i].by = if self.things[i].area.is_some() { None } else { self.place_by(&self.things[i].cells, self.things[i].near.as_deref()) };
        }
        self.main = self.main_area();
        self.water = self.water_edge();
        self.roads = (0..self.places.len()).filter_map(|i| self.road(i).map(|r| (i, r))).collect();
        self.things_at = vec![false; self.cells.len()];
        for t in self.things.iter().filter(|t| !t.is_tree()) {
            for c in &t.cells {
                self.things_at[(c[0] * self.height + c[1]) as usize] = true;
            }
        }
        self
    }
    #[inline]
    pub fn index(&self, x: i32, y: i32) -> usize {
        (x * self.height + y) as usize
    }
    #[inline]
    pub fn has(&self, x: i32, y: i32) -> bool {
        x >= 0 && y >= 0 && x < self.width && y < self.height
    }
    #[inline]
    fn flag(&self, x: i32, y: i32, flag: u8) -> bool {
        self.cells[self.index(x, y)] & flag != 0
    }
    #[inline]
    pub fn walkable(&self, x: i32, y: i32) -> bool {
        self.has(x, y) && !self.flag(x, y, 1)
    }
    #[inline]
    pub fn is_road(&self, x: i32, y: i32) -> bool {
        self.flag(x, y, 2)
    }
    pub fn is_water(&self, x: i32, y: i32) -> bool {
        self.flag(x, y, 4)
    }
    pub fn is_grassy(&self, x: i32, y: i32) -> bool {
        self.flag(x, y, 8)
    }
    pub fn is_kept(&self, x: i32, y: i32) -> bool {
        self.flag(x, y, 16)
    }
    pub fn has_thing(&self, x: i32, y: i32) -> bool {
        self.things_at[self.index(x, y)]
    }
    pub fn area_at(&self, x: i32, y: i32) -> Option<&Area> {
        self.areas.iter().find(|a| x >= a.rect[0] && x <= a.rect[2] && y >= a.rect[1] && y <= a.rect[3])
    }
    pub fn area_name(&self, id: Option<&str>) -> &str {
        id.and_then(|id| self.areas.iter().find(|a| a.id == id)).map_or("the town", |a| &a.name)
    }
    /// The named place nearest to some cells, or the one they are said to be by.
    pub fn place_by(&self, cells: &[Cell], near: Option<&str>) -> Option<usize> {
        if let Some(named) = near.and_then(|id| self.places.iter().position(|p| p.id == id)) {
            return Some(named);
        }
        let mut best: Option<(usize, f64)> = None;
        for (i, place) in self.places.iter().enumerate() {
            for c in cells {
                let d = nearest_cell(&place.cells, cell_pt(c)).1;
                if best.is_none_or(|b| d < b.1) {
                    best = Some((i, d));
                }
            }
        }
        best.map(|b| b.0)
    }
    /// "the berry bush by the copse"
    pub fn label(&self, kind: &str, by: Option<usize>) -> String {
        by.map_or_else(|| format!("the {kind}"), |b| format!("the {kind} by {}", self.places[b].name))
    }
    pub fn in_front_of(&self, at: Point) -> Option<String> {
        let t = self.things.iter().find(|t| (t.leads.is_some() || t.kind == "stand") && t.in_reach(at))?;
        Some(if t.leads.is_some() && t.area.is_none() { self.area_name(t.leads.as_deref()).to_string() } else { format!("the {}", t.kind) })
    }

    /// The largest ground of the town that one can walk about on.
    fn main_area(&self) -> Vec<bool> {
        let (w, h) = (self.town_width, self.height);
        let mut part = vec![-1i32; (w * h) as usize];
        let mut sizes: Vec<usize> = vec![];
        for sx in 0..w {
            for sy in 0..h {
                if part[self.index(sx, sy)] != -1 || !self.walkable(sx, sy) {
                    continue;
                }
                let id = sizes.len() as i32;
                part[self.index(sx, sy)] = id;
                let mut queue = vec![(sx, sy)];
                let mut head = 0;
                while head < queue.len() {
                    let (x, y) = queue[head];
                    head += 1;
                    for (dx, dy) in STEPS {
                        let (nx, ny) = (x + dx, y + dy);
                        if nx < w && self.walkable(nx, ny) && part[self.index(nx, ny)] == -1 {
                            part[self.index(nx, ny)] = id;
                            queue.push((nx, ny));
                        }
                    }
                }
                sizes.push(queue.len());
            }
        }
        let most = sizes.iter().max().copied().unwrap_or(0);
        let main = sizes.iter().position(|s| *s == most).unwrap_or(0) as i32;
        part.iter().map(|p| *p == main).collect()
    }
    pub fn in_main(&self, x: i32, y: i32) -> bool {
        x >= 0 && y >= 0 && x < self.town_width && y < self.height && self.main[self.index(x, y)]
    }
    fn water_edge(&self) -> Vec<Edge> {
        let mut ranges: HashMap<Cell, f64> = HashMap::new();
        for p in &self.places {
            for c in &p.cells {
                ranges.insert(*c, p.range());
            }
        }
        let mut found = vec![];
        for x in 0..self.town_width {
            for y in 0..self.height {
                if self.is_water(x, y) && (-1..=1).any(|dx| (-1..=1).any(|dy| self.in_main(x + dx, y + dy))) {
                    found.push(Edge { cell: [x, y], range: ranges.get(&[x, y]).copied().unwrap_or_else(|| sight_range(0.0, 1)) });
                }
            }
        }
        found
    }
    fn nearest_water(&self, from: Point, is: impl Fn(&Edge, f64) -> bool) -> Option<Cell> {
        let mut found: Vec<(f64, Cell)> = self.water.iter().map(|e| (distance(from, cell_pt(&e.cell)), e)).filter(|(d, e)| is(e, *d)).map(|(d, e)| (d, e.cell)).collect();
        found.sort_by(|a, b| a.0.total_cmp(&b.0).then((a.1[1], a.1[0]).cmp(&(b.1[1], b.1[0]))));
        found.first().map(|f| f.1)
    }
    pub fn water_in_view(&self, from: Point, inside: bool) -> Option<Cell> {
        if inside { None } else { self.nearest_water(from, |e, d| d <= e.range) }
    }
    pub fn water_in_reach(&self, from: Point, inside: bool) -> Option<Cell> {
        if inside { None } else { self.nearest_water(from, |e, _| reaches(from, &e.cell)) }
    }

    fn road(&self, i: usize) -> Option<Road> {
        let road = &self.places[i];
        if road.class_id != "ground.path" || road.cells.is_empty() {
            return None;
        }
        let of: std::collections::HashSet<Cell> = road.cells.iter().copied().collect();
        let walk = |from: Cell| -> Vec<(Cell, i32)> {
            let mut seen = std::collections::HashSet::from([from]);
            let mut queue = vec![(from, 0)];
            let mut head = 0;
            while head < queue.len() {
                let ([x, y], d) = queue[head];
                head += 1;
                for (dx, dy) in STEPS {
                    let next = [x + dx, y + dy];
                    if of.contains(&next) && seen.insert(next) {
                        queue.push((next, d + 1));
                    }
                }
            }
            queue
        };
        let farthest = |along: &[(Cell, i32)]| along.iter().fold(([0, 0], -1), |best, c| if c.1 > best.1 { *c } else { best });
        let start = farthest(&walk(road.cells[0])).0;
        let along = walk(start);
        let (end, length) = farthest(&along);
        if length < 8 {
            return None;
        }
        let at: HashMap<Cell, i32> = along.into_iter().collect();
        let beside = self
            .places
            .iter()
            .enumerate()
            .filter(|(j, _)| *j != i)
            .filter_map(|(j, p)| {
                let ts: Vec<i32> = road.cells.iter().filter(|c| p.cells.iter().any(|q| distance(cell_pt(c), cell_pt(q)) <= 2.5)).map(|c| at.get(c).copied().unwrap_or(0)).collect();
                (!ts.is_empty()).then_some((j, ts))
            })
            .collect();
        Some(Road { at, start, end, beside })
    }
    /// Where a road leads each way from its cell nearest to a point; none: it is no road.
    pub fn route(&self, place: usize, from: Point) -> Option<Route> {
        let road = self.roads.get(&place)?;
        let mut here = road.start;
        for c in &self.places[place].cells {
            if distance(from, cell_pt(c)) < distance(from, cell_pt(&here)) {
                here = *c;
            }
        }
        let at = |c: &Cell| road.at.get(c).copied().unwrap_or(0);
        let t0 = at(&here);
        let joins = |i: usize| matches!(self.places[i].class_id.as_str(), "ground.path" | "ground.bridge");
        let mut ways = vec![];
        for (last, sign) in [(road.start, -1), (road.end, 1)] {
            let t_end = at(&last);
            let length = (t_end - t0).abs();
            if length <= 1 {
                continue;
            }
            let edge = match last {
                [_, 0] => Some("north"),
                [_, y] if y == self.height - 1 => Some("south"),
                [0, _] => Some("west"),
                [x, _] if x == self.town_width - 1 => Some("east"),
                _ => None,
            };
            let to = if edge.is_some() {
                None
            } else {
                let mut there: Vec<(bool, f64, usize)> = road.beside.iter().filter(|(_, ts)| ts.contains(&t_end)).map(|(i, _)| (!joins(*i), nearest_cell(&self.places[*i].cells, cell_pt(&last)).1, *i)).collect();
                there.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
                there.first().map(|t| t.2)
            };
            let mut past: Vec<(i32, usize)> = road
                .beside
                .iter()
                .filter(|(i, _)| Some(*i) != to && self.places[*i].class_id != "ground.path")
                .filter_map(|(i, ts)| ts.iter().map(|t| (t - t0) * sign).filter(|d| *d > 1).min().map(|d| (d, *i)))
                .collect();
            past.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| locale_cmp(&self.places[a.1].name, &self.places[b.1].name)));
            ways.push(Way { direction: compass(cell_pt(&here), cell_pt(&last)), length, past: past.into_iter().map(|p| p.1).collect(), to, edge });
        }
        Some(Route { on_road: road.at.contains_key(&cell_of(from)), from: here, ways })
    }
}
