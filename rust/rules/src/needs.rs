//! Needs, health and the town's clock (aiTown/needs.ts, hunger.ts, social.ts, energy.ts, health.ts, clock.ts).
use serde::{Deserialize, Serialize};

pub const MINUTE: f64 = 60_000.0;
const LOW_AT: f64 = 50.0;
const CRITICAL_AT: f64 = 25.0;
const LOW_BETTER_AT: f64 = 60.0;
const CRITICAL_BETTER_AT: f64 = 35.0;

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Meter {
    pub value: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub level: Option<u8>,
}
fn level_of(value: f64) -> u8 {
    if value <= CRITICAL_AT { 2 } else if value <= LOW_AT { 1 } else { 0 }
}
fn next_level(level: u8, value: f64) -> u8 {
    let mut next = level.max(level_of(value));
    if next == 2 && value >= CRITICAL_BETTER_AT {
        next = 1;
    }
    if next == 1 && value >= LOW_BETTER_AT {
        next = 0;
    }
    next
}
impl Meter {
    pub fn at(value: f64) -> Self {
        let value = value.clamp(0.0, 100.0);
        Meter { value, level: Some(level_of(value)) }
    }
    /// 0 fine, 1 low, 2 critical.
    pub fn level(&self) -> u8 {
        self.level.unwrap_or_else(|| level_of(self.value))
    }
    /// Takes points off; the new level, if it got worse.
    pub fn spend(&mut self, points: f64) -> Option<u8> {
        let before = self.level();
        self.value = (self.value - points).max(0.0);
        let now = next_level(before, self.value);
        self.level = Some(now);
        (now > before).then_some(now)
    }
    pub fn fill(&mut self, points: f64) {
        self.value = (self.value + points).min(100.0);
        self.level = Some(next_level(self.level(), self.value));
    }
}

#[derive(Clone, Copy, PartialEq)]
pub enum Need {
    Hunger,
    Social,
    Energy,
}
impl Need {
    pub fn words(self) -> [&'static str; 3] {
        match self {
            Need::Hunger => ["fine", "hungry", "starving"],
            Need::Social => ["fine", "lonely", "very lonely"],
            Need::Energy => ["fine", "tired", "exhausted"],
        }
    }
    fn drain_ms(self) -> f64 {
        MINUTE * match self {
            Need::Hunger => 30.0,
            Need::Social => 90.0,
            Need::Energy => 100.0,
        }
    }
    pub fn word(self, meter: &Meter) -> &'static str {
        self.words()[meter.level() as usize]
    }
    /// Runs down by game time, awake.
    pub fn drain(self, meter: &mut Meter, dt: f64) -> Option<u8> {
        meter.spend((dt * 100.0) / self.drain_ms())
    }
}
pub const CRITICAL_WORDS: [&str; 3] = ["starving", "very lonely", "exhausted"];
pub const HEALTH_WORDS: [&str; 3] = ["healthy", "weak", "dying"];
const HEALTH_MS: f64 = 2.0 * DAY_MS;

pub fn drain_energy(energy: &mut Meter, clock: &Clock, dt: f64) -> Option<u8> {
    let pace = if energy.level() >= 1 { 25.0 / 30.0 } else if clock.now().dark { 5.0 } else { 1.0 };
    Need::Energy.drain(energy, dt * pace)
}
pub fn step_health(health: &mut Meter, hunger: &Meter, dt: f64) {
    let points = (dt * 100.0) / HEALTH_MS;
    match hunger.level() {
        2 => {
            health.spend(points);
        }
        0 => health.fill(points),
        _ => {}
    }
}
pub fn health_text(state: &str, was: &str) -> String {
    match (state, was) {
        ("healthy", _) => "You are healthy again.".into(),
        ("weak", "dying") => "You are no longer dying. You are weak.".into(),
        _ => format!("You are {state}."),
    }
}

struct Phase {
    id: &'static str,
    ms: f64,
    dark: bool,
    starts: &'static str,
}
const PHASES: [Phase; 4] = [
    Phase { id: "morning", ms: 14.0 * MINUTE, dark: false, starts: "It is morning." },
    Phase { id: "afternoon", ms: 14.0 * MINUTE, dark: false, starts: "It is afternoon." },
    Phase { id: "evening", ms: 12.0 * MINUTE, dark: false, starts: "It is evening." },
    Phase { id: "night", ms: 20.0 * MINUTE, dark: true, starts: "Night has fallen." },
];
pub const DAY_MS: f64 = 60.0 * MINUTE;
pub fn phase_starts(id: &str) -> &'static str {
    PHASES.iter().find(|p| p.id == id).map_or("", |p| p.starts)
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Clock {
    pub time: f64,
}
pub struct TimeOfDay {
    pub phase: &'static str,
    pub dark: bool,
    pub day: f64,
}
impl Clock {
    pub fn now(&self) -> TimeOfDay {
        let time = self.time.max(0.0);
        let day = (time / DAY_MS).floor() + 1.0;
        let into = time % DAY_MS;
        let mut start = 0.0;
        for p in &PHASES {
            if into < start + p.ms {
                return TimeOfDay { phase: p.id, dark: p.dark, day };
            }
            start += p.ms;
        }
        TimeOfDay { phase: PHASES[0].id, dark: false, day }
    }
}
