//! The commands of the slice as a CLI sends them (convex/town.ts): each is answered at once, by the town as last saved,
//! and what it changes waits for the engine.
use crate::engine::{Asked, Input};
use crate::events::{wait_text, ListenArgs, LEASE_MS};
use crate::geo::*;
use crate::look::{doing_now, look, needs_now, standing_now, Doings};
use crate::map::PLAYER_RANGE;
use crate::model::*;
use crate::salience::*;
use crate::tables::TABLES;
use crate::town::{name_of, Town};
use crate::walk::walk_target;
use serde::Deserialize;
use serde_json::{json, Value};

const MAX_BECAUSE: usize = 120;
/// Told to who asked, in words.
pub type Answer = Result<Value, String>;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[derive(Default)]
pub struct MoveArgs {
    pub x: f64,
    pub y: f64,
    pub because: Option<String>,
}
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct WaitArgs {
    pub until: String,
    pub name: Option<String>,
    pub because: Option<String>,
}
fn reason_of(because: Option<&String>) -> Result<Option<String>, String> {
    let Some(t) = because.map(|b| b.trim()).filter(|t| !t.is_empty()) else { return Ok(None) };
    if t.encode_utf16().count() > MAX_BECAUSE {
        return Err(format!("A reason (--because) can be at most {MAX_BECAUSE} characters."));
    }
    Ok(Some(t.to_string()))
}
fn with_reason(mut answer: Value, because: Option<String>) -> Value {
    if let Some(b) = because {
        answer["because"] = b.into();
    }
    answer
}

impl Town {
    /// Any command of the slice by its name; none: it is not one.
    pub fn call(&mut self, character: &str, name: &str, args: &Value, now: f64) -> Option<Answer> {
        fn read<T: serde::de::DeserializeOwned>(args: &Value) -> Result<T, String> {
            T::deserialize(args).map_err(|e| format!("Invalid arguments: {e}"))
        }
        Some(match name {
            "look" => Ok(look(self, character, now)),
            "listen" => read(args).map(|a| self.listen(character, &a, now)),
            "news" => Ok(self.news.of.get(character).map_or(Value::Null, |n| n.latest(&self.id))),
            "move" => read(args).and_then(|a| self.walk(character, &a, now)),
            "stop" => self.stop(character, now),
            "wait" => read(args).and_then(|a| self.wait(character, &a, now)),
            _ => return None,
        })
    }
    fn me(&self, character: &str) -> Result<&Player, String> {
        self.player_of(character).ok_or_else(|| "You are not in the town. Join it first: town join".to_string())
    }
    fn send(&mut self, player: String, what: Asked, now: f64) {
        self.inputs.push(Input { received: now, player, what });
    }

    fn walk(&mut self, character: &str, args: &MoveArgs, now: f64) -> Answer {
        let because = reason_of(args.because.as_ref())?;
        let me = self.me(character)?;
        let (x, y) = (args.x, args.y);
        if x.fract() != 0.0 || y.fract() != 0.0 {
            return Err("Coordinates must be whole numbers".into());
        }
        let map = &self.map;
        let requested = [x as i32, y as i32];
        let there = map.area_at(requested[0], requested[1]);
        let others: Vec<Point> = self.saved.world.players.iter().filter(|p| p.id != me.id).map(|p| p.position).collect();
        // The two numbers the other way round, if that is somewhere to go.
        let meant = || {
            let swapped = [requested[1], requested[0]];
            let within = !me.is_inside() && x != y && swapped[0] >= 0 && swapped[0] < map.town_width && swapped[1] >= 0 && swapped[1] < map.height;
            let is = within
                && (walk_target(map, me.position, swapped, &others).is_some_and(|t| t.1)
                    || map.places.iter().any(|p| p.cells.contains(&swapped))
                    || map.things.iter().any(|t| t.cells.contains(&swapped)));
            is.then(|| format!("Did you mean ({}, {})? Cells are written (x, y); a shape's rows are y.", swapped[0], swapped[1]))
        };
        if !map.has(requested[0], requested[1]) || (there.is_none() && requested[0] >= map.town_width) {
            let hint = meant().map_or(String::new(), |h| format!(". {h}"));
            return Err(format!("({x}, {y}) is outside the map ({}x{}){hint}", map.town_width, map.height));
        }
        if there.map(|a| &a.id) != me.inside.as_ref() {
            return Err(match (&me.inside, there) {
                (None, Some(a)) => format!("({x}, {y}) is inside {}. Its door leads in: town move door, then town door.", a.name),
                _ => format!("({x}, {y}) is outside this room. The door leads out: town move door, then town door."),
            });
        }
        let (destination, reachable) = walk_target(map, me.position, requested, &others).unwrap_or((requested, true));
        let mut answer = json!({ "requested": cell_pt(&requested), "destination": cell_pt(&destination), "reachable": reachable });
        if let Some(hint) = (!reachable).then(meant).flatten() {
            answer["hint"] = hint.into();
        }
        let label = format!("({}, {})", destination[0], destination[1]);
        self.send(me.id.clone(), Asked::Walk { destination: cell_pt(&destination), label, because }, now);
        Ok(answer)
    }

    fn stop(&mut self, character: &str, now: f64) -> Answer {
        let id = self.me(character)?.id.clone();
        self.send(id, Asked::Stop, now);
        Ok(Value::Null)
    }

    fn wait(&mut self, character: &str, args: &WaitArgs, now: f64) -> Answer {
        let because = reason_of(args.because.as_ref())?;
        let me = self.me(character)?;
        let visible = |p: &&Player| p.id != me.id && me.sees(p);
        let players = &self.saved.world.players;
        let already = |is: bool, condition| if is { Err(format!("You're already {}.", args.until)) } else { Ok(condition) };
        let condition = match args.until.as_str() {
            "someone" => Condition::Someone { seen: players.iter().filter(visible).map(|p| p.id.clone()).collect() },
            "free" => {
                let asked = args.name.as_deref().unwrap_or("").trim();
                if asked.is_empty() {
                    return Err("Wait until who is free? town wait until <name> is free".into());
                }
                let is = |p: &&Player| name_of(&self.names, &p.id).to_lowercase() == asked.to_lowercase();
                let Some(them) = players.iter().filter(|p| p.id != me.id).find(is) else {
                    return Err(if is(&me) { "You can't wait for yourself.".into() } else { format!("There's nobody called {asked} in the town.") });
                };
                let name = name_of(&self.names, &them.id);
                if visible(&them) {
                    return Err(format!("{name} is free now. town invite {name}"));
                }
                Condition::Free { player_id: them.id.clone(), name }
            }
            "berries" => {
                let bare = |t: &&crate::map::Thing| t.kind == "berry bush" && self.saved.world.berries(&t.id) <= 0.0 && t.seen(me.position, me.inside.as_deref());
                let far = |t: &crate::map::Thing| crate::map::nearest_cell(&t.cells, me.position).1;
                let Some(bush) = self.map.things.iter().filter(bare).min_by(|a, b| far(a).total_cmp(&far(b))) else {
                    return Err("No bare berry bush is in view to wait for.".into());
                };
                Condition::Berries { thing_id: bush.id.clone() }
            }
            "hungry" => already(me.hunger.level() >= 1, Condition::Hungry)?,
            "lonely" => already(me.social.level() >= 1, Condition::Lonely)?,
            "tired" => already(me.energy.level() >= 1, Condition::Tired)?,
            "while" => Condition::While,
            _ => return Err("Invalid arguments: until".into()),
        };
        let answer = json!({ "waiting": wait_text(&condition) });
        let id = me.id.clone();
        self.send(id, Asked::Wait { condition, because: because.clone() }, now);
        Ok(with_reason(answer, because))
    }

    /// Keeps a listener's hold while its CLI is subscribed to its news (convex/news.ts, `keep`).
    pub fn keep(&mut self, character: &str, listener: &str, now: f64) {
        let Some(lease) = self.news.of.get_mut(character).and_then(|n| n.lease.as_mut()) else { return };
        if lease.listener == listener {
            if lease.expires != 0.0 && lease.expires - now < LEASE_MS / 2.0 {
                lease.expires = now + LEASE_MS;
            }
        } else if let Some(paused) = lease.paused.as_mut().filter(|p| p.listener == listener && now - p.seen > LEASE_MS / 2.0) {
            paused.seen = now;
        }
    }

    pub fn listen(&mut self, character: &str, args: &ListenArgs, now: f64) -> Value {
        let me = self.saved.world.players.iter().find(|p| p.human == character);
        let doing = me.filter(|_| args.observe).map(|p| doing_now(self, p));
        let shield = doing.as_ref().map(|d| match d.kind {
            Doings::Nothing => SHIELD_NOTHING,
            Doings::Waiting => SHIELD_WAITING,
            Doings::Walking => SHIELD_WALKING,
        });
        let args = ListenArgs { after: args.after.filter(|_| args.after_world.as_ref() == Some(&self.id)), ..args.clone() };
        let names = &self.names;
        let news = self.news.of.entry(character.to_string()).or_default();
        let mut result = news.listen(&args, me.map(|m| m.id.as_str()), shield, now, &|id| name_of(names, id));
        if let Some(me) = me {
            result.insert("you".into(), json!({ "where": cell_text(me.position) }));
            if let Some(wake) = result.get_mut("wake") {
                wake["needs"] = needs_now(me);
                wake["standing"] = standing_now(me, &self.saved.world);
                if doing.is_some_and(|d| d.kind == Doings::Nothing) {
                    wake["commitments"] = json!({ "open": 0, "shown": [], "trust": "untrusted" });
                }
                let kinds = effect_kinds(&self.saved, &self.map, me);
                let due = news.effects_due(kinds, now);
                wake["effects"] = due.iter().filter_map(|k| TABLES.effects.iter().find(|e| e.kind == *k)?.text.as_deref()).collect();
            }
        }
        result.insert("worldId".into(), self.id.clone().into());
        result.insert("inWorld".into(), me.is_some().into());
        Value::Object(result)
    }
}

/// The kinds in view that have something to tell of what they do.
fn effect_kinds(saved: &crate::town::Saved, map: &crate::map::Map, me: &Player) -> Vec<&'static str> {
    let (at, inside) = (me.position, me.inside.as_deref());
    let stack = |kind: &str| saved.world.stacks.iter().any(|s| s.kind == kind && s.area.as_deref() == inside && distance(at, pt(s.x as f64, s.y as f64)) <= crate::map::sight_range(crate::tables::height_of(kind), 1));
    let mut seen: Vec<&str> = vec![];
    for t in &map.things {
        if !seen.contains(&t.kind.as_str()) && t.seen(at, inside) {
            seen.push(&t.kind);
        }
    }
    let is = |kind: &str| match kind {
        "person" => saved.world.players.iter().any(|p| p.id != me.id && p.inside == me.inside && distance(at, p.position) <= PLAYER_RANGE),
        "tilled soil" => saved.soil.in_view(at, me.is_inside()).next().is_some(),
        "water" => map.water_in_view(at, me.is_inside()).is_some(),
        kind => seen.contains(&kind) || stack(kind),
    };
    TABLES.effects.iter().map(|e| e.kind.as_str()).filter(|k| is(k)).collect()
}
