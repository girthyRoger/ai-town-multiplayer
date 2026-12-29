//! Saves the town to SQLite: what changed of it in one transaction after each step, so what is on disk is always a town
//! as it was at the end of one.
use rules::dice::Dice;
use rules::events::News;
use rules::soil::Soil;
use rules::town::{Saved, Town};
use rusqlite::{Connection, Result, params};
use std::collections::HashMap;

pub struct Saver {
    db: Connection,
    /// What is on disk, by its key.
    last: HashMap<String, String>,
}
type Loaded = std::result::Result<bool, Box<dyn std::error::Error>>;
const NEWS: &str = "news/";

impl Saver {
    pub fn open(path: &str) -> Result<Saver> {
        let db = Connection::open(path)?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        // Each step is on disk before the next, whatever becomes of the machine.
        db.pragma_update(None, "synchronous", "FULL")?;
        db.execute("CREATE TABLE IF NOT EXISTS parts (key TEXT PRIMARY KEY, json TEXT NOT NULL) WITHOUT ROWID", [])?;
        Ok(Saver { db, last: HashMap::new() })
    }
    /// Puts back what was saved; false: nothing was.
    pub fn load(&mut self, town: &mut Town, now: f64, dice: Dice) -> Loaded {
        let mut rows = self.db.prepare("SELECT key, json FROM parts")?;
        self.last = rows.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_>>()?;
        let (Some(world), Some(soil), Some(placed)) = (self.last.get("world"), self.last.get("soil"), self.last.get("placed")) else {
            return Ok(false);
        };
        let saved = Saved { world: serde_json::from_str(world)?, soil: Soil::new(serde_json::from_str(soil)?), placed: serde_json::from_str(placed)? };
        for (key, json) in &self.last {
            if let Some(who) = key.strip_prefix(NEWS) {
                town.news.of.insert(who.into(), serde_json::from_str::<News>(json)?);
            }
        }
        town.go_on(saved, now, dice);
        Ok(true)
    }
    /// The parts that are not on disk as they are now.
    pub fn changed(&self, town: &Town) -> Vec<(String, String)> {
        // Plain data with text for keys always is JSON.
        fn json(v: &impl serde::Serialize) -> String {
            serde_json::to_string(v).expect("the town is plain data")
        }
        let news = town.news.of.iter().map(|(who, news)| (format!("{NEWS}{who}"), json(news)));
        let parts = [("world", json(&town.saved.world)), ("soil", json(&town.saved.soil.plots)), ("placed", json(&town.saved.placed))];
        (parts.into_iter().map(|(k, v)| (k.to_string(), v)).chain(news)).filter(|(k, v)| self.last.get(k) != Some(v)).collect()
    }
    pub fn save(&mut self, parts: Vec<(String, String)>) -> Result<()> {
        let write = self.db.transaction()?;
        for (key, json) in &parts {
            write.prepare_cached("INSERT OR REPLACE INTO parts VALUES (?1, ?2)")?.execute(params![key, json])?;
        }
        write.commit()?;
        self.last.extend(parts);
        Ok(())
    }
}
