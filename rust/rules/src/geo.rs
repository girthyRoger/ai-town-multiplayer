//! Points, paths, and how cells are told (util/geometry.ts, aiTown/cells.ts).
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub const EPSILON: f64 = 0.0001;
pub type Cell = [i32; 2];

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Vector {
    pub dx: f64,
    pub dy: f64,
}
pub const fn pt(x: f64, y: f64) -> Point {
    Point { x, y }
}
pub fn cell_pt(c: &Cell) -> Point {
    pt(c[0] as f64, c[1] as f64)
}
/// Math.round of JavaScript: halves go up.
pub fn round(n: f64) -> f64 {
    let f = n.floor();
    if n - f >= 0.5 { f + 1.0 } else { f }
}
pub fn round2(n: f64) -> f64 {
    round(n * 100.0) / 100.0
}
pub fn cell_of(p: Point) -> Cell {
    [round(p.x) as i32, round(p.y) as i32]
}
pub fn distance(a: Point, b: Point) -> f64 {
    let (dx, dy) = (a.x - b.x, a.y - b.y);
    (dx * dx + dy * dy).sqrt()
}
pub fn manhattan(a: Point, b: Point) -> f64 {
    (a.x - b.x).abs() + (a.y - b.y).abs()
}
pub fn length(v: Vector) -> f64 {
    (v.dx * v.dx + v.dy * v.dy).sqrt()
}
pub fn normalize(v: Vector) -> Option<Vector> {
    let len = length(v);
    (len >= EPSILON).then(|| Vector { dx: v.dx / len, dy: v.dy / len })
}

#[derive(Clone, Copy, Debug)]
pub struct Bounds {
    pub left: f64,
    pub right: f64,
    pub top: f64,
    pub bottom: f64,
}
impl Bounds {
    pub fn of(cells: &[Cell]) -> Self {
        let mut b = Bounds { left: f64::INFINITY, right: f64::NEG_INFINITY, top: f64::INFINITY, bottom: f64::NEG_INFINITY };
        for c in cells {
            let p = cell_pt(c);
            b = Bounds { left: b.left.min(p.x), right: b.right.max(p.x), top: b.top.min(p.y), bottom: b.bottom.max(p.y) };
        }
        b
    }
    pub fn distance(&self, p: Point) -> f64 {
        distance(p, pt(p.x.max(self.left).min(self.right), p.y.max(self.top).min(self.bottom)))
    }
}

/// x, y, dx, dy, t: a component of a path as it is saved.
pub type Step = [f64; 5];
pub type Path = Vec<Step>;
pub struct Along {
    pub position: Point,
    pub facing: Vector,
    pub velocity: f64,
}
pub fn path_position(path: &[Step], time: f64) -> Along {
    let at = |s: &Step, velocity| Along { position: pt(s[0], s[1]), facing: Vector { dx: s[2], dy: s[3] }, velocity };
    let (first, last) = (&path[0], &path[path.len() - 1]);
    if time < first[4] {
        return at(first, 0.0);
    }
    if last[4] < time {
        return at(last, 0.0);
    }
    for w in path.windows(2) {
        let (a, b) = (&w[0], &w[1]);
        if a[4] <= time && time <= b[4] {
            if a[4] == b[4] {
                return Along { position: pt(b[0], b[1]), facing: Vector { dx: a[2], dy: a[3] }, velocity: 0.0 };
            }
            let k = (time - a[4]) / (b[4] - a[4]);
            return Along {
                position: pt(a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])),
                facing: Vector { dx: a[2], dy: a[3] },
                velocity: distance(pt(a[0], a[1]), pt(b[0], b[1])) / (b[4] - a[4]),
            };
        }
    }
    unreachable!("a time between the ends of a path is on it")
}
pub fn compress(dense: Path) -> Path {
    if dense.len() <= 2 {
        return dense;
    }
    let mut out = vec![dense[0]];
    let mut last = dense[0];
    let mut candidate = dense[1];
    for point in &dense[2..] {
        let on = path_position(&[last, *point], candidate[4]);
        let close = distance(on.position, pt(candidate[0], candidate[1])) < EPSILON;
        let same_way = length(Vector { dx: on.facing.dx - candidate[2], dy: on.facing.dy - candidate[3] }) < EPSILON;
        if !(close && same_way) {
            out.push(candidate);
            last = candidate;
        }
        candidate = *point;
    }
    out.push(candidate);
    out
}

pub fn cell_text(p: Point) -> String {
    let [x, y] = cell_of(p);
    format!("({x}, {y})")
}
fn range_text(from: i32, to: i32) -> String {
    if from == to { from.to_string() } else { format!("{from}-{to}") }
}
/// Rows from top to bottom, each with its columns: "14-15: 21-24, 30; 16: 21-23".
pub fn shape_text(cells: &[Cell]) -> String {
    let mut rows: BTreeMap<i32, BTreeSet<i32>> = BTreeMap::new();
    for [x, y] in cells {
        rows.entry(*y).or_default().insert(*x);
    }
    let mut told: Vec<(i32, i32, String)> = vec![];
    for (y, row) in rows {
        let mut runs: Vec<(i32, i32)> = vec![];
        for x in row {
            match runs.last_mut() {
                Some(r) if r.1 + 1 == x => r.1 = x,
                _ => runs.push((x, x)),
            }
        }
        let xs = runs.iter().map(|r| range_text(r.0, r.1)).collect::<Vec<_>>().join(", ");
        match told.last_mut() {
            Some(l) if l.1 == y - 1 && l.2 == xs => l.1 = y,
            _ => told.push((y, y, xs)),
        }
    }
    told.iter().map(|(a, b, xs)| format!("{}: {xs}", range_text(*a, *b))).collect::<Vec<_>>().join("; ")
}
pub fn where_text(cells: &[Cell]) -> String {
    match cells.first() {
        Some(f) if cells.iter().all(|c| c == f) => cell_text(cell_pt(f)),
        _ => shape_text(cells),
    }
}
/// "a, b and c".
pub fn list_names(names: &[String]) -> String {
    match names.len() {
        0 => String::new(),
        1 => names[0].clone(),
        n => format!("{} and {}", names[..n - 1].join(", "), names[n - 1]),
    }
}
/// Math.hypot as V8 has it: scaled by the larger, and summed with a correction.
pub fn hypot(a: f64, b: f64) -> f64 {
    let (a, b) = (a.abs(), b.abs());
    let max = a.max(b);
    if max == 0.0 {
        return 0.0;
    }
    let (mut sum, mut compensation) = (0.0f64, 0.0f64);
    for n in [a, b] {
        let n = n / max;
        let summand = n * n - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    sum.sqrt() * max
}
/// How `localeCompare` puts two texts in order: by letters whatever their case, marks before digits before letters, and
/// only then small letters before capitals.
pub fn locale_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    const MARKS: &str = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$";
    let rank = |c: char| match c {
        ' ' => (0, 0),
        c if c.is_ascii_digit() => (2, c as u32),
        c if c.is_alphabetic() => (3, c.to_lowercase().next().unwrap_or(c) as u32),
        c => (1, MARKS.find(c).map_or(1000 + c as u32, |i| i as u32)),
    };
    let order = a.chars().map(rank).cmp(b.chars().map(rank));
    order.then_with(|| a.chars().map(|c| c.is_uppercase()).cmp(b.chars().map(|c| c.is_uppercase())))
}
