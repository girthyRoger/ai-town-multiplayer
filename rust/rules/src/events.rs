//! What happens and who is told it, how each reads it, and the news check (aiTown/eventLog.ts, wake.ts, news.ts).
use crate::geo::*;
use crate::model::{Condition, World};
use crate::mood::{capital, feeling_text, got_used_to_text, mood_text};
use crate::needs::{health_text, phase_starts};
use crate::salience::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map as Json, Value};
use std::collections::{HashMap, VecDeque};
use std::sync::Arc;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Movement {
    Standing,
    Walking { heading: String, relative: String },
}
/// Where something is from who sees it: the way and how far, and its cell.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Where {
    pub direction: Option<String>,
    pub cells: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spot: Option<Point>,
}
pub fn seen_from(from: Point, at: Point) -> Where {
    Where { direction: crate::map::compass(from, at).map(String::from), cells: round(distance(from, at)), spot: Some(pt(round(at.x), round(at.y))) }
}
type Id = String;
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Event {
    Arrived { player_id: Id, position: Point, destination: Point, #[serde(default, skip_serializing_if = "Option::is_none")] front: Option<String> },
    Stopped { player_id: Id, position: Point, destination: Point, reason: String },
    InView { viewer: Id, other: Id, position: Point, distance: f64, direction: Option<String>, status: String, movement: Movement, controlled_by: String },
    OutOfView { viewer: Id, other: Id },
    ActivityChanged {
        viewer: Id,
        other: Id,
        activity: String,
        was: String,
        #[serde(flatten)]
        at: Where,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        heading: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        towards: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        towards_player: Option<Id>,
    },
    Seen {
        viewer: Id,
        thing_id: Id,
        thing: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        named: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        room: Option<String>,
        #[serde(flatten)]
        at: Where,
    },
    ThingChanged {
        viewer: Id,
        thing_id: Id,
        thing: String,
        change: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        crop: Option<String>,
        #[serde(flatten)]
        at: Where,
    },
    Hunger { player_id: Id, state: String, #[serde(default, skip_serializing_if = "Option::is_none")] mood: Option<String> },
    Social { player_id: Id, state: String, #[serde(default, skip_serializing_if = "Option::is_none")] mood: Option<String> },
    Energy { player_id: Id, state: String },
    Health { player_id: Id, state: String, was: String },
    TimeOfDay { phase: String },
    WaitEnded { player_id: Id, reason: String, condition: Condition },
    Mood { player_id: Id, state: String, was: String },
    Feeling {
        player_id: Id,
        feeling: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        who: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        with: Option<Vec<String>>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        share: Option<f64>,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        no_worse: bool,
    },
    UsedTo { player_id: Id, state: String, was: String },
    Spoiled { player_id: Id, what: String },
    /// One of the many kinds that only the parts left out tell of.
    #[serde(other)]
    Unknown,
}
/// An event, and the ids of those it is told to.
#[derive(Clone, Debug)]
pub struct Told {
    pub event: Event,
    pub to: Vec<Id>,
}
pub fn to_one(event: Event, id: &str) -> Told {
    Told { event, to: vec![id.to_string()] }
}

/// Of one player, an event they are told, and what became of it.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub seq: u64,
    pub at: f64,
    pub event: Arc<Event>,
    pub score: Option<f64>,
    pub novelty: Option<f64>,
    pub delivered_at: Option<f64>,
    #[serde(default)]
    pub woke: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Paused {
    pub listener: String,
    pub since: f64,
    pub seen: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lease {
    pub listener: String,
    pub follow: bool,
    pub since: f64,
    pub expires: f64,
    pub delivered: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pausable: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub paused: Option<Paused>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub noted: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sent: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sent_at: Option<f64>,
}
/// All that is kept of one character's news.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct News {
    pub rows: VecDeque<Row>,
    pub lease: Option<Lease>,
    pub habits: HashMap<String, Habit>,
    pub last_wake: Option<f64>,
    /// When what they are doing last changed, as `latest` tells.
    pub activity_at: f64,
    pub banked: f64,
    pub in_town_since: Option<f64>,
    pub known: HashMap<String, Vec<Reason>>,
}
const KEPT: u64 = 500;
const READ_LIMIT: usize = 100;
pub const LEASE_MS: f64 = 6_000.0;
const JUST_WOKE_MS: f64 = 10_000.0;
const HEARTBEAT_MS: f64 = 600_000.0;

/// What a CLI sends with `listen`.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ListenArgs {
    pub listener: String,
    pub follow: bool,
    pub after: Option<u64>,
    pub after_world: Option<String>,
    pub replace: bool,
    pub renew: bool,
    pub done: bool,
    pub observe: bool,
    pub timed_out: bool,
    pub pausable: bool,
}
type Item<'a> = (Json<String, Value>, &'a Event, f64);

impl News {
    pub fn last_seq(&self) -> u64 {
        self.rows.back().map_or(0, |r| r.seq)
    }
    pub fn push(&mut self, at: f64, event: Arc<Event>, score: Option<f64>) {
        let seq = self.last_seq() + 1;
        self.rows.push_back(Row { seq, at, event, score, novelty: None, delivered_at: None, woke: false });
        while self.rows.front().is_some_and(|r| r.seq + KEPT <= seq) {
            self.rows.pop_front();
        }
    }
    /// Changes whenever `listen` could answer otherwise, but for time passing.
    pub fn latest(&self, world: &str) -> Value {
        let listener = self.lease.as_ref().map(|l| json!([l.listener, l.follow, l.expires == 0.0, l.paused.as_ref().map(|p| &p.listener)]));
        json!({ "world": world, "event": self.last_seq(), "activity": self.activity_at, "listener": listener })
    }

    /// The news check: one listener at a time, and with a shield a wake or nothing.
    /// `names`: what a player's id is called. The answer has a wake if they are woken.
    pub fn listen(&mut self, args: &ListenArgs, me: Option<&str>, shield: Option<f64>, now: f64, names: &dyn Fn(&str) -> String) -> Json<String, Value> {
        let object = |v: Value| match v {
            Value::Object(o) => o,
            _ => unreachable!(),
        };
        let held = self.lease.clone();
        let lease = held.as_ref();
        let mut mine = lease.is_some_and(|l| l.listener == args.listener);
        let mut resumed = None;
        if let (false, false, Some(l)) = (mine, args.replace, lease) {
            if let Some(p) = l.paused.as_ref().filter(|p| p.listener == args.listener) {
                if l.expires > now && me.is_some() {
                    if now - p.seen > LEASE_MS / 2.0 {
                        self.lease.as_mut().and_then(|l| l.paused.as_mut()).expect("it is held").seen = now;
                    }
                    return object(json!({ "status": "paused" }));
                }
                resumed = Some(p.since);
                mine = true;
            }
        }
        let live = lease.filter(|l| !mine && l.follow && l.expires > now);
        if args.renew || args.done {
            if !mine {
                return object(json!({ "status": "replaced", "by": if lease.is_some_and(|l| !l.follow) { "oneShot" } else { "follower" } }));
            }
        } else if let (Some(l), false) = (live, args.replace) {
            return object(json!({ "status": "busy", "since": l.since, "delivered": l.delivered }));
        }
        let pauses = live.filter(|l| !args.follow && args.pausable && l.pausable == Some(true));
        let just_woke = live
            .filter(|l| !args.follow && !args.done && l.sent.is_some_and(|s| s > l.noted.unwrap_or(0)) && l.sent_at.unwrap_or(0.0) > now - JUST_WOKE_MS)
            .map(|l| (l.sent.unwrap_or(0), l.sent_at.unwrap_or(0.0)));
        let took_over = live.map(|l| {
            let mut t = object(json!({ "since": l.since, "delivered": l.delivered }));
            if pauses.is_some() {
                t.insert("paused".into(), true.into());
            }
            if let Some((up_to, at)) = just_woke {
                t.insert("woke".into(), json!({ "upTo": up_to, "at": at }));
            }
            t
        });
        let sent = if mine { 0 } else { lease.and_then(|l| l.sent).unwrap_or(0) };
        let cursor = args.after.unwrap_or(0).max(lease.map_or(0, |l| l.delivered)).max(sent);
        let paused = match (pauses, lease.and_then(|l| l.paused.clone())) {
            (Some(l), _) => Some(Paused { listener: l.listener.clone(), since: l.since, seen: now }),
            (_, Some(p)) if (!args.follow && !mine) || (mine && resumed.is_none()) => Some(p),
            _ => None,
        };
        let hand_back = paused.as_ref().filter(|p| args.done && !args.follow && p.seen > now - LEASE_MS);
        let (last_sent, last_sent_at) = (lease.and_then(|l| l.sent), lease.and_then(|l| l.sent_at));
        let noted = lease.and_then(|l| l.noted);
        let next = match hand_back {
            Some(p) => Lease { listener: p.listener.clone(), follow: true, since: p.since, expires: now + LEASE_MS, delivered: cursor, pausable: Some(true), paused: None, noted, sent: last_sent, sent_at: last_sent_at },
            None => Lease {
                listener: args.listener.clone(),
                follow: args.follow,
                since: resumed.unwrap_or(lease.filter(|_| mine).map_or(now, |l| l.since)),
                expires: if args.done || me.is_none() { 0.0 } else { now + LEASE_MS },
                delivered: cursor,
                pausable: args.follow.then_some(args.pausable),
                paused,
                noted: just_woke.map(|w| w.0).or(noted),
                sent: last_sent,
                sent_at: last_sent_at,
            },
        };
        let since = next.since;
        let changes = lease.is_none_or(|l| {
            !mine
                || args.done
                || resumed.is_some()
                || (me.is_none() && l.expires != 0.0)
                || l.delivered != cursor
                || l.follow != args.follow
                || l.pausable.unwrap_or(false) != next.pausable.unwrap_or(false)
                || l.expires - now < LEASE_MS / 2.0
        });
        if changes {
            self.lease = Some(next);
        }
        let answer = |events: Vec<Value>, up_to: u64, more: bool| object(json!({ "status": "ok", "cursor": cursor, "events": events, "upTo": up_to, "more": more }));
        if args.done {
            return answer(vec![], cursor, false);
        }

        let first = self.rows.partition_point(|r| r.seq <= cursor);
        let read = (self.rows.len() - first).min(READ_LIMIT);
        let more = self.rows.len() - first > READ_LIMIT;
        let up_to = if read > 0 { self.rows[first + read - 1].seq } else { cursor };
        let mut told: Vec<usize> = (first..first + read).filter(|i| !matches!(*self.rows[*i].event, Event::Unknown)).collect();
        if !args.follow {
            self.leave_out_passers_by(&mut told);
        }
        let tell = |r: &Row| tell(r, me.unwrap_or(""), names);
        let mut result;
        if let Some(shield) = shield {
            let novelty = self.peek_novelty(&told, now);
            let items: Vec<Item> = told.iter().zip(&novelty).map(|(i, n)| (tell(&self.rows[*i]), &*self.rows[*i].event, self.rows[*i].score.unwrap_or(0.0) * n)).collect();
            let reasons = decide_wake(&items, shield, self.last_wake.map(|w| w.max(since)), now, more);
            if reasons.is_empty() {
                result = answer(vec![], cursor, false);
                result.insert("held".into(), items.len().into());
            } else {
                let wake = summarise(&reasons, &items);
                let events = items
                    .into_iter()
                    .map(|(mut e, ..)| {
                        e.insert("wakes".into(), true.into());
                        Value::Object(e)
                    })
                    .collect();
                result = answer(events, up_to, more);
                result.insert("wake".into(), wake);
                self.last_wake = Some(now);
                self.deliver(&told, now, |_| true);
            }
        } else {
            let wakes = |e: &Event| !matches!(e, Event::OutOfView { .. }) && intensity_of(e) > 0.0;
            let events = told
                .iter()
                .map(|i| {
                    let mut e = tell(&self.rows[*i]);
                    e.insert("wakes".into(), wakes(&self.rows[*i].event).into());
                    Value::Object(e)
                })
                .collect();
            result = answer(events, up_to, more);
            self.deliver(&told, now, wakes);
        }
        if let Some(t) = took_over {
            result.insert("tookOver".into(), Value::Object(t));
        }
        let sent_to = result["upTo"].as_u64().unwrap_or(0);
        if let (true, Some(l)) = (args.follow && sent_to > cursor, self.lease.as_mut()) {
            (l.sent, l.sent_at) = (Some(sent_to), Some(now));
        }
        result
    }

    /// Of who came and went since the last check only the last is told, and only if it changed whether they are in view.
    fn leave_out_passers_by(&self, told: &mut Vec<usize>) {
        let who = |i: usize| match &*self.rows[i].event {
            Event::InView { other, .. } => Some((other.as_str(), true)),
            Event::OutOfView { other, .. } => Some((other.as_str(), false)),
            _ => None,
        };
        let mut of: HashMap<&str, (bool, usize, bool)> = HashMap::new();
        for i in told.iter() {
            if let Some((other, comes)) = who(*i) {
                of.entry(other).and_modify(|e| (e.1, e.2) = (*i, comes)).or_insert((!comes, *i, comes));
            }
        }
        let keep: Vec<usize> = of.values().filter(|(was, _, is)| was != is).map(|e| e.1).collect();
        told.retain(|i| who(*i).is_none() || keep.contains(i));
    }
    fn peek_novelty(&self, told: &[usize], now: f64) -> Vec<f64> {
        let mut changed: HashMap<String, Habit> = HashMap::new();
        told.iter()
            .map(|i| {
                let Some(s) = stimulus_of(&self.rows[*i].event) else { return 1.0 };
                let (novelty, next) = s.wears(changed.get(&s.key).or_else(|| self.habits.get(&s.key)), now);
                changed.insert(s.key, next);
                novelty
            })
            .collect()
    }
    /// They are told these now: each kind of news wears down, and who is in view is "here since".
    fn deliver(&mut self, told: &[usize], now: f64, wakes: impl Fn(&Event) -> bool) {
        for i in told {
            let row = &mut self.rows[*i];
            if row.delivered_at.is_some() {
                continue;
            }
            let mut novelty = 1.0;
            if let Some(s) = stimulus_of(&row.event) {
                let next;
                (novelty, next) = s.wears(self.habits.get(&s.key), now);
                self.habits.insert(s.key, next);
            }
            (row.novelty, row.delivered_at, row.woke) = (Some(novelty), Some(now), wakes(&row.event));
            if let Event::InView { other, .. } = &*row.event {
                self.habits.insert(format!("here:{other}"), Habit { novelty: 1.0, at: now, content: String::new() });
            }
        }
    }
    /// Of the kinds in view, those whose effect they are due to be told; every one is noted as seen.
    pub fn effects_due(&mut self, kinds: Vec<&'static str>, now: f64) -> Vec<&'static str> {
        kinds
            .into_iter()
            .filter(|kind| {
                let was = self.habits.insert(format!("effect:{kind}"), Habit { novelty: 1.0, at: now, content: String::new() });
                was.is_none_or(|h| now - h.at > 600_000.0)
            })
            .collect()
    }
    /// How well they know someone, by name.
    pub fn familiarity(&self, name: &str, now: f64) -> f64 {
        let clock = self.banked + self.in_town_since.map_or(0.0, |s| (now - s).max(0.0));
        self.known.get(&memory_key(name)).map_or(0.0, |reasons| familiarity_of(reasons, clock))
    }
}
pub fn memory_key(name: &str) -> String {
    let name = name.trim().to_lowercase();
    let mut words: Vec<&str> = name.split_whitespace().collect();
    if words.len() > 1 && words[0] == "the" {
        words.remove(0);
    }
    words.join(" ")
}

fn decide_wake(items: &[Item], shield: f64, last_wake: Option<f64>, now: f64, more: bool) -> Vec<&'static str> {
    let mut reasons: Vec<&'static str> = vec![];
    let mut add = |r| {
        if !reasons.contains(&r) {
            reasons.push(r)
        }
    };
    for (_, event, score) in items {
        if ends_activity(event) {
            add("activityEnded");
        } else if guaranteed(event) {
            add("breakThrough");
        } else if *score > shield {
            add("salient");
        }
    }
    if more {
        add("backlog");
    }
    if reasons.is_empty() {
        match last_wake {
            None => reasons.push("start"),
            Some(w) if shield.is_finite() && now - w >= HEARTBEAT_MS => reasons.push("heartbeat"),
            _ => {}
        }
    }
    reasons
}
/// What a wake carries: why, the rest by kind, and how the last thing they did ended.
fn summarise(reasons: &[&str], items: &[Item]) -> Value {
    const WHY_LIMIT: usize = 3;
    const NAMES_LIMIT: usize = 3;
    let mut latest: Vec<(String, &Item)> = vec![];
    for (n, item) in items.iter().enumerate() {
        let key = stimulus_of(item.1).map_or_else(|| format!("#{n}"), |s| s.key);
        match latest.iter_mut().find(|l| l.0 == key) {
            Some(l) => l.1 = item,
            None => latest.push((key, item)),
        }
    }
    let rank = |i: &Item| if guaranteed(i.1) { 2.0 } else { i.2 };
    let seq = |i: &Item| i.0["seq"].as_u64();
    let mut ranked: Vec<&Item> = latest.into_iter().map(|l| l.1).collect();
    ranked.sort_by(|a, b| rank(b).total_cmp(&rank(a)).then(seq(a).cmp(&seq(b))));
    let rest = ranked.split_off(ranked.len().min(WHY_LIMIT));
    ranked.sort_by_key(|i| seq(i));
    struct Kind<'a> {
        kind: &'a str,
        names: Vec<&'a str>,
        others: usize,
    }
    let mut more: Vec<Kind> = vec![];
    let mut counted: Vec<(&str, &str)> = vec![];
    for (told, ..) in rest {
        let kind = told["kind"].as_str().unwrap_or("");
        let at = more.iter().position(|k| k.kind == kind).unwrap_or_else(|| {
            more.push(Kind { kind, names: vec![], others: 0 });
            more.len() - 1
        });
        let with = told.get("with").and_then(|w| w["name"].as_str());
        let Some(name) = with.or_else(|| told.get("thing").and_then(Value::as_str)) else { continue };
        if with.is_some() && counted.contains(&(kind, name)) {
            continue;
        }
        counted.push((kind, name));
        if !more[at].names.contains(&name) && more[at].names.len() < NAMES_LIMIT {
            more[at].names.push(name);
        } else {
            more[at].others += 1;
        }
    }
    let mut wake = json!({
        "reasons": reasons,
        "why": ranked.iter().map(|i| &i.0).collect::<Vec<_>>(),
        "more": more.iter().map(|k| json!({ "kind": k.kind, "names": k.names, "others": k.others })).collect::<Vec<_>>(),
        "heard": [],
        "talking": [],
    });
    if let Some(end) = items.iter().rev().find(|i| ends_activity(i.1)) {
        wake["last"] = Value::Object(end.0.clone());
    }
    wake
}

fn wait_ended_text(condition: &Condition, reason: &str) -> String {
    match condition {
        Condition::While => return "You have waited a while.".into(),
        _ if reason == "timedOut" => return format!("You have waited a long while {}; you stop waiting.", wait_text(condition)),
        _ => {}
    }
    let what = match condition {
        Condition::Someone { .. } => "Someone came into view",
        Condition::Free { name, .. } => &format!("{name} is free now"),
        Condition::Berries { .. } => "The berry bush has berries again",
        Condition::Wheat => "There is ripe wheat in view",
        Condition::Hungry => "You are hungry now",
        Condition::Lonely => "You feel lonely now",
        _ => "You are tired now",
    };
    format!("{what}: you stop waiting.")
}
/// "until Rowan is free", "for a while"
pub fn wait_text(condition: &Condition) -> String {
    match condition {
        Condition::Someone { .. } => "until someone comes".into(),
        Condition::Free { name, .. } => format!("until {name} is free"),
        Condition::Berries { .. } => "until the berry bush has berries".into(),
        Condition::Wheat => "until wheat is ripe".into(),
        Condition::Hungry => "until you are hungry".into(),
        Condition::Lonely => "until you are lonely".into(),
        Condition::Tired => "until you are tired".into(),
        Condition::While => "for a while".into(),
    }
}
/// An event as one player reads it.
fn tell(row: &Row, me: &str, names: &dyn Fn(&str) -> String) -> Json<String, Value> {
    let mut e = Json::new();
    e.insert("seq".into(), row.seq.into());
    e.insert("at".into(), row.at.into());
    let mut put = |key: &str, value: Value| {
        if !value.is_null() {
            e.insert(key.into(), value);
        }
    };
    let named = |id: &str| json!({ "playerId": id, "name": names(id) });
    let felt = |mood: &Option<String>| mood.as_ref().map_or(Value::Null, |m| feeling_text(m, None, None, None).into());
    let spot = |at: &Where| at.spot.map_or(Value::Null, |s| cell_text(s).into());
    let kind = match &*row.event {
        Event::Arrived { position, destination, front, .. } => {
            put("position", json!(position));
            put("destination", json!(destination));
            put("front", json!(front));
            "arrived"
        }
        Event::Stopped { position, destination, reason, .. } => {
            put("position", json!(position));
            put("destination", json!(destination));
            put("reason", json!(reason));
            "stopped"
        }
        Event::InView { other, position, status, movement, controlled_by, .. } => {
            put("with", named(other));
            put("position", json!(position));
            put("where", cell_text(*position).into());
            put("status", json!(status));
            put("movement", json!(movement));
            put("controlledBy", json!(controlled_by));
            "inView"
        }
        Event::OutOfView { other, .. } => {
            put("with", named(other));
            "outOfView"
        }
        Event::ActivityChanged { other, activity, was, at, heading, towards, towards_player, .. } => {
            put("with", named(other));
            put("activity", json!(activity));
            put("was", json!(was));
            put("where", spot(at));
            put("heading", json!(heading));
            put("towards", towards_player.as_ref().map_or(json!(towards), |p| if p == me { "you".into() } else { names(p).into() }));
            "activityChanged"
        }
        Event::Seen { thing_id, thing, named, room, at, .. } => {
            let called = named.as_ref().unwrap_or(thing);
            put("thingId", json!(thing_id));
            put("thing", json!(called));
            let place = match room {
                Some(room) => {
                    put("room", json!(room));
                    format!("in {room}")
                }
                None => {
                    put("where", spot(at));
                    format!("at {}", at.spot.map(cell_text).unwrap_or_default())
                }
            };
            put("text", format!("You see {called} {place}.").into());
            "seen"
        }
        Event::ThingChanged { thing_id, thing, change, at, .. } => {
            put("thingId", json!(thing_id));
            put("thing", json!(thing));
            put("change", json!(change));
            put("where", spot(at));
            if change == "ripe" {
                put("text", format!("{} is ripe.", capital(thing)).into());
            }
            "thingChanged"
        }
        Event::Hunger { state, mood, .. } => {
            put("state", json!(state));
            put("feelingText", felt(mood));
            "hunger"
        }
        Event::Social { state, mood, .. } => {
            put("state", json!(state));
            put("feelingText", felt(mood));
            "social"
        }
        Event::Energy { state, .. } => {
            put("state", json!(state));
            put("text", if state == "exhausted" { "You are exhausted: sleep soon (town sleep), or you will fall asleep where you stand." } else { "You are tired. Sleeping restores you: town sleep." }.into());
            "energy"
        }
        Event::Health { state, was, .. } => {
            put("state", json!(state));
            put("was", json!(was));
            put("text", health_text(state, was).into());
            "health"
        }
        Event::TimeOfDay { phase } => {
            put("phase", json!(phase));
            put("text", phase_starts(phase).into());
            "timeOfDay"
        }
        Event::WaitEnded { reason, condition, .. } => {
            put("reason", json!(reason));
            put("condition", json!(condition)["kind"].clone());
            put("waited", wait_text(condition).into());
            put("text", wait_ended_text(condition, reason).into());
            "waitEnded"
        }
        Event::Mood { state, .. } => {
            put("state", json!(state));
            put("text", mood_text(state).into());
            "mood"
        }
        Event::Feeling { feeling, who, with, share, .. } => {
            let text = feeling_text(feeling, who.as_deref(), with.as_ref(), *share);
            put("text", json!(text));
            put("feelingText", json!(text));
            "feeling"
        }
        Event::UsedTo { state, was, .. } => {
            put("state", json!(state));
            put("text", got_used_to_text(state, was).into());
            "usedTo"
        }
        Event::Spoiled { what, .. } => {
            put("what", json!(what));
            put("text", format!("Your {what} has spoiled.").into());
            "spoiled"
        }
        Event::Unknown => "unknown",
    };
    e.insert("kind".into(), kind.into());
    e
}

/// Everyone's news.
#[derive(Default)]
pub struct Newsroom {
    pub of: HashMap<String, News>,
}
impl Newsroom {
    /// Those told of each event have it in their list, with how much it matters to them now.
    pub fn append(&mut self, events: Vec<Told>, world: &World, now: f64, names: &dyn Fn(&str) -> String) {
        for Told { event, to } in events {
            let event = Arc::new(event);
            for id in &to {
                let Some(viewer) = world.players.iter().find(|p| p.id == *id) else { continue };
                let news = self.of.entry(viewer.human.clone()).or_default();
                let score = base_score(&event, viewer, &|other| news.familiarity(&names(other), now), world);
                news.push(now, event.clone(), Some(score));
            }
        }
    }
}
