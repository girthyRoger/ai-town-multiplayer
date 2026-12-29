//! What each player notices as the town goes on (aiTown/perception.ts, lately.ts, vision.ts): changes in view, things
//! that come into it, who comes and goes, and for a while what went out of it.
use crate::events::{seen_from, to_one, Event, Movement, Told};
use crate::geo::*;
use crate::map::{compass, nearest_cell, Map, Thing, TREE};
use crate::model::{Lately, Player, World};
use crate::soil::{Soil, State};
use crate::tables::{is_notable, TABLES};

const HEADING_LOOKAHEAD: f64 = 3.0;
const HEADING_MIN_CHANGE: f64 = 0.5;
const REMEMBERED_MS: f64 = 60_000.0;

/// The point `ahead` cells further along a path, from the point on it nearest to where someone is.
fn point_ahead(path: &[Step], position: Point, ahead: f64) -> Point {
    let at = |s: &Step| pt(s[0], s[1]);
    let (mut segment, mut current, mut best) = (0, at(&path[0]), f64::INFINITY);
    for (i, w) in path.windows(2).enumerate() {
        let (a, b) = (at(&w[0]), at(&w[1]));
        let length2 = (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y);
        let u = if length2 == 0.0 { 0.0 } else { (((position.x - a.x) * (b.x - a.x) + (position.y - a.y) * (b.y - a.y)) / length2).max(0.0).min(1.0) };
        let p = pt(a.x + u * (b.x - a.x), a.y + u * (b.y - a.y));
        let d = distance(p, position);
        if d < best {
            (best, segment, current) = (d, i, p);
        }
    }
    let mut remaining = ahead;
    for next in &path[segment + 1..] {
        let end = at(next);
        let length = distance(current, end);
        if length >= remaining {
            let f = if length == 0.0 { 0.0 } else { remaining / length };
            return pt(current.x + f * (end.x - current.x), current.y + f * (end.y - current.y));
        }
        remaining -= length;
        current = end;
    }
    current
}
fn heading_of(p: &Player) -> Option<(Point, &'static str)> {
    let path = p.pathfinding.as_ref()?.path().filter(|p| p.len() >= 2)?;
    let ahead = point_ahead(path, p.position, HEADING_LOOKAHEAD);
    Some((ahead, compass(p.position, ahead)?))
}
/// Whether someone walks, which way, and whether that brings them closer: never where to.
pub fn movement_of(p: &Player, viewer: Point) -> Movement {
    let Some((ahead, heading)) = heading_of(p) else { return Movement::Standing };
    let change = distance(ahead, viewer) - distance(p.position, viewer);
    let relative = if change <= -HEADING_MIN_CHANGE {
        "towards"
    } else if change >= HEADING_MIN_CHANGE {
        "away"
    } else {
        "past"
    };
    Movement::Walking { heading: heading.into(), relative: relative.into() }
}

/// What is compared from the start of a step to its end.
pub struct Before {
    players: Vec<Was>,
    bare: Vec<String>,
    unripe: Vec<String>,
    ripe: Vec<(String, String)>,
}
struct Was {
    id: String,
    position: Point,
    inside: Option<String>,
    walking: bool,
}
impl Before {
    pub fn of(world: &World, soil: &Soil) -> Self {
        let mut before = Before {
            players: world.players.iter().map(|p| Was { id: p.id.clone(), position: p.position, inside: p.inside.clone(), walking: p.pathfinding.is_some() }).collect(),
            bare: world.things.iter().filter(|t| t.berries.is_some_and(|b| b <= 0.0)).map(|t| t.id.clone()).collect(),
            unripe: vec![],
            ripe: vec![],
        };
        for p in &soil.plots {
            match &p.cell {
                State::Ripe { crop } => before.ripe.push((p.id.clone(), crop.clone())),
                c if !c.is_bare() => before.unripe.push(p.id.clone()),
                _ => {}
            }
        }
        before
    }
    fn player(&self, id: &str) -> Option<&Was> {
        self.players.iter().find(|p| p.id == id)
    }
}
fn activity(walking: bool) -> &'static str {
    if walking { "walking" } else { "standing" }
}

/// What lies ahead of a walker, of what the viewer sees: the name of a thing or a place, or a player's id.
fn ahead_of(walker: &Player, viewer: &Player, world: &World, map: &Map) -> (Option<&'static str>, Option<String>, Option<String>) {
    let Some((ahead, heading)) = heading_of(walker) else { return (None, None, None) };
    let (hx, hy) = (ahead.x - walker.position.x, ahead.y - walker.position.y);
    let hl = hypot(hx, hy);
    if hl < 1e-6 {
        return (None, None, None);
    }
    let cos = ((22.5 * std::f64::consts::PI) / 180.0).cos();
    enum What<'a> {
        Player(&'a str),
        Thing(&'a Thing),
        Place(&'a str),
    }
    let mut best: Option<(f64, What)> = None;
    let mut consider = |at: Point, what| {
        let (dx, dy) = (at.x - walker.position.x, at.y - walker.position.y);
        let d = hypot(dx, dy);
        if d >= 1.0 && (dx * hx + dy * hy) / (d * hl) >= cos && best.as_ref().is_none_or(|b| d < b.0) {
            best = Some((d, what));
        }
    };
    for q in &world.players {
        if q.id != walker.id && (q.id == viewer.id || viewer.sees(q)) {
            consider(q.position, What::Player(&q.id));
        }
    }
    for t in &map.things {
        if !t.is_tree() && TABLES.kinds.get(&t.kind).is_some_and(|k| k.ahead) && t.seen(viewer.position, viewer.inside.as_deref()) {
            consider(cell_pt(&nearest_cell(&t.cells, walker.position).0), What::Thing(t));
        }
    }
    if !viewer.is_inside() {
        for p in map.places.iter().filter(|p| p.seen_from(viewer.position)) {
            consider(cell_pt(&nearest_cell(&p.cells, walker.position).0), What::Place(&p.name));
        }
    }
    let (name, player) = match best {
        Some((_, What::Player(id))) => (None, Some(id.to_string())),
        Some((_, What::Thing(t))) => (Some(thing_label(t, map)), None),
        Some((_, What::Place(name))) => (Some(name.to_string()), None),
        None => (None, None),
    };
    (Some(heading), name, player)
}
/// "the berry bush by the copse"; a building is a place of its own.
fn thing_label(t: &Thing, map: &Map) -> String {
    match t.by {
        Some(p) if map.places[p].id == t.id => map.places[p].name.clone(),
        by => map.label(&t.kind, by),
    }
}

fn came_into_view(was: &Was, viewer: &Player, map: &Map, out: &mut Vec<Told>) {
    if was.inside == viewer.inside && distance(was.position, viewer.position) == 0.0 {
        return;
    }
    let mut nearest: Vec<(String, &Thing, Cell, f64)> = vec![];
    for t in map.things.iter().filter(|t| !t.is_tree() && is_notable(&t.kind)) {
        let leaves = t.kind == "door" && (viewer.is_inside() || was.inside.is_some());
        if leaves || !t.seen(viewer.position, viewer.inside.as_deref()) || t.seen(was.position, was.inside.as_deref()) {
            continue;
        }
        let label = thing_label(t, map);
        let (cell, d) = nearest_cell(&t.cells, viewer.position);
        match nearest.iter_mut().find(|n| n.0 == label) {
            Some(n) if d < n.3 => *n = (label, t, cell, d),
            Some(_) => {}
            None => nearest.push((label, t, cell, d)),
        }
    }
    let room = viewer.inside.as_ref().map(|r| map.area_name(Some(r)).to_string());
    for (thing, t, cell, _) in nearest {
        let named = match t.by {
            Some(p) if map.places[p].id == t.id => thing.clone(),
            by => map.label(TABLES.kinds.get(&t.kind).map_or(&t.kind, |k| &k.seen), by),
        };
        let at = seen_from(viewer.position, cell_pt(&cell));
        out.push(to_one(Event::Seen { viewer: viewer.id.clone(), thing_id: t.id.clone(), thing, named: Some(named), room: room.clone(), at }, &viewer.id));
    }
}

pub fn perception(before: &Before, world: &World, soil: &Soil, map: &Map) -> Vec<Told> {
    let mut out = vec![];
    let ripened: Vec<(usize, &str)> = (soil.plots.iter().enumerate())
        .filter_map(|(i, p)| match &p.cell {
            State::Ripe { crop } if before.unripe.contains(&p.id) => Some((i, crop.as_str())),
            _ => None,
        })
        .collect();
    let back: Vec<&String> = before.bare.iter().filter(|id| world.berries(id) > 0.0).collect();
    for viewer in &world.players {
        let Some(was) = before.player(&viewer.id) else { continue };
        for other in world.players.iter().filter(|o| o.id != viewer.id) {
            let Some(then) = before.player(&other.id) else { continue };
            let walks = other.pathfinding.is_some();
            if then.walking == walks || !viewer.sees(other) || distance(was.position, then.position) > crate::map::PLAYER_RANGE {
                continue;
            }
            let (heading, towards, towards_player) = if walks { ahead_of(other, viewer, world, map) } else { (None, None, None) };
            let event = Event::ActivityChanged {
                viewer: viewer.id.clone(),
                other: other.id.clone(),
                activity: activity(walks).into(),
                was: activity(then.walking).into(),
                at: seen_from(viewer.position, other.position),
                heading: heading.map(String::from),
                towards,
                towards_player,
            };
            out.push(to_one(event, &viewer.id));
        }
        came_into_view(was, viewer, map, &mut out);
        let mut changed = |thing_id: &str, thing: String, change: &str, crop: Option<&str>, cell: Cell| {
            let at = seen_from(viewer.position, cell_pt(&cell));
            out.push(to_one(Event::ThingChanged { viewer: viewer.id.clone(), thing_id: thing_id.into(), thing, change: change.into(), crop: crop.map(String::from), at }, &viewer.id));
        };
        if !back.is_empty() {
            for t in map.things.iter().filter(|t| back.contains(&&t.id) && t.seen(viewer.position, viewer.inside.as_deref())) {
                changed(&t.id, thing_label(t, map), "berries", None, nearest_cell(&t.cells, viewer.position).0);
            }
        }
        if ripened.is_empty() {
            continue;
        }
        for field in soil.in_view(viewer.position, viewer.is_inside()) {
            let ripe: Vec<&(usize, &str)> = field.plots.iter().filter_map(|i| ripened.iter().find(|r| r.0 == *i)).collect();
            let mut told: Vec<&str> = vec![];
            for (_, crop) in &ripe {
                let known = field.plots.iter().any(|i| before.ripe.iter().any(|(id, c)| *id == soil.plots[*i].id && c == crop));
                if told.contains(crop) || known {
                    continue;
                }
                told.push(crop);
                let cells: Vec<Cell> = ripe.iter().filter(|r| r.1 == *crop).map(|r| [soil.plots[r.0].x, soil.plots[r.0].y]).collect();
                changed(&field.id, map.label(crop, map.place_by(&field.cells, None)), "ripe", Some(crop), nearest_cell(&cells, viewer.position).0);
            }
        }
    }
    out
}

/// Players who came into and went out of each other's view between two saves.
pub fn comings_and_goings(before: &World, after: &World) -> Vec<Told> {
    let mut out = vec![];
    let near = |world: &World, me: &Player| -> Vec<usize> { (0..world.players.len()).filter(|i| world.players[*i].id != me.id && distance(me.position, world.players[*i].position) <= crate::map::PLAYER_RANGE).collect() };
    for me in &after.players {
        let Some(was) = before.players.iter().find(|p| p.id == me.id) else { continue };
        let old: Vec<&Player> = near(before, was).into_iter().map(|i| &before.players[i]).collect();
        let now: Vec<&Player> = near(after, me).into_iter().map(|i| &after.players[i]).collect();
        for p in now.iter().filter(|p| !old.iter().any(|o| o.id == p.id) && me.sees(p)) {
            let event = Event::InView {
                viewer: me.id.clone(),
                other: p.id.clone(),
                position: pt(round2(p.position.x), round2(p.position.y)),
                distance: round2(distance(me.position, p.position)),
                direction: compass(me.position, p.position).map(String::from),
                status: "free".into(),
                movement: movement_of(p, me.position),
                controlled_by: "player".into(),
            };
            out.push(to_one(event, &me.id));
        }
        for p in old.iter().filter(|p| !now.iter().any(|n| n.id == p.id)) {
            out.push(to_one(Event::OutOfView { viewer: me.id.clone(), other: p.id.clone() }, &me.id));
        }
    }
    out
}

/// Remembers for each what went out of their view as they moved, and forgets what came back or is long ago.
pub fn remember_seen(before: &Before, world: &mut World, soil: &Soil, map: &Map, at: f64) {
    let all: Vec<Vec<Lately>> = world.players.iter().map(|me| remembered(before, me, world, soil, map, at)).collect();
    for (p, lately) in world.players.iter_mut().zip(all) {
        p.lately = lately;
    }
}
fn remembered(before: &Before, me: &Player, world: &World, soil: &Soil, map: &Map, at: f64) -> Vec<Lately> {
    let Some(was) = before.player(&me.id) else { return vec![] };
    let moved = was.inside != me.inside || was.position != me.position;
    let (then, now) = ((was.position, was.inside.as_deref()), (me.position, me.inside.as_deref()));
    let mut fresh: Vec<Lately> = vec![];
    let thing = |id: &str, kind: &str, cells: Vec<Cell>, area: Option<String>| Lately { what: "thing".into(), id: id.into(), kind: Some(kind.into()), cells: Some(cells), area, at };
    if moved {
        let lost = |t: &Thing| t.seen(then.0, then.1) && !t.seen(now.0, now.1);
        // Of the trees the nearest alone.
        let mut tree: Option<(&Thing, f64)> = None;
        for t in map.things.iter().filter(|t| lost(t)) {
            if !t.is_tree() {
                fresh.push(thing(&t.id, &t.kind, t.cells.clone(), t.area.clone()));
                continue;
            }
            let d = nearest_cell(&t.cells, then.0).1;
            if tree.is_none_or(|b| d < b.1) {
                tree = Some((t, d));
            }
        }
        if let Some((t, _)) = tree {
            fresh.push(thing(TREE, TREE, t.cells.clone(), t.area.clone()));
        }
        for s in &world.stacks {
            let t = Thing { id: s.id.clone(), kind: s.kind.clone(), cells: vec![[s.x, s.y]], near: None, area: s.area.clone(), to: None, leads: None, by: None };
            if lost(&t) {
                fresh.push(thing(&t.id, &t.kind, t.cells.clone(), t.area.clone()));
            }
        }
        for f in soil.in_view(then.0, then.1.is_some()) {
            if !soil.in_view(now.0, now.1.is_some()).any(|g| g.id == f.id) {
                fresh.push(thing(&f.id, "tilled soil", f.cells.clone(), None));
            }
        }
        if let (Some(cell), None) = (map.water_in_view(then.0, then.1.is_some()), map.water_in_view(now.0, now.1.is_some())) {
            fresh.push(thing("water", "water", vec![cell], None));
        }
        if then.1.is_none() {
            for p in map.places.iter().filter(|p| p.seen_from(then.0) && (now.1.is_some() || !p.seen_from(now.0))) {
                fresh.push(Lately { what: "place".into(), id: p.id.clone(), kind: None, cells: None, area: None, at });
            }
        }
    }
    for p in world.players.iter().filter(|p| p.id != me.id) {
        let Some(old) = before.player(&p.id) else { continue };
        if old.inside == was.inside && distance(was.position, old.position) <= crate::map::PLAYER_RANGE && !me.sees(p) {
            fresh.push(Lately { what: "player".into(), id: p.id.clone(), kind: None, cells: Some(vec![cell_of(old.position)]), area: old.inside.clone(), at });
        }
    }
    let in_view_again = |l: &Lately| match l.what.as_str() {
        "player" => world.players.iter().any(|p| p.id == l.id && p.id != me.id && me.sees(p)),
        "place" => !me.is_inside() && map.places.iter().any(|p| p.id == l.id && p.seen_from(me.position)),
        _ => {
            let (kind, cells) = (l.kind.as_deref().unwrap_or(""), l.cells.as_deref().unwrap_or(&[]));
            l.area == me.inside && nearest_cell(cells, me.position).1 <= crate::map::sight_range(crate::tables::height_of(kind), cells.len())
        }
    };
    let mut kept: Vec<Lately> = (me.lately.iter())
        .filter(|l| at - l.at < REMEMBERED_MS && !fresh.iter().any(|f| f.what == l.what && f.id == l.id) && !((moved || l.what == "player") && in_view_again(l)))
        .cloned()
        .collect();
    kept.append(&mut fresh);
    kept
}
