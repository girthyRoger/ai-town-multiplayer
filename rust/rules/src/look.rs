//! What a character sees and knows, for `town look` (convex/town.ts, vision.ts, things.ts, groundView.ts).
use crate::engine::Asked;
use crate::events::{wait_text, Lease};
use crate::geo::*;
use crate::ground::{is_near, open_patches, water_and_trees};
use crate::map::{nearest_cell, reaches, within_reach, Map, Place, Thing, PLAYER_RANGE};
use crate::model::*;
use crate::mood::capital;
use crate::needs::*;
use crate::perceive::movement_of;
use crate::soil::{Field, Owner, Soil, State, CROPS, WORDS};
use crate::tables::{kind_name, TABLES};
use crate::town::{Saved, Town};
use serde_json::{json, Map as Json, Value};

#[derive(Clone, Copy, PartialEq)]
pub enum Doings {
    Nothing,
    Waiting,
    Walking,
}
pub struct DoingNow {
    pub kind: Doings,
    text: String,
    because: Option<String>,
}
/// What they do; a command that the engine has not taken yet counts.
pub fn doing_now(town: &Town, me: &Player) -> DoingNow {
    let is = |kind, text, because: Option<&String>| DoingNow { kind, text, because: because.cloned() };
    let walking = |label: Option<&String>, because| is(Doings::Walking, label.map_or("walking".into(), |l| format!("walking to {l}")), because);
    let waiting = |condition, because| is(Doings::Waiting, format!("waiting {}", wait_text(condition)), because);
    for input in town.inputs.iter().rev().filter(|i| i.player == me.id) {
        match &input.what {
            Asked::Walk { label, because, .. } => return walking(Some(label), because.as_ref()),
            Asked::Wait { condition, because } => return waiting(condition, because.as_ref()),
            Asked::Stop => {}
        }
    }
    let commitment = me.commitment.as_ref();
    if me.pathfinding.is_some() {
        let c = commitment.filter(|c| c.kind == Doing::Walk);
        return walking(c.and_then(|c| c.label.as_ref()), c.and_then(|c| c.because.as_ref()));
    }
    match commitment {
        Some(Commitment { kind: Doing::Wait, condition: Some(condition), because, .. }) => waiting(condition, because.as_ref()),
        _ => is(Doings::Nothing, "doing nothing".into(), None),
    }
}
pub fn needs_now(me: &Player) -> Value {
    json!({
        "hunger": Need::Hunger.word(&me.hunger),
        "health": HEALTH_WORDS[me.health.level() as usize],
        "social": Need::Social.word(&me.social),
        "energy": Need::Energy.word(&me.energy),
        "mood": me.mood.word(),
    })
}
/// What counts in the chapter running, and its day.
pub fn standing_now(me: &Player, world: &World) -> Value {
    let days = ((me.good_time + 0.01) / DAY_MS).floor();
    let (day, of) = (world.clock.now().day - world.chapter.first_day + 1.0, world.chapter.days);
    let last = if day == of { ", the last" } else { "" };
    let mut chapter = json!({ "day": day, "days": of });
    if day == of {
        chapter["last"] = true.into();
    }
    json!({ "coins": me.coins, "goodDays": days, "chapter": chapter, "text": format!("Good days: {days}. Day {day} of {of}{last}. Coins: {}.", me.coins) })
}
fn round_pt(p: Point) -> Point {
    pt(round2(p.x), round2(p.y))
}
/// Goods as they are told: never their age, only whether they are fresh.
fn goods_told(kind: &str, count: i64, age: Option<f64>) -> Json<String, Value> {
    let mut told = Json::new();
    told.insert("kind".into(), kind.into());
    told.insert("count".into(), count.into());
    if let Some(def) = TABLES.stacks.get(kind) {
        told.insert("told".into(), def.told(count).into());
        if let Some(keeps) = def.keeps_ms {
            told.insert("freshness".into(), if age.unwrap_or(0.0) >= 0.75 * keeps { "stale" } else { "fresh" }.into());
        }
    }
    told
}
fn is_food(kind: &str) -> bool {
    TABLES.stacks.get(kind).is_some_and(|k| k.food)
}
/// How many more of a kind fit in someone's arms.
fn room_for(me: &Player, kind: &str) -> i64 {
    let limit = TABLES.stacks.get(kind).map_or(0, |k| k.limit);
    me.carrying.as_ref().map_or(limit, |c| if c.kind == kind { limit - c.count } else { 0 })
}
fn is_own(owner: Option<&Owner>, me: &Player) -> bool {
    owner.is_some_and(|o| o.character == me.human)
}
fn whose(owner: &Owner, me: &Player, what: &str) -> String {
    if owner.character == me.human { format!("your {what}") } else { format!("{}'s {what}", owner.name) }
}

/// Something in view as it is told, and how it is put in order.
struct InView {
    distance: f64,
    order: String,
    told: Json<String, Value>,
}
fn in_order(mut found: Vec<InView>) -> Vec<Value> {
    found.sort_by(|a, b| a.distance.total_cmp(&b.distance).then_with(|| locale_cmp(&a.order, &b.order)));
    found.into_iter().map(|f| Value::Object(f.told)).collect()
}
fn object(v: Value) -> Json<String, Value> {
    match v {
        Value::Object(o) => o,
        _ => unreachable!("it is made as one"),
    }
}

fn players_told(town: &Town, me: &Player) -> Vec<Value> {
    let news = town.news.of.get(&me.human);
    let seen = town.saved.world.players.iter().filter(|p| p.id != me.id && me.sees(p));
    in_order(
        seen.map(|p| {
            let named = town.names.get(&p.id);
            let name = named.map_or("someone", |n| &n.name);
            let near = me.hands_reach(p);
            let mut told = object(json!({
                "playerId": p.id,
                "name": name,
                "kind": "player",
                "controlledBy": "player",
                "description": named.map_or("", |n| &n.description),
                "position": round_pt(p.position),
                "status": "free",
                "movement": movement_of(p, me.position),
                "where": cell_text(round_pt(p.position)),
                "actions": if near { vec!["invite", "trade", "hire"] } else { vec!["invite"] },
            }));
            if near {
                told.insert("inReach".into(), true.into());
            }
            if let Some(c) = &p.carrying {
                told.insert("carrying".into(), Value::Object(goods_told(&c.kind, c.count, c.age)));
            }
            if let Some(here) = news.and_then(|n| n.habits.get(&format!("here:{}", p.id))) {
                told.insert("hereSince".into(), here.at.into());
            }
            InView { distance: round2(distance(me.position, p.position)), order: name.to_string(), told }
        })
        .collect(),
    )
}

/// Where a place is: of ground that runs on, what is as near as a person is seen, or else the nearest cell of it.
fn place_where(p: &Place, from: Point) -> (String, bool) {
    if p.class_id.starts_with("structure.") {
        return (where_text(&p.cells), false);
    }
    let near: Vec<Cell> = p.cells.iter().filter(|c| is_near(from, c)).copied().collect();
    if near.is_empty() { (cell_text(cell_pt(&nearest_cell(&p.cells, from).0)), true) } else { (where_text(&near), false) }
}
fn places_told(map: &Map, me: &Player) -> Vec<Value> {
    if me.is_inside() {
        return vec![];
    }
    let from = me.position;
    let stop = |i: usize| json!({ "id": map.places[i].id, "name": map.places[i].name, "where": place_where(&map.places[i], from).0 });
    let told = |(i, p): (usize, &Place)| {
        let d = nearest_cell(&p.cells, from).1;
        if d > p.range() {
            return None;
        }
        let (place, far) = place_where(p, from);
        let mut told = object(json!({
            "id": p.id, "name": p.name, "kind": p.kind, "classId": p.class_id, "description": p.description,
            "height": p.height, "cells": p.cells.len(), "range": round2(p.range()), "where": place,
        }));
        if far {
            told.insert("far".into(), true.into());
        }
        if p.cells.iter().any(|c| reaches(from, c)) {
            told.insert("inReach".into(), true.into());
        }
        if let Some(route) = map.route(i, from) {
            let ways: Vec<Value> = (route.ways.iter())
                .map(|w| {
                    let mut way = json!({ "direction": w.direction, "length": w.length, "past": w.past.iter().map(|i| stop(*i)).collect::<Vec<_>>(), "to": w.to.map(stop) });
                    if let Some(edge) = w.edge {
                        way["edge"] = edge.into();
                    }
                    way
                })
                .collect();
            told.insert("route".into(), json!({ "onRoad": route.on_road, "from": cell_pt(&route.from), "ways": ways }));
        }
        Some(InView { distance: round2(d), order: p.name.clone(), told })
    };
    in_order(map.places.iter().enumerate().filter_map(told).collect())
}

const WAITING: &str = "waiting for water";
/// "potatoes", "wheat"
fn some(crop: &str) -> &str {
    TABLES.stacks.get(crop).map_or(crop, |k| k.told(2).trim_start_matches("2 "))
}
struct Part<'a> {
    what: &'a str,
    crop: Option<&'a str>,
    by: Option<&'a str>,
    cells: Vec<Cell>,
}
/// What grows where in a field.
fn field_parts<'a>(soil: &'a Soil, field: &Field, me: &Player) -> Vec<Part<'a>> {
    let mut parts: Vec<Part> = vec![];
    for i in &field.plots {
        let plot = &soil.plots[*i];
        let what = if plot.cell.waits() { WAITING } else { plot.cell.word() };
        let crop = plot.cell.crop();
        let by = match &plot.cell {
            State::Growing { by: Some(by), .. } => Some(if by.character == me.human { "you" } else { by.name.as_str() }),
            _ => None,
        };
        match parts.iter_mut().find(|p| p.what == what && p.crop == crop && p.by == by) {
            Some(p) => p.cells.push([plot.x, plot.y]),
            None => parts.push(Part { what, crop, by, cells: vec![[plot.x, plot.y]] }),
        }
    }
    parts.sort_by_key(|p| WORDS.iter().position(|w| *w == p.what).unwrap_or(WORDS.len()));
    parts
}
fn field_told(soil: &Soil, field: &Field, me: &Player) -> InView {
    let plots: Vec<_> = field.plots.iter().map(|i| &soil.plots[*i]).collect();
    let mine = is_own(field.owner.as_ref(), me);
    let parts = field_parts(soil, field, me);
    let watered = |p: &Part| p.by.map_or(String::new(), |by| format!(", watered by {by}"));
    let n = plots.len();
    let cells = if n == 1 { "1 cell".to_string() } else { format!("{n} cells") };
    let low = match plots.iter().filter(|p| p.cell.runs_low()).count() {
        0 => String::new(),
        n => format!(" {n} of the watered cells {} running low.", if n == 1 { "is" } else { "are" }),
    };
    let mut states = Json::new();
    for word in WORDS {
        let count = plots.iter().filter(|p| p.cell.word() == word).count();
        if count > 0 {
            states.insert(word.into(), count.into());
        }
    }
    let plots_told: Vec<Value> = (plots.iter())
        .map(|p| {
            let mut told = json!({ "x": p.x, "y": p.y, "state": p.cell.word() });
            if let Some(crop) = p.cell.crop() {
                told["crop"] = crop.into();
            }
            if p.cell.waits() {
                told["waiting"] = true.into();
            }
            if let Some(by) = p.cell.by() {
                told["wateredBy"] = if by.character == me.human { "you" } else { &by.name }.into();
            }
            told
        })
        .collect();
    let mut told = object(json!({
        "id": field.id,
        "kind": "tilled soil",
        "state": "tilled",
        "mine": mine,
        "tiles": n,
        "states": states,
        "actions": field_actions(soil, field, me),
        "cells": field.cells,
        "plots": plots_told,
        "name": field.owner.as_ref().map_or("a field that is nobody's".to_string(), |o| whose(o, me, "field")),
        "where": where_text(&field.cells),
    }));
    let mut put = |key: &str, value: Value| told.insert(key.into(), value);
    if let Some(o) = &field.owner {
        put("owner", o.name.clone().into());
    }
    let waiting = plots.iter().filter(|p| p.cell.waits()).count();
    if waiting > 0 {
        put("waiting", waiting.into());
    }
    if field.cells.iter().any(|c| reaches(me.position, c)) {
        put("inReach", true.into());
    }
    if mine {
        put("text", format!("{cells}.{low}").into());
        let text = |p: &Part| match p.crop {
            Some(crop) if matches!(p.what, WAITING | "turning gold" | "in flower") => format!("{} {}{}", some(crop), p.what, watered(p)),
            Some(crop) => format!("{} {}{}", p.what, some(crop), watered(p)),
            None => if p.what == "bare" { "bare soil" } else { "bare soil growing over" }.to_string(),
        };
        put("parts", parts.iter().map(|p| json!({ "text": text(p), "where": where_text(&p.cells) })).collect());
    } else {
        let mut crops: Vec<&str> = parts.iter().filter_map(|p| p.crop).collect();
        crops.sort();
        crops.dedup();
        let of = |p: &Part| p.crop.filter(|_| crops.len() > 1).map_or(String::new(), |c| format!(" of {}", some(c)));
        let all: Vec<String> = parts.iter().map(|p| format!("{}{} {}{}", p.cells.len(), of(p), p.what, watered(p))).collect();
        put("text", format!("{cells}: {}.{low}", all.join("; ")).into());
    }
    InView { distance: round2(nearest_cell(&field.cells, me.position).1), order: field.id.clone(), told }
}
/// What of the work on the soil could be begun at this field now.
fn field_actions(soil: &Soil, field: &Field, me: &Player) -> Vec<String> {
    let first = |is: &dyn Fn(&State) -> bool| {
        let i = soil.in_reach(me.position, me.is_inside()).into_iter().find(|i| is(&soil.plots[*i].cell) && soil.plots[*i].owner.as_ref().is_none_or(|o| o.character == me.human))?;
        field.plots.contains(&i).then_some(i)
    };
    let mut actions = vec![];
    if me.carrying.is_none() && first(&State::is_bare).is_some() {
        actions.extend(CROPS.map(|c| format!("plant {c}")));
    }
    if first(&|c| matches!(c, State::Ripe { crop } if room_for(me, crop) > 0)).is_some() {
        actions.push("harvest".into());
    }
    actions
}

/// What there is to tell of a thing itself, and what can be done with it now.
fn thing_told(t: &Thing, saved: &Saved, map: &Map, me: &Player) -> Option<(Json<String, Value>, Vec<String>)> {
    let near = t.in_reach(me.position);
    let owner = saved.placed.iter().find(|p| p.id == t.id).and_then(|p| p.owner.as_ref());
    let carried = me.carrying.as_ref().map(|c| c.kind.as_str());
    let when = |is: bool, action: &str| if is { vec![action.to_string()] } else { vec![] };
    let (told, actions) = match t.kind.as_str() {
        "berry bush" => {
            let berries = saved.world.berries(&t.id) > 0.0;
            let mut actions = when(berries, "eat berries");
            actions.extend(when(berries && near && room_for(me, "berries") > 0, "pick"));
            (json!({ "state": if berries { "berries" } else { "bare" } }), actions)
        }
        "board" => (json!({}), if near { vec!["read".into(), "notice".into()] } else { vec![] }),
        "fire pit" => (json!({ "state": "out", "holds": [] }), when(near && carried == Some("wood"), "put")),
        "fishing spot" => (json!({ "state": "free" }), when(near && room_for(me, "raw fish") > 0, "fish")),
        "tree" => (json!({ "state": "standing" }), when(near, "chop")),
        "copper rock" | "iron rock" if !saved.world.is_mined(&t.id) => (json!({ "state": "can be mined" }), vec![]),
        "door" => {
            let state = if t.area.is_some() { "out" } else { "in" };
            (json!({ "state": state, "leadsTo": map.area_name(t.leads.as_deref()) }), vec!["door".into()])
        }
        "stand" => {
            let told = if near { json!({ "buys": TABLES.buys }) } else { json!({}) };
            (told, when(near && carried.is_some_and(|c| TABLES.bought.iter().any(|b| b == c)), "sell"))
        }
        "straw bed" => {
            let owner = owner?;
            let mine = owner.character == me.human;
            let text = if mine { "Your straw bed.".to_string() } else { format!("{0}'s straw bed: only {0} sleeps on it.", capital(&owner.name)) };
            let mut actions = when(mine, "sleep");
            actions.extend(when(mine && near, "build lean-to"));
            actions.extend(when(mine && near, "take down"));
            (json!({ "state": "free", "text": text }), actions)
        }
        "workbench" => {
            let owner = owner?;
            let can = |m: &&crate::tables::Made| near && m.needs.is_none() && me.carrying.as_ref().is_some_and(|c| m.takes.contains(&c.kind) && c.count >= m.count);
            let mut actions: Vec<String> = TABLES.workbench.iter().filter(can).map(|m| format!("make {}", m.makes)).collect();
            actions.extend(when(near && owner.character == me.human, "take down"));
            (json!({ "text": format!("{}, for anyone to use.", capital(&whose(owner, me, "workbench"))) }), actions)
        }
        _ => return None,
    };
    let mut told = object(told);
    let name = match owner {
        Some(o) => whose(o, me, TABLES.kinds.get(&t.kind).and_then(|k| k.called.as_deref()).unwrap_or(&t.kind)),
        None => kind_name(&t.kind).to_string(),
    };
    if name != t.kind {
        told.insert("name".into(), name.into());
    }
    Some((told, actions))
}
fn things_told(town: &Town, me: &Player) -> Vec<Value> {
    let (map, saved, from, inside) = (&*town.map, &town.saved, me.position, me.inside.as_deref());
    let mut found: Vec<InView> = vec![];
    let mut add = |id: &str, kind: &str, cells: &[Cell], mut told: Json<String, Value>, actions: Vec<String>| {
        told.insert("id".into(), id.into());
        told.insert("kind".into(), kind.into());
        told.insert("actions".into(), actions.into());
        told.insert("cells".into(), json!(cells));
        told.insert("where".into(), where_text(cells).into());
        if within_reach(kind, cells, from) {
            told.insert("inReach".into(), true.into());
        }
        found.push(InView { distance: round2(nearest_cell(cells, from).1), order: id.into(), told });
    };
    // Trees stand all about: the nearest alone is told of, and within reach.
    let far = |t: &Thing| nearest_cell(&t.cells, from).1;
    let tree = map.things.iter().filter(|t| t.is_tree() && t.area.as_deref() == inside && t.in_reach(from)).min_by(|a, b| far(a).total_cmp(&far(b)).then_with(|| locale_cmp(&a.id, &b.id)));
    for t in map.things.iter().filter(|t| !t.is_tree() && t.seen(from, inside)).chain(tree) {
        if let Some((told, actions)) = thing_told(t, saved, map, me) {
            add(&t.id, &t.kind, &t.cells, told, actions);
        }
    }
    // Of the stacks of a kind in reach the nearest is the one that is picked up.
    let mut reach: Vec<&Stack> = saved.world.stacks.iter().filter(|s| s.area.as_deref() == inside && reaches(from, &[s.x, s.y])).collect();
    reach.sort_by(|a, b| hypot(a.x as f64 - from.x, a.y as f64 - from.y).total_cmp(&hypot(b.x as f64 - from.x, b.y as f64 - from.y)).then((a.y, a.x).cmp(&(b.y, b.x))));
    for s in &saved.world.stacks {
        let cell = [s.x, s.y];
        if s.area.as_deref() != inside || distance(from, cell_pt(&cell)) > crate::map::sight_range(crate::tables::height_of(&s.kind), 1) {
            continue;
        }
        let near = reach.iter().any(|r| r.id == s.id);
        let mut actions = vec![];
        if near && room_for(me, &s.kind) > 0 {
            actions.push("grab".to_string());
        }
        if near && is_food(&s.kind) {
            actions.push(format!("eat {}", s.kind));
        }
        let mut told = goods_told(&s.kind, s.count, s.age);
        told.insert("state".into(), "on the ground".into());
        add(&s.id, &s.kind, &[cell], told, actions);
    }
    if let Some(edge) = map.water_in_view(from, me.is_inside()) {
        let can = map.water_in_reach(from, me.is_inside()).is_some() && room_for(me, "water") > 0;
        add(&format!("water:{},{}", edge[0], edge[1]), "water", &[edge], Json::new(), if can { vec!["grab".into()] } else { vec![] });
    }
    found.extend(saved.soil.in_view(from, me.is_inside()).map(|f| field_told(&saved.soil, f, me)));
    in_order(found)
}
/// Their own, wherever they are.
fn mine_told(saved: &Saved, me: &Player) -> Vec<Value> {
    let fields = saved.soil.fields.iter().filter(|f| is_own(f.owner.as_ref(), me)).map(|f| json!({ "what": "your field", "where": where_text(&f.cells) }));
    let built = saved.placed.iter().filter(|p| is_own(p.owner.as_ref(), me)).map(|p| {
        let kind = TABLES.kinds.get(&p.kind);
        let [w, h] = kind.and_then(|k| k.size).unwrap_or([1, 1]);
        let cells: Vec<Cell> = (0..w * h).map(|i| [p.x + i % w, p.y + i / w]).collect();
        json!({ "what": format!("your {}", kind.and_then(|k| k.called.as_deref()).unwrap_or(&p.kind)), "where": where_text(&cells) })
    });
    fields.chain(built).collect()
}
fn me_told(town: &Town, me: &Player, lease: Option<&Lease>, now: f64) -> Json<String, Value> {
    let doing = doing_now(town, me);
    let mut told = object(json!({
        "playerId": me.id,
        "position": round_pt(me.position),
        "moving": me.pathfinding.is_some(),
        "coins": me.coins,
        "standing": standing_now(me, &town.saved.world),
        "doing": { "kind": match doing.kind { Doings::Nothing => "nothing", Doings::Waiting => "waiting", Doings::Walking => "walking" }, "text": doing.text },
        "needs": needs_now(me),
        "feelings": me.mood.view(),
        "usedTo": me.mood.used_view(),
        "trade": { "name": null, "text": "You have no trade yet." },
    }));
    if let Some(because) = doing.because {
        told["doing"]["because"] = because.into();
    }
    let mut put = |key: &str, value: Value| told.insert(key.into(), value);
    if let Some(walk) = &me.pathfinding {
        put("destination", json!(round_pt(walk.destination)));
    } else if let Some(stop) = &me.last_stop {
        put("lastStop", json!({ "reason": stop.reason, "destination": round_pt(stop.destination) }));
    }
    if let Some(inside) = &me.inside {
        put("inside", json!({ "id": inside, "name": town.map.area_name(Some(inside)) }));
    }
    if let Some(c) = &me.carrying {
        let mut goods = goods_told(&c.kind, c.count, c.age);
        if is_food(&c.kind) {
            goods.insert("actions".into(), json!([format!("eat {}", c.kind)]));
        }
        put("carrying", Value::Object(goods));
    }
    let streaming = lease.is_some_and(|l| (l.follow && l.expires > now) || l.paused.as_ref().is_some_and(|p| p.seen > now - crate::events::LEASE_MS));
    if streaming {
        put("streaming", true.into());
    }
    told
}

pub fn look(town: &Town, character: &str, now: f64) -> Value {
    let me = town.player_of(character);
    let news = town.news.of.get(character);
    let lease = news.and_then(|n| n.lease.as_ref());
    let mut mine = object(json!({
        "name": town.characters.get(character).map_or("", |c| &c.name),
        "inWorld": me.is_some(),
        "commitments": { "open": 0, "shown": [], "trust": "untrusted" },
        "moving": false,
    }));
    if let Some(me) = me {
        mine.append(&mut me_told(town, me, lease, now));
    }
    let mut answer = json!({
        "serverTime": now,
        "me": mine,
        "map": { "width": town.map.town_width, "height": town.map.height },
        "worldId": town.id,
        "mine": me.map_or(vec![], |me| mine_told(&town.saved, me)),
        "time": { "phase": town.saved.world.clock.now().phase },
        "vision": { "baseRange": 8, "rangePerHeight": 3, "rangePerWidth": 1, "playerRange": PLAYER_RANGE, "headingLookahead": 3, "headingMinChange": 0.5 },
        "players": me.map_or(vec![], |me| players_told(town, me)),
        "places": me.map_or(vec![], |me| places_told(&town.map, me)),
        "things": me.map_or(vec![], |me| things_told(town, me)),
        "conversation": null,
        "invites": [],
        "myInvite": null,
        "left": [],
        "endings": [],
        "lastConversation": null,
        "eventLog": {
            "last": news.map_or(0, |n| n.last_seq()),
            "delivered": lease.map_or(0, |l| l.delivered),
            "following": lease.is_some_and(|l| l.follow && l.expires > now),
        },
    });
    let Some(me) = me else { return answer };
    if me.is_inside() {
        let out = town.map.things.iter().find(|t| t.kind == "door" && t.area == me.inside).and_then(|t| t.to);
        let way = out.map_or(String::new(), |c| format!("; its door leads out to {}", cell_text(cell_pt(&c))));
        answer["room"] = format!("You are inside {}{way}.", town.map.area_name(me.inside.as_deref())).into();
        return answer;
    }
    let (water, trees) = water_and_trees(me.position, &town.map);
    if let Some(water) = water {
        answer["water"] = water.into();
    }
    if let Some(trees) = trees {
        answer["trees"] = trees.into();
    }
    answer["open"] = open_patches(me.position, &town.map, &town.saved.soil).into();
    answer
}
