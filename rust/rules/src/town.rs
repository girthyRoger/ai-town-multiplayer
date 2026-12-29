//! A town as it is kept in memory: the one that goes on, the one as last saved, which is what players see, and everyone's news.
use crate::dice::Dice;
use crate::engine::{Engine, Input};
use crate::events::{Event, Lease, News, Newsroom, Row};
use crate::map::Map;
use crate::model::{Doing, Placed, Player, World};
use crate::perceive::comings_and_goings;
use crate::salience::{Habit, Reason};
use crate::soil::{Plot, Soil};
use serde::Deserialize;
use serde_json::{Map as Json, Value};
use std::collections::HashMap;
use std::sync::Arc;

#[derive(Clone, Deserialize)]
pub struct Named {
    pub name: String,
    pub description: String,
}
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub character_id: String,
    pub access_hash: String,
    pub access_expires: f64,
}
#[derive(Clone, Deserialize)]
pub struct Character {
    pub id: String,
    pub name: String,
}
/// What was last saved: what `look` and the commands go by.
#[derive(Clone)]
pub struct Saved {
    pub world: World,
    pub soil: Soil,
    pub placed: Vec<Placed>,
}
pub struct Town {
    pub id: String,
    pub engine: Engine,
    pub saved: Saved,
    pub map: Arc<Map>,
    pub names: HashMap<String, Named>,
    pub characters: HashMap<String, Character>,
    pub sessions: HashMap<String, Session>,
    pub news: Newsroom,
    /// Commands that the engine has not taken yet.
    pub inputs: Vec<Input>,
}

/// The file that rust/reference/prepare.ts makes of an export.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct File {
    map: Map,
    world: Json<String, Value>,
    placed: Vec<Placed>,
    states: Vec<Value>,
    soil: Vec<Plot>,
    characters: Vec<Character>,
    sessions: Vec<Session>,
    names: Vec<Value>,
    game_events: Vec<Value>,
    player_events: Vec<Value>,
    habituation: Vec<Value>,
    listeners: Vec<Value>,
    familiarity: Vec<Value>,
    town_clocks: Vec<Value>,
    wake_log: Vec<Value>,
    activity_log: Vec<Value>,
}
type Loaded<T> = Result<T, serde_json::Error>;
fn text(v: &Value, key: &str) -> String {
    v[key].as_str().unwrap_or("").to_string()
}

impl Town {
    /// `now`: the engine goes on from here; the time it stood still never counts.
    pub fn load(json: &str, now: f64, dice: Dice) -> Loaded<Town> {
        let mut file: File = serde_json::from_str(json)?;
        let id = file.world.remove("_id").and_then(|v| v.as_str().map(String::from)).unwrap_or_default();
        file.world.remove("_creationTime");
        let mut world: World = serde_json::from_value(Value::Object(file.world))?;
        for s in file.states {
            world.things.push(serde_json::from_value(s)?);
        }
        let map = Arc::new(file.map.ready());
        let soil = Soil::new(file.soil);
        let mut news = Newsroom::default();
        for c in &file.characters {
            news.of.insert(c.id.clone(), News::default());
        }
        let events: HashMap<String, (f64, Arc<Event>)> = (file.game_events.iter())
            .map(|e| Ok((text(e, "_id"), (e["at"].as_f64().unwrap_or(0.0), Arc::new(serde_json::from_value(e["data"].clone())?)))))
            .collect::<Loaded<_>>()?;
        for r in &file.player_events {
            let of = news.of.entry(text(r, "player")).or_default();
            let (at, event) = events.get(&text(r, "event")).cloned().unwrap_or((0.0, Arc::new(Event::Unknown)));
            of.rows.push_back(Row { seq: r["seq"].as_u64().unwrap_or(0), at, event, score: r["score"]["base"].as_f64(), novelty: r["novelty"].as_f64(), delivered_at: r["deliveredAt"].as_f64(), woke: r["woke"] == true });
        }
        for of in news.of.values_mut() {
            of.rows.make_contiguous().sort_by_key(|r| r.seq);
        }
        for h in file.habituation {
            news.of.entry(text(&h, "player")).or_default().habits.insert(text(&h, "stimulus"), serde_json::from_value::<Habit>(h)?);
        }
        for l in file.listeners {
            let who = text(&l, "player");
            news.of.entry(who).or_default().lease = Some(serde_json::from_value::<Lease>(l)?);
        }
        for f in file.familiarity {
            let reasons: Vec<Reason> = serde_json::from_value(f["reasons"].clone())?;
            news.of.entry(text(&f, "player")).or_default().known.insert(text(&f, "key"), reasons);
        }
        for c in file.town_clocks {
            let of = news.of.entry(text(&c, "player")).or_default();
            (of.banked, of.in_town_since) = (c["banked"].as_f64().unwrap_or(0.0), c["since"].as_f64());
        }
        for w in file.wake_log.iter().filter(|w| w["kind"] == "wake") {
            let of = news.of.entry(text(w, "player")).or_default();
            of.last_wake = w["at"].as_f64().map(|at| of.last_wake.map_or(at, |l| l.max(at))).or(of.last_wake);
        }
        for a in file.activity_log {
            news.of.entry(text(&a, "player")).or_default().activity_at = a["at"].as_f64().unwrap_or(0.0);
        }
        let mut names = HashMap::new();
        for n in file.names {
            names.insert(text(&n, "playerId"), serde_json::from_value::<Named>(n)?);
        }
        let mut town = Town {
            id,
            engine: Engine::new(world.clone(), soil.clone(), vec![], map.clone(), now, Dice::new(0)),
            saved: Saved { world, soil, placed: file.placed },
            map,
            names,
            characters: file.characters.into_iter().map(|c| (c.id.clone(), c)).collect(),
            sessions: file.sessions.into_iter().map(|s| (s.access_hash.clone(), s)).collect(),
            news,
            inputs: vec![],
        };
        town.go_on(town.saved.clone(), now, dice);
        Ok(town)
    }
    /// The engine starts from a town as it was saved.
    pub fn go_on(&mut self, saved: Saved, now: f64, dice: Dice) {
        self.engine = Engine::new(saved.world.clone(), saved.soil.clone(), saved.placed.clone(), self.map.clone(), now, dice);
        self.saved = saved;
    }

    /// The town goes on to `now`, and is seen as it is then.
    pub fn step(&mut self, now: f64) {
        let (mut events, taken) = self.engine.step(now, &self.inputs);
        self.inputs.drain(..taken);
        let world = &self.engine.world;
        events.append(&mut comings_and_goings(&self.saved.world, world));
        let names = &self.names;
        self.news.append(events, world, now, &|id| name_of(names, id));
        for (was, is) in self.saved.world.players.iter().zip(&world.players) {
            if doing_kind(was) != doing_kind(is) {
                self.news.of.entry(is.human.clone()).or_default().activity_at = now;
            }
        }
        self.saved = Saved { world: world.clone(), soil: self.engine.soil.clone(), placed: self.engine.placed.clone() };
    }
    pub fn player_of(&self, character: &str) -> Option<&Player> {
        self.saved.world.players.iter().find(|p| p.human == character)
    }
}
pub fn name_of(names: &HashMap<String, Named>, id: &str) -> String {
    names.get(id).map_or("someone", |n| &n.name).to_string()
}
/// walking, waiting or nothing: what a saved player does.
pub fn doing_kind(p: &Player) -> &'static str {
    if p.pathfinding.is_some() {
        "walking"
    } else if p.commitment.as_ref().is_some_and(|c| c.kind == Doing::Wait && c.condition.is_some()) {
        "waiting"
    } else {
        "nothing"
    }
}
