//! What the town is made of, as it is saved (the world document of the TypeScript, aiTown/world.ts).
use crate::geo::{Path, Point, Vector};
use crate::mood::Mood;
use crate::needs::{Clock, Meter};
use crate::soil::Owner;
use serde::{Deserialize, Serialize};
use serde_json::{Map as Json, Value};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Walk {
    NeedsPath,
    Waiting { until: f64 },
    Moving {
        path: Path,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        beyond: Option<f64>,
    },
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pathfinding {
    pub destination: Point,
    pub started: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_progress: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub left: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub way_round: Option<f64>,
    pub state: Walk,
}
impl Pathfinding {
    pub fn path(&self) -> Option<&Path> {
        match &self.state {
            Walk::Moving { path, .. } => Some(path),
            _ => None,
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LastStop {
    pub reason: String,
    pub destination: Point,
    pub at: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Condition {
    Someone { seen: Vec<String> },
    #[serde(rename_all = "camelCase")]
    Free { player_id: String, name: String },
    #[serde(rename_all = "camelCase")]
    Berries { thing_id: String },
    Wheat,
    Hungry,
    Lonely,
    Tired,
    While,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Doing {
    Walk,
    Wait,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Commitment {
    pub kind: Doing,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub because: Option<String>,
    pub since: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub until: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<Condition>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Goods {
    pub kind: String,
    pub count: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub age: Option<f64>,
}
/// What went out of someone's view a moment ago (aiTown/lately.ts).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Lately {
    pub what: String,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cells: Option<Vec<[i32; 2]>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area: Option<String>,
    pub at: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Player {
    pub id: String,
    pub human: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pathfinding: Option<Pathfinding>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_stop: Option<LastStop>,
    pub hunger: Meter,
    pub social: Meter,
    pub energy: Meter,
    pub health: Meter,
    pub mood: Mood,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inside: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub commitment: Option<Commitment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub carrying: Option<Goods>,
    #[serde(default)]
    pub coins: i64,
    #[serde(default)]
    pub good_time: f64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub lately: Vec<Lately>,
    pub last_input: f64,
    pub position: Point,
    pub facing: Vector,
    pub speed: f64,
    /// What the slice keeps and does nothing with.
    #[serde(flatten)]
    pub more: Json<String, Value>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Stack {
    pub id: String,
    pub x: i32,
    pub y: i32,
    pub kind: String,
    pub count: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub age: Option<f64>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThingState {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub berries: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bare_for: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mined_for: Option<f64>,
    #[serde(flatten)]
    pub more: Json<String, Value>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chapter {
    pub id: f64,
    pub first_day: f64,
    pub days: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub score: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct World {
    pub players: Vec<Player>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub things: Vec<ThingState>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub stacks: Vec<Stack>,
    pub chapter: Chapter,
    pub clock: Clock,
    #[serde(flatten)]
    pub more: Json<String, Value>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Placed {
    pub id: String,
    pub kind: String,
    pub x: i32,
    pub y: i32,
    pub idle_for: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner: Option<Owner>,
}
impl Player {
    pub fn is_inside(&self) -> bool {
        self.inside.is_some()
    }
    pub fn sees(&self, other: &Player) -> bool {
        self.inside == other.inside && crate::geo::distance(self.position, other.position) <= crate::map::PLAYER_RANGE
    }
    pub fn hands_reach(&self, other: &Player) -> bool {
        self.inside == other.inside && crate::map::reaches(self.position, &crate::geo::cell_of(other.position))
    }
}
impl World {
    pub fn berries(&self, thing: &str) -> f64 {
        self.things.iter().find(|t| t.id == thing).and_then(|t| t.berries).unwrap_or(50.0).min(50.0)
    }
    pub fn is_mined(&self, thing: &str) -> bool {
        self.things.iter().any(|t| t.id == thing && t.mined_for.is_some())
    }
}
