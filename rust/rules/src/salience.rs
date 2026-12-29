//! How much each event matters to who is told it (aiTown/salience.ts): intensity by relevance by nearness as it happens,
//! and by how new it is as it is told.
use crate::events::{Event, Movement};
use crate::geo::distance;
use crate::model::{Condition, Doing, Player, World};
use crate::mood::{fell, lowers};
use crate::needs::CRITICAL_WORDS;
use serde::{Deserialize, Serialize};

const HOUR: f64 = 3_600_000.0;
const PEOPLE: f64 = 3.0 * HOUR;
const THINGS: f64 = 600_000.0;
pub const SHIELD_NOTHING: f64 = 0.05;
pub const SHIELD_WAITING: f64 = 0.1;
pub const SHIELD_WALKING: f64 = 0.2;

pub fn proximity_at(d: f64) -> f64 {
    if d < 2.0 {
        1.0
    } else if d < 5.0 {
        0.8
    } else if d < 9.0 {
        0.5
    } else if d <= 12.0 {
        0.25
    } else {
        0.0
    }
}
pub fn ends_activity(e: &Event) -> bool {
    matches!(e, Event::Arrived { .. } | Event::Stopped { .. } | Event::WaitEnded { .. })
}
/// Wakes whatever the shield.
pub fn guaranteed(e: &Event) -> bool {
    match e {
        Event::Health { state, .. } => state != "healthy",
        Event::Hunger { state, .. } | Event::Social { state, .. } | Event::Energy { state, .. } => CRITICAL_WORDS.contains(&state.as_str()),
        e => ends_activity(e),
    }
}
pub fn intensity_of(e: &Event) -> f64 {
    if guaranteed(e) {
        return 1.0;
    }
    match e {
        Event::Mood { state, was, .. } if !fell(was, state) => 0.0,
        Event::Health { .. } | Event::UsedTo { .. } => 0.0,
        Event::Feeling { feeling, no_worse, .. } if *no_worse || !lowers(feeling) => 0.0,
        Event::Hunger { .. } | Event::Social { .. } | Event::Energy { .. } | Event::Mood { .. } | Event::Feeling { .. } | Event::Spoiled { .. } => 0.5,
        Event::TimeOfDay { .. } => 0.25,
        Event::InView { .. } | Event::ThingChanged { .. } => 0.4,
        Event::OutOfView { .. } => 0.1,
        _ => 0.3,
    }
}
/// `familiarity`: how well the viewer knows a player, 0 to 1.
pub fn base_score(e: &Event, viewer: &Player, familiarity: &dyn Fn(&str) -> f64, world: &World) -> f64 {
    let intensity = intensity_of(e);
    let of = |id: &str| world.players.iter().find(|p| p.id == id);
    let (other, cells) = match e {
        Event::ActivityChanged { other, at, .. } => (Some(other), at.cells),
        Event::InView { other, distance, .. } => (Some(other), *distance),
        Event::OutOfView { other, .. } => (Some(other), of(other).map_or(f64::INFINITY, |p| distance(viewer.position, p.position))),
        Event::ThingChanged { at, .. } => (None, at.cells),
        _ => return intensity,
    };
    let proximity = if matches!(e, Event::OutOfView { .. }) { 0.0 } else { proximity_at(cells) };
    let mut relevance: f64 = 0.3;
    if let Some(c) = viewer.commitment.as_ref().filter(|c| c.kind == Doing::Wait) {
        let waited_for = match (&c.condition, e) {
            (Some(Condition::Free { player_id, .. }), _) => other == Some(player_id),
            (Some(Condition::Berries { thing_id }), Event::ThingChanged { thing_id: id, .. }) => id == thing_id,
            (Some(Condition::Wheat), Event::ThingChanged { change, crop, .. }) => change == "ripe" && crop.as_deref().is_none_or(|c| c == "wheat"),
            (Some(Condition::Someone { .. }), Event::InView { .. }) => true,
            _ => false,
        };
        if waited_for {
            relevance = relevance.max(0.9);
        }
    }
    let by_need = |level: u8| if level >= 2 { 0.9 } else if level == 1 { 0.7 } else { 0.0 };
    if matches!(e, Event::ThingChanged { change, .. } if change != "ripe") {
        relevance = relevance.max(by_need(viewer.hunger.level()));
    }
    if matches!(e, Event::InView { .. }) {
        relevance = relevance.max(by_need(viewer.social.level()));
    }
    if let Some(other) = other {
        relevance = relevance.max(familiarity(other));
    }
    intensity * relevance * proximity
}

/// What someone has got used to, and how new it still is.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Habit {
    pub novelty: f64,
    pub at: f64,
    pub content: String,
}
pub struct Stimulus {
    pub key: String,
    content: String,
    half_life: f64,
}
impl Stimulus {
    /// How new it is now, and what is left of that once it is told.
    pub fn wears(&self, was: Option<&Habit>, now: f64) -> (f64, Habit) {
        let novelty = match was {
            Some(h) if h.content == self.content => 1.0 - (1.0 - h.novelty) * 0.5f64.powf((now - h.at).max(0.0) / self.half_life),
            _ => 1.0,
        };
        (novelty, Habit { novelty: (novelty * 0.5).max(0.1), at: now, content: self.content.clone() })
    }
}
/// What counts as the same news again; none: it never wears down.
pub fn stimulus_of(e: &Event) -> Option<Stimulus> {
    let (key, content, half_life) = match e {
        Event::InView { other, status, movement, .. } => {
            let moves = match movement {
                Movement::Standing => "standing",
                Movement::Walking { relative, .. } => relative,
            };
            (format!("inView:{other}"), format!("{status}||{moves}|"), PEOPLE)
        }
        Event::OutOfView { other, .. } => (format!("outOfView:{other}"), String::new(), PEOPLE),
        Event::ActivityChanged { other, activity, heading, .. } => (format!("activity:{other}"), format!("{activity}|{}", heading.as_deref().unwrap_or("")), PEOPLE),
        Event::ThingChanged { thing_id, change, .. } => (format!("thing:{thing_id}"), change.clone(), THINGS),
        Event::Seen { thing_id, .. } => (format!("seen:{thing_id}"), String::new(), THINGS),
        _ => return None,
    };
    Some(Stimulus { key, content, half_life })
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Reason {
    pub weight: f64,
    pub clock: f64,
}
pub fn familiarity_of(reasons: &[Reason], clock: f64) -> f64 {
    1.0 - reasons.iter().fold(1.0, |missing, r| missing * (1.0 - r.weight * 0.5f64.powf((clock - r.clock).max(0.0) / PEOPLE)))
}
