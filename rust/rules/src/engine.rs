//! The town going on: ticks of 16 ms in steps of about a second (engine/abstractGame.ts, aiTown/game.ts, player.ts).
use crate::dice::Dice;
use crate::events::{to_one, Event, Told};
use crate::geo::*;
use crate::map::Map;
use crate::model::*;
use crate::mood::{strength_of, Feeling};
use crate::needs::*;
use crate::perceive::{perception, remember_seen, Before};
use crate::soil::Soil;
use crate::tables::TABLES;
use crate::walk::*;
use std::sync::Arc;

const TICK: f64 = 16.0;
const MAX_TICKS: usize = 600;
/// Commands taken in one step; the rest wait for the next.
const MAX_INPUTS: usize = 32;
const MAX_PATHFINDS: usize = 16;
const NO_PROGRESS_MS: f64 = 20_000.0;
const LOOK_AGAIN_MS: f64 = 1_000.0;
const WAIT_A_WHILE: f64 = 5.0 * MINUTE;
const WAIT_LONGEST: f64 = 30.0 * MINUTE;

/// A command that waits for the engine.
#[derive(Clone, Debug)]
pub struct Input {
    pub received: f64,
    pub player: String,
    pub what: Asked,
}
#[derive(Clone, Debug)]
pub enum Asked {
    Walk { destination: Point, label: String, because: Option<String> },
    Stop,
    Wait { condition: Condition, because: Option<String> },
}

/// Of a feeling held, whether an event has told of it already, and those felt at the last tick.
#[derive(Default)]
struct Felt {
    before: Vec<Feeling>,
    told: Vec<&'static str>,
}
pub struct Engine {
    pub world: World,
    pub soil: Soil,
    pub placed: Vec<Placed>,
    pub map: Arc<Map>,
    pub dice: Dice,
    /// The time of the last tick.
    pub now: f64,
    felt: Vec<Felt>,
    pathfinds: usize,
    events: Vec<Told>,
}

/// Something `dt` older; none: it has spoiled.
fn aged(kind: &str, age: Option<f64>, dt: f64, indoors: bool) -> Option<Option<f64>> {
    let Some((keeps, outdoors)) = TABLES.stacks.get(kind).and_then(|k| Some((k.keeps_ms?, k.keeps_outdoors_ms?))) else { return Some(age) };
    if dt <= 0.0 {
        return Some(age);
    }
    let age = age.unwrap_or(0.0) + if indoors { dt } else { (dt * keeps) / outdoors };
    (age < keeps).then_some(Some(age))
}

impl Engine {
    pub fn new(world: World, soil: Soil, placed: Vec<Placed>, map: Arc<Map>, now: f64, dice: Dice) -> Self {
        let felt = world.players.iter().map(|p| Felt { before: p.mood.feelings.clone(), told: vec![] }).collect();
        Engine { world, soil, placed, map, dice, now, felt, pathfinds: 0, events: vec![] }
    }

    /// Goes on to `until`, applying the commands received by then; what happened, and how many commands were taken.
    pub fn step(&mut self, until: f64, inputs: &[Input]) -> (Vec<Told>, usize) {
        let before = Before::of(&self.world, &self.soil);
        self.pathfinds = 0;
        let (mut now, mut taken) = (self.now + TICK, 0);
        for _ in 0..MAX_TICKS {
            while let Some(input) = inputs.get(taken).filter(|i| taken < MAX_INPUTS && i.received <= now) {
                self.take(input, now);
                taken += 1;
            }
            self.tick(now);
            if until < now + TICK {
                break;
            }
            now += TICK;
        }
        self.events.append(&mut perception(&before, &self.world, &self.soil, &self.map));
        remember_seen(&before, &mut self.world, &self.soil, &self.map, self.now);
        (std::mem::take(&mut self.events), taken)
    }

    fn take(&mut self, input: &Input, now: f64) {
        let Some(p) = self.world.players.iter_mut().find(|p| p.id == input.player) else { return };
        p.last_input = p.last_input.max(now);
        p.commitment.take_if(|c| c.kind == Doing::Wait);
        let commitment = |kind, label, because: &Option<String>| Commitment { kind, label, because: because.clone(), since: now, until: None, condition: None };
        match &input.what {
            Asked::Walk { destination, label, because } => {
                if p.position != *destination {
                    p.last_stop = None;
                    p.pathfinding = Some(Pathfinding { destination: *destination, started: now, last_progress: Some(now), left: None, way_round: None, state: Walk::NeedsPath });
                }
                p.commitment = Some(commitment(Doing::Walk, Some(label.clone()), because));
            }
            Asked::Stop => {
                stand_still(p);
                p.commitment = None;
            }
            Asked::Wait { condition, because } => {
                stand_still(p);
                let until = now + if *condition == Condition::While { WAIT_A_WHILE } else { WAIT_LONGEST };
                p.commitment = Some(Commitment { until: Some(until), condition: Some(condition.clone()), ..commitment(Doing::Wait, None, because) });
            }
        }
    }

    fn tick(&mut self, now: f64) {
        let dt = (now - self.now).max(0.0);
        self.now = now;
        self.tick_needs(dt);
        self.tick_things(dt);
        for p in &mut self.world.players {
            let Some(g) = p.carrying.as_mut() else { continue };
            match aged(&g.kind, g.age, dt, p.inside.is_some()) {
                Some(age) => g.age = age,
                None => {
                    let what = p.carrying.take().expect("it was carried").kind;
                    self.events.push(to_one(Event::Spoiled { player_id: p.id.clone(), what }, &p.id));
                }
            }
        }
        let phase = self.world.clock.now().phase;
        self.world.clock.time += dt;
        let after = self.world.clock.now().phase;
        if after != phase {
            self.events.push(Told { event: Event::TimeOfDay { phase: after.into() }, to: self.world.players.iter().map(|p| p.id.clone()).collect() });
        }
        for i in 0..self.world.players.len() {
            self.tick_pathfinding(i, now);
        }
        for i in 0..self.world.players.len() {
            self.tick_position(i, now);
        }
        for i in 0..self.world.players.len() {
            self.tick_wait(i, now);
        }
        for i in 0..self.world.players.len() {
            self.settle_mood(i);
        }
    }

    fn tick_needs(&mut self, dt: f64) {
        if dt <= 0.0 {
            return;
        }
        let good_days = self.world.chapter.score.as_deref() == Some("goodDays");
        for (p, felt) in self.world.players.iter_mut().zip(&mut self.felt) {
            let id = &p.id;
            let good = match p.mood.word() {
                "content" => 1.0,
                "happy" => 2.0,
                _ => 0.0,
            };
            if good_days && good > 0.0 {
                p.good_time += dt * good;
            }
            p.mood.age(dt);
            if let Some(worse) = Need::Hunger.drain(&mut p.hunger, dt) {
                let mood = (worse == 2).then(|| "malnourished".to_string());
                if worse == 2 {
                    felt.told.push("malnourished");
                }
                self.events.push(to_one(Event::Hunger { player_id: id.clone(), state: Need::Hunger.words()[worse as usize].into(), mood }, id));
            }
            if let Some(worse) = Need::Social.drain(&mut p.social, dt) {
                let mood = if worse == 2 { "veryLonely" } else { "lonely" };
                felt.told.push(mood);
                self.events.push(to_one(Event::Social { player_id: id.clone(), state: Need::Social.words()[worse as usize].into(), mood: Some(mood.into()) }, id));
            }
            if let Some(worse) = drain_energy(&mut p.energy, &self.world.clock, dt) {
                self.events.push(to_one(Event::Energy { player_id: id.clone(), state: Need::Energy.words()[worse as usize].into() }, id));
            }
            let was = HEALTH_WORDS[p.health.level() as usize];
            step_health(&mut p.health, &p.hunger, dt);
            let state = HEALTH_WORDS[p.health.level() as usize];
            if state != was {
                self.events.push(to_one(Event::Health { player_id: id.clone(), state: state.into(), was: was.into() }, id));
            }
        }
    }

    fn tick_things(&mut self, dt: f64) {
        self.world.things.retain_mut(|t| match &mut t.bare_for {
            Some(left) => {
                *left -= dt;
                *left > 0.0
            }
            None => true,
        });
        for p in &mut self.placed {
            p.idle_for += dt;
        }
        self.soil.tick(dt);
        self.world.stacks.retain_mut(|s| match aged(&s.kind, s.age, dt, s.area.is_some()) {
            Some(age) => {
                s.age = age;
                true
            }
            None => false,
        });
    }

    fn tick_pathfinding(&mut self, i: usize, now: f64) {
        let map = self.map.clone();
        let p = &mut self.world.players[i];
        let position = p.position;
        let Some(walk) = p.pathfinding.as_mut() else { return };
        if walk.destination == position {
            let destination = walk.destination;
            stand_still(p);
            self.arrived(i, destination);
            return;
        }
        let patience = NO_PROGRESS_MS + (walk.way_round.unwrap_or(0.0) / SPEED) * 1000.0;
        if walk.last_progress.unwrap_or(walk.started) + patience < now {
            return self.end_short(i, now);
        }
        if let Some(end) = walk.path().and_then(|p| p.last()) {
            if end[4] < now && position == pt(end[0], end[1]) {
                walk.state = look_again(&mut self.dice, now);
            }
        }
        if matches!(walk.state, Walk::Waiting { until } if until < now) {
            walk.state = Walk::NeedsPath;
        }
        if !matches!(walk.state, Walk::NeedsPath) || self.pathfinds >= MAX_PATHFINDS {
            return;
        }
        self.pathfinds += 1;
        let players = &self.world.players;
        let route = route_round(&map, now, players, i);
        let (next, ahead) = pass_walkers(&map, now, players, i, route.as_ref());
        let theirs = ahead.iter().map(|o| players[*o].pathfinding.as_ref().and_then(|p| p.last_progress).unwrap_or(0.0)).fold(f64::NEG_INFINITY, f64::max);
        let destination = players[i].pathfinding.as_ref().expect("they walk").destination;
        let taken = stands_on(players, destination, i);
        let walk = self.world.players[i].pathfinding.as_mut().expect("they walk");
        walk.last_progress = Some(walk.last_progress.unwrap_or(walk.started).max(theirs));
        match next {
            Next::Wait => return walk.state = look_again(&mut self.dice, now),
            Next::Take(r) => return follow(&map, walk, r),
            Next::Hold => {}
        }
        let cut_off = route.as_ref().is_none_or(|r| r.short.is_some()) && steps_ignoring_players(&map, position, destination).is_some();
        let wait_for_way = cut_off && !taken;
        match route {
            None if wait_for_way => walk.state = look_again(&mut self.dice, now),
            None if cut_off => self.end_short(i, now),
            None => {
                stand_still(&mut self.world.players[i]);
                self.stopped(i, destination, "unreachable");
            }
            Some(r) => {
                if let (Some(short), false) = (r.short, wait_for_way) {
                    walk.destination = short;
                }
                follow(&map, walk, r);
            }
        }
    }

    fn end_short(&mut self, i: usize, now: f64) {
        let p = &mut self.world.players[i];
        let Some(destination) = p.pathfinding.as_ref().map(|w| w.destination) else { return };
        stand_still(p);
        if cell_pt(&cell_of(p.position)) == destination {
            self.arrived(i, destination);
        } else {
            p.last_stop = Some(LastStop { reason: "blocked".into(), destination, at: now });
            self.stopped(i, destination, "blocked");
        }
    }
    fn arrived(&mut self, i: usize, destination: Point) {
        let front = self.map.in_front_of(destination);
        let p = &mut self.world.players[i];
        p.commitment.take_if(|c| c.kind == Doing::Walk);
        self.events.push(to_one(Event::Arrived { player_id: p.id.clone(), position: p.position, destination, front }, &p.id));
    }
    fn stopped(&mut self, i: usize, destination: Point, reason: &str) {
        let p = &mut self.world.players[i];
        p.commitment.take_if(|c| c.kind == Doing::Walk);
        self.events.push(to_one(Event::Stopped { player_id: p.id.clone(), position: p.position, destination, reason: reason.into() }, &p.id));
    }

    fn tick_position(&mut self, i: usize, now: f64) {
        let Some(path) = self.world.players[i].pathfinding.as_ref().and_then(|w| w.path()) else {
            self.world.players[i].speed = 0.0;
            return;
        };
        let along = path_position(path, now);
        let end = path[path.len() - 1][4];
        let hit = blocked(&self.map, along.position, &[]) || self.world.players.iter().enumerate().any(|(j, o)| j != i && distance(o.position, along.position) < COLLISION);
        let p = &mut self.world.players[i];
        let walk = p.pathfinding.as_mut().expect("they walk");
        if hit {
            walk.state = look_again(&mut self.dice, now);
            return;
        }
        if let Walk::Moving { beyond, .. } = &walk.state {
            let left = beyond.unwrap_or(0.0) + ((end - now).max(0.0) / 1000.0) * SPEED;
            if left <= walk.left.unwrap_or(f64::INFINITY) - EPSILON {
                (walk.left, walk.last_progress, walk.way_round) = (Some(left), Some(now), None);
            }
        }
        (p.position, p.facing, p.speed) = (along.position, along.facing, along.velocity);
    }

    fn tick_wait(&mut self, i: usize, now: f64) {
        let players = &self.world.players;
        let me = &players[i];
        let Some(Commitment { kind: Doing::Wait, condition: Some(condition), until, .. }) = &me.commitment else { return };
        let near = |p: &Player| p.id != me.id && distance(me.position, p.position) <= crate::map::PLAYER_RANGE;
        let met = match condition {
            Condition::Someone { seen } => players.iter().any(|p| near(p) && !seen.contains(&p.id)),
            Condition::Free { player_id, .. } => players.iter().any(|p| p.id == *player_id && near(p)),
            Condition::Berries { thing_id } => self.world.berries(thing_id) > 0.0,
            Condition::Wheat => self.soil.in_view(me.position, me.is_inside()).any(|f| f.plots.iter().any(|i| matches!(&self.soil.plots[*i].cell, crate::soil::State::Ripe { crop } if crop == "wheat"))),
            Condition::Hungry => me.hunger.level() >= 1,
            Condition::Lonely => me.social.level() >= 1,
            Condition::Tired => me.energy.level() >= 1,
            Condition::While => false,
        };
        if met || until.is_some_and(|u| now >= u) {
            let event = Event::WaitEnded { player_id: me.id.clone(), reason: if met { "condition" } else { "timedOut" }.into(), condition: condition.clone() };
            self.events.push(to_one(event, &me.id));
            self.world.players[i].commitment = None;
        }
    }

    fn settle_mood(&mut self, i: usize) {
        let (p, felt) = (&mut self.world.players[i], &mut self.felt[i]);
        p.mood.hold(Some(&p.hunger), Some(&p.social));
        let mut tell = |event| self.events.push(to_one(event, &p.id));
        let before: Vec<String> = felt.before.iter().map(Feeling::key).collect();
        for f in &p.mood.feelings {
            if before.contains(&f.key()) || felt.told.contains(&f.kind.as_str()) {
                continue;
            }
            tell(Event::Feeling {
                player_id: p.id.clone(),
                feeling: f.kind.clone(),
                who: f.who.as_ref().map(|w| w.name.clone()),
                with: f.with.clone(),
                share: f.share.filter(|_| f.kind == "sharedMeal"),
                no_worse: p.mood.value() >= strength_of(&felt.before),
            });
        }
        if let Some(was) = p.mood.settle_word() {
            tell(Event::Mood { player_id: p.id.clone(), state: p.mood.word().into(), was: was.into() });
        }
        if let Some(was) = p.mood.settle_used() {
            tell(Event::UsedTo { player_id: p.id.clone(), state: p.mood.used_to().into(), was: was.into() });
        }
        if felt.before != p.mood.feelings {
            felt.before.clone_from(&p.mood.feelings);
        }
        felt.told.clear();
    }
}
fn stand_still(p: &mut Player) {
    (p.pathfinding, p.last_stop, p.speed) = (None, None, 0.0);
}
fn look_again(dice: &mut Dice, now: f64) -> Walk {
    Walk::Waiting { until: now + dice.roll() * LOOK_AGAIN_MS }
}
/// Sets out on a route. One longer than what was left at best is a way round, and takes its time.
fn follow(map: &Map, walk: &mut Pathfinding, route: Route) {
    let end = route.path[route.path.len() - 1];
    let end = pt(end[0], end[1]);
    let beyond = if end == walk.destination { 0.0 } else { steps_ignoring_players(map, end, walk.destination).unwrap_or(0.0) };
    walk.state = Walk::Moving { path: route.path, beyond: (beyond > 0.0).then_some(beyond) };
    let more = route.length + beyond - walk.left.unwrap_or(f64::INFINITY);
    if more > walk.way_round.unwrap_or(0.0) {
        walk.way_round = Some(more);
    }
}
