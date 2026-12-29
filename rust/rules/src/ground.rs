//! The ground about someone, by its cells (aiTown/groundView.ts, ground.ts, cells.ts).
use crate::geo::*;
use crate::map::{Map, PLAYER_RANGE};
use crate::soil::Soil;

/// Room for the largest building, w by h.
const ROOM: (usize, usize) = (5, 6);
const PATCHES: usize = 4;
const NOT_COVERED: u8 = 1;
const NOT_IN_GAP: u8 = 2;

/// Counts the cells of a box that are marked, by sums from its corner.
fn counter(cells: &[u8], height: usize, mark: u8) -> impl Fn(usize, usize, usize, usize) -> i32 {
    let width = cells.len() / height;
    let row = height + 1;
    let mut sums = vec![0i32; (width + 1) * row];
    for x in 0..width {
        for y in 0..height {
            let one = i32::from(cells[x * height + y] & mark != 0);
            sums[(x + 1) * row + y + 1] = one + sums[x * row + y + 1] + sums[(x + 1) * row + y] - sums[x * row + y];
        }
    }
    move |x, y, w, h| sums[(x + w) * row + y + h] - sums[x * row + y + h] - sums[(x + w) * row + y] + sums[x * row + y]
}
struct Patch {
    x: (usize, usize),
    y: (usize, usize),
}
/// The largest box of open cells that has room for a building.
fn largest(open: &[bool], height: usize) -> Option<Patch> {
    let (mut best, mut most) = (None, 0);
    let mut run = vec![0usize; height];
    for x in 0..open.len() / height {
        for (y, run) in run.iter_mut().enumerate() {
            *run = if open[x * height + y] { *run + 1 } else { 0 };
        }
        for y0 in 0..height {
            let mut wide = run[y0];
            for y1 in y0..height {
                wide = wide.min(run[y1]);
                if wide < ROOM.0 {
                    break;
                }
                let high = y1 - y0 + 1;
                if high >= ROOM.1 && wide * high > most {
                    most = wide * high;
                    best = Some(Patch { x: (x + 1 - wide, x), y: (y0, y1) });
                }
            }
        }
    }
    best
}
/// Where there is room to build, of what is about someone, as shapes in words.
pub fn open_patches(at: Point, map: &Map, soil: &Soil) -> Vec<String> {
    let ([x, y], r) = (cell_of(at), PLAYER_RANGE as i32);
    let (x0, y0) = (x - r - 1, y - r - 1);
    let (width, height) = ((2 * r + 2) as usize + ROOM.0, (2 * r + 2) as usize + ROOM.1);
    let mut unfit = vec![NOT_COVERED | NOT_IN_GAP; width * height];
    for cx in x0.max(0)..=(x0 + width as i32 - 1).min(map.town_width - 1) {
        for cy in y0.max(0)..=(y0 + height as i32 - 1).min(map.height - 1) {
            if !map.is_kept(cx, cy) && map.walkable(cx, cy) && !map.has_thing(cx, cy) {
                unfit[(cx - x0) as usize * height + (cy - y0) as usize] = if map.is_grassy(cx, cy) { 0 } else { NOT_COVERED };
            }
        }
    }
    for p in &soil.plots {
        let (cx, cy) = (p.x - x0, p.y - y0);
        if cx >= 0 && cy >= 0 && (cx as usize) < width && (cy as usize) < height {
            unfit[cx as usize * height + cy as usize] |= NOT_COVERED;
        }
    }
    let (covering, in_gap) = (counter(&unfit, height, NOT_COVERED), counter(&unfit, height, NOT_IN_GAP));
    let (w, h) = ROOM;
    let mut open = vec![false; unfit.len()];
    for x in 1..width - w {
        for y in 1..height - h {
            if covering(x, y, w, h) == 0 && in_gap(x - 1, y - 1, w + 2, h + 2) == 0 {
                (x..x + w).for_each(|c| open[c * height + y..c * height + y + h].fill(true));
            }
        }
    }
    let mut told = vec![];
    while told.len() < PATCHES {
        let Some(Patch { x, y }) = largest(&open, height) else { break };
        (x.0..=x.1).for_each(|c| open[c * height + y.0..=c * height + y.1].fill(false));
        let cells: Vec<Cell> = (x.0..=x.1).flat_map(|x| (y.0..=y.1).map(move |y| [x as i32, y as i32])).map(|c| [c[0] + x0, c[1] + y0]).collect();
        told.push(shape_text(&cells));
    }
    told
}
pub fn is_near(from: Point, c: &Cell) -> bool {
    distance(from, cell_pt(c)) <= PLAYER_RANGE
}
/// The open water about someone, and the trees; none: there is none.
pub fn water_and_trees(at: Point, map: &Map) -> (Option<String>, Option<String>) {
    let ([x, y], r) = (cell_of(at), PLAYER_RANGE as i32);
    let mut water = vec![];
    for cy in (y - r).max(0)..=(y + r).min(map.height - 1) {
        for cx in (x - r).max(0)..=(x + r).min(map.town_width - 1) {
            if map.is_water(cx, cy) && is_near(at, &[cx, cy]) {
                water.push([cx, cy]);
            }
        }
    }
    let trees: Vec<Cell> = map.things.iter().filter(|t| t.is_tree()).flat_map(|t| t.cells.iter().filter(|c| is_near(at, c)).copied()).collect();
    let told = |cells: Vec<Cell>| (!cells.is_empty()).then(|| where_text(&cells));
    (told(water), told(trees))
}
