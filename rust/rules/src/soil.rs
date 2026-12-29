//! The tilled soil and what grows in it (aiTown/soil.ts, fields.ts).
use crate::geo::{cell_of, Cell, Point};
use crate::needs::DAY_MS;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Owner {
    pub character: String,
    pub name: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "is", rename_all = "lowercase")]
pub enum State {
    Bare { left: f64 },
    Fallow { left: f64 },
    Sown { crop: String, left: f64 },
    Growing {
        crop: String,
        age: f64,
        water: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        by: Option<Owner>,
    },
    Dry {
        crop: String,
        age: f64,
        left: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        by: Option<Owner>,
    },
    Ripe { crop: String },
}
struct Crop {
    ripens: f64,
    water_lasts: f64,
    withers: f64,
    stages: &'static [(&'static str, f64)],
}
fn crop(kind: &str) -> Crop {
    match kind {
        "wheat" => Crop { ripens: 7.0 * DAY_MS, water_lasts: 2.0 * DAY_MS, withers: 7.0 * DAY_MS, stages: &[("sown", 0.0), ("sprouting", 0.1), ("growing", 0.35), ("tall and green", 0.6), ("turning gold", 0.85), ("ripe", 1.0)] },
        "potato" => Crop { ripens: 4.0 * DAY_MS, water_lasts: 4.0 * DAY_MS, withers: 7.0 * DAY_MS, stages: &[("sown", 0.0), ("sprouting", 0.1), ("growing", 0.35), ("bushy", 0.6), ("in flower", 0.85), ("ripe", 1.0)] },
        _ => Crop { ripens: 10.0 * DAY_MS, water_lasts: DAY_MS, withers: 7.0 * DAY_MS, stages: &[("sown", 0.0), ("sprouting", 0.1), ("spreading", 0.4), ("in flower", 0.75), ("ripe", 1.0)] },
    }
}
pub const CROPS: [&str; 3] = ["wheat", "potato", "pumpkin"];
pub const WORDS: [&str; 11] = ["bare", "growing over", "sown", "sprouting", "growing", "tall and green", "turning gold", "spreading", "bushy", "in flower", "ripe"];

impl State {
    /// After `dt` of game time; none: it is grass.
    pub fn pass(self, dt: f64) -> Option<State> {
        match self {
            State::Bare { left } => (dt < left).then(|| State::Bare { left: left - dt }),
            State::Fallow { left } => (dt < left).then(|| State::Fallow { left: left - dt }),
            State::Sown { crop, left } if dt < left => Some(State::Sown { crop, left: left - dt }),
            State::Dry { crop, age, left, by } if dt < left => Some(State::Dry { crop, age, left: left - dt, by }),
            State::Sown { left, .. } | State::Dry { left, .. } => State::Bare { left: DAY_MS }.pass(dt - left),
            State::Growing { crop: kind, age, water, by } => {
                let def = crop(&kind);
                if age + dt.min(water) >= def.ripens {
                    return Some(State::Ripe { crop: kind });
                }
                if dt < water {
                    return Some(State::Growing { crop: kind, age: age + dt, water: water - dt, by });
                }
                State::Dry { crop: kind, age: age + water, left: def.withers, by }.pass(dt - water)
            }
            ripe => Some(ripe),
        }
    }
    pub fn is_bare(&self) -> bool {
        matches!(self, State::Bare { .. } | State::Fallow { .. })
    }
    pub fn waits(&self) -> bool {
        matches!(self, State::Sown { .. } | State::Dry { .. })
    }
    pub fn runs_low(&self) -> bool {
        matches!(self, State::Growing { crop: kind, water, .. } if *water <= crop(kind).water_lasts / 5.0)
    }
    pub fn crop(&self) -> Option<&str> {
        match self {
            State::Bare { .. } | State::Fallow { .. } => None,
            State::Sown { crop, .. } | State::Growing { crop, .. } | State::Dry { crop, .. } | State::Ripe { crop } => Some(crop),
        }
    }
    pub fn by(&self) -> Option<&Owner> {
        match self {
            State::Growing { by, .. } | State::Dry { by, .. } => by.as_ref(),
            _ => None,
        }
    }
    pub fn word(&self) -> &'static str {
        match self {
            State::Bare { left } | State::Fallow { left } => if *left <= DAY_MS / 3.0 { "growing over" } else { "bare" },
            State::Sown { .. } => "sown",
            State::Ripe { .. } => "ripe",
            State::Growing { crop: kind, age, .. } | State::Dry { crop: kind, age, .. } => {
                let def = crop(kind);
                def.stages.iter().rev().find(|(_, from)| *age >= from * def.ripens).expect("the first is from 0").0
            }
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Plot {
    pub id: String,
    pub x: i32,
    pub y: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner: Option<Owner>,
    pub cell: State,
}
/// One owner's cells that touch side by side, by their places in the soil.
#[derive(Clone, Debug)]
pub struct Field {
    pub id: String,
    pub owner: Option<Owner>,
    pub plots: Vec<usize>,
    pub cells: Vec<Cell>,
}
#[derive(Clone, Debug, Default)]
pub struct Soil {
    pub plots: Vec<Plot>,
    /// Northernmost first.
    pub fields: Vec<Field>,
}
impl Soil {
    pub fn new(plots: Vec<Plot>) -> Self {
        let mut soil = Soil { plots, fields: vec![] };
        soil.join();
        soil
    }
    pub fn at(&self, x: i32, y: i32) -> Option<usize> {
        self.plots.iter().position(|p| p.x == x && p.y == y)
    }
    fn join(&mut self) {
        let mut order: Vec<usize> = (0..self.plots.len()).collect();
        order.sort_by_key(|i| (self.plots[*i].y, self.plots[*i].x));
        let mut taken = vec![false; self.plots.len()];
        self.fields.clear();
        for first in order {
            if std::mem::replace(&mut taken[first], true) {
                continue;
            }
            let owner = self.plots[first].owner.clone();
            let mut plots = vec![first];
            let mut head = 0;
            while head < plots.len() {
                let (x, y) = (self.plots[plots[head]].x, self.plots[plots[head]].y);
                head += 1;
                for (dx, dy) in [(0, -1), (-1, 0), (1, 0), (0, 1)] {
                    let Some(next) = self.at(x + dx, y + dy) else { continue };
                    let same = self.plots[next].owner.as_ref().map(|o| &o.character) == owner.as_ref().map(|o| &o.character);
                    if same && !std::mem::replace(&mut taken[next], true) {
                        plots.push(next);
                    }
                }
            }
            let cells = plots.iter().map(|i| [self.plots[*i].x, self.plots[*i].y]).collect();
            self.fields.push(Field { id: self.plots[first].id.clone(), owner, plots, cells });
        }
    }
    pub fn tick(&mut self, dt: f64) {
        let before = self.plots.len();
        self.plots.retain_mut(|p| {
            let now = std::mem::replace(&mut p.cell, State::Bare { left: 0.0 }).pass(dt);
            now.is_some_and(|c| {
                p.cell = c;
                true
            })
        });
        if self.plots.len() != before {
            self.join();
        }
    }
    pub fn in_view(&self, at: Point, inside: bool) -> impl Iterator<Item = &Field> {
        self.fields.iter().filter(move |f| {
            let range = crate::map::sight_range(0.0, f.cells.len());
            !inside && f.cells.iter().any(|c| crate::geo::hypot(c[0] as f64 - at.x, c[1] as f64 - at.y) <= range)
        })
    }
    /// The cells within reach, nearest first, ties north first.
    pub fn in_reach(&self, at: Point, inside: bool) -> Vec<usize> {
        if inside {
            return vec![];
        }
        let [x, y] = cell_of(at);
        let d = |i: &usize| crate::geo::hypot(self.plots[*i].x as f64 - at.x, self.plots[*i].y as f64 - at.y);
        let mut found: Vec<usize> = (0..self.plots.len()).filter(|i| (self.plots[*i].x - x).abs() <= 1 && (self.plots[*i].y - y).abs() <= 1).collect();
        found.sort_by(|a, b| d(a).total_cmp(&d(b)).then((self.plots[*a].y, self.plots[*a].x).cmp(&(self.plots[*b].y, self.plots[*b].x))));
        found
    }
}
