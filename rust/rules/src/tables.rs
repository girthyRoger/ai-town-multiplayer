//! The game's tables and texts, written out of the TypeScript by rust/reference/prepare.ts.
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::LazyLock;

#[derive(Deserialize)]
pub struct Kind {
    pub height: f64,
    pub name: String,
    /// As it is told when it comes into view.
    pub seen: String,
    pub notable: bool,
    pub ahead: bool,
    #[serde(default)]
    pub size: Option<[i32; 2]>,
    #[serde(default)]
    pub called: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Goods {
    pub limit: i64,
    #[serde(default)]
    pub keeps_ms: Option<f64>,
    #[serde(default)]
    pub keeps_outdoors_ms: Option<f64>,
    pub food: bool,
    told: Vec<String>,
}
impl Goods {
    pub fn told(&self, count: i64) -> &str {
        &self.told[count as usize - 1]
    }
}
#[derive(Deserialize)]
pub struct Made {
    pub makes: String,
    pub takes: Vec<String>,
    pub count: i64,
    #[serde(default)]
    pub needs: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Feeling {
    pub kind: String,
    pub cause: String,
    pub starts: String,
    pub strength: f64,
    #[serde(default)]
    pub living: bool,
    #[serde(default)]
    pub treat: bool,
    #[serde(default)]
    pub lasts_ms: Option<f64>,
    #[serde(default, rename = "while")]
    pub held_while: Option<String>,
}
#[derive(Deserialize)]
pub struct Effect {
    pub kind: String,
    pub text: Option<String>,
}
#[derive(Deserialize)]
pub struct Tables {
    pub contract: String,
    pub kinds: HashMap<String, Kind>,
    pub stacks: HashMap<String, Goods>,
    pub buys: serde_json::Value,
    pub bought: Vec<String>,
    pub workbench: Vec<Made>,
    pub feelings: Vec<Feeling>,
    pub effects: Vec<Effect>,
}
pub static TABLES: LazyLock<Tables> = LazyLock::new(|| serde_json::from_str(include_str!("../data/tables.json")).expect("the tables are as prepared"));

pub fn feeling(kind: &str) -> &'static Feeling {
    TABLES.feelings.iter().find(|f| f.kind == kind).expect("a kind of feeling")
}
pub fn height_of(kind: &str) -> f64 {
    TABLES.kinds.get(kind).map_or(1.0, |k| k.height)
}
/// The kind as a player reads it.
pub fn kind_name(kind: &str) -> &str {
    TABLES.kinds.get(kind).map_or(kind, |k| &k.name)
}
pub fn is_notable(kind: &str) -> bool {
    TABLES.kinds.get(kind).is_some_and(|k| k.notable)
}
