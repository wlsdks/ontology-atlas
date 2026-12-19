//! Where what a chip folds stands, worked out before anyone opens it, so a chip that opens moves
//! nothing. Nothing a chip opens overlaps the rest of what it opens, what is shown, or what the
//! chips above it opened.
//!
//! Pushing does this while concepts overlap one other each or fewer, and then no two chips overlap
//! either. Fuller crowds never push clear, so there each concept that stands on another takes the
//! nearest free spot. It looks no farther than one and a half of its crowd's width: a large folder
//! folds more than fits round its parents, and there two open crowds may lie over each other rather
//! than stand far from what holds them.
#![expect(
    clippy::indexing_slicing,
    reason = "every place, chip and cell index is below a count made here; the caller runs a layout inside catch_unwind"
)]
#![expect(
    clippy::cast_possible_truncation,
    reason = "a cell number is far below 2^53, and a float cast saturates"
)]

use std::f64::consts::SQRT_2;
use std::mem::replace;

use libm::{ceil, floor, round, sqrt};

use super::number;
use super::unpile::{GAP, ROUNDS};
use crate::seed::hypot;
use crate::separate::{separate_unless_stopped, Body};
use crate::stop::Stop;
use crate::Point;

/// How far a concept looks for a free spot, in widths of its own crowd.
const REACH: f64 = 1.5;

/// One concept of the map.
pub(super) struct Standing<'a> {
    pub id: &'a str,
    pub r: f64,
    pub parent: Option<usize>,
    /// Shown while every chip is closed: the folded go round it.
    pub shown: bool,
}

/// What one chip opens: the children of a crowded concept, and theirs down to the next crowd.
struct Chip {
    parent: usize,
    /// The chip that opens `parent`; `None` where it is shown.
    above: Option<usize>,
    members: Vec<usize>,
}

/// The chips, each after the one above it; a parent of more than `fan_most` is a crowd.
/// O(concepts).
fn chips(all: &[Standing<'_>], fan_most: usize) -> Vec<Chip> {
    let mut children = vec![Vec::new(); all.len()];
    for (at, one) in all.iter().enumerate() {
        if let (Some(parent), false) = (one.parent, one.shown) {
            children[parent].push(at);
        }
    }
    let chip = |parent, above| Chip {
        parent,
        above,
        members: Vec::new(),
    };
    let shown = (0..all.len()).filter(|&at| all[at].shown && !children[at].is_empty());
    let mut chips: Vec<Chip> = shown.map(|parent| chip(parent, None)).collect();
    let mut seen = vec![false; all.len()];
    let mut next = 0;
    while next < chips.len() {
        let mut holders = vec![chips[next].parent];
        let mut members = Vec::new();
        while let Some(holder) = holders.pop() {
            for &child in &children[holder] {
                // A ring of containment comes back to itself.
                if replace(&mut seen[child], true) {
                    continue;
                }
                members.push(child);
                if children[child].len() > fan_most {
                    chips.push(chip(child, Some(next)));
                } else {
                    holders.push(child);
                }
            }
        }
        members.sort_unstable();
        chips[next].members = members;
        next += 1;
    }
    chips
}

#[expect(
    clippy::cast_precision_loss,
    reason = "a cell number is far below 2^53"
)]
const fn float(cell: i64) -> f64 {
    cell as f64
}

/// Squares about the points a whole number of `size` from the origin, as far out as `half` of them.
struct Grid {
    size: f64,
    half: i64,
}

impl Grid {
    fn new(size: f64, reach: f64) -> Self {
        let half = ceil(reach / size) as i64 + 1;
        Grid { size, half }
    }

    fn count(&self) -> usize {
        usize::try_from((2 * self.half + 1).pow(2)).unwrap_or(0)
    }

    fn of(&self, at: Point) -> (i64, i64) {
        (
            round(at.x / self.size) as i64,
            round(at.y / self.size) as i64,
        )
    }

    fn middle(&self, (x, y): (i64, i64)) -> Point {
        Point {
            x: float(x) * self.size,
            y: float(y) * self.size,
        }
    }

    /// `None` beyond the edge.
    fn index(&self, (x, y): (i64, i64)) -> Option<usize> {
        let side = 2 * self.half + 1;
        let inside = x.abs() <= self.half && y.abs() <= self.half;
        let at = (y + self.half) * side + x + self.half;
        usize::try_from(at).ok().filter(|_| inside)
    }
}

/// The cells `ring` away from `(x, y)` along either axis.
fn ring_round((x, y): (i64, i64), ring: i64) -> impl Iterator<Item = (i64, i64)> {
    let rows = (-ring..=ring).flat_map(move |along| [(along, -ring), (along, ring)]);
    let columns = (1 - ring..ring).flat_map(move |along| [(-ring, along), (ring, along)]);
    let steps = rows
        .chain(columns)
        .take(if ring == 0 { 1 } else { usize::MAX });
    steps.map(move |(dx, dy)| (x + dx, y + dy))
}

struct Placed {
    at: Point,
    r: f64,
    /// The chip that opens it; `None` for what is shown.
    chip: Option<usize>,
}

/// What stands so far, by cell. A cell is as wide as two of the largest side by side, so whatever
/// overlaps a disc is in its cell or the eight round it.
struct Cells {
    grid: Grid,
    held: Vec<Vec<Placed>>,
}

impl Cells {
    fn new(all: &[Standing<'_>], reach: f64) -> Self {
        let largest = all.iter().map(|one| one.r).fold(0.0, f64::max);
        let grid = Grid::new(2.0 * largest + GAP, reach);
        let held = (0..grid.count()).map(|_| Vec::new()).collect();
        Cells { grid, held }
    }

    fn put(&mut self, placed: Placed) {
        if let Some(cell) = self.grid.index(self.grid.of(placed.at)) {
            self.held[cell].push(placed);
        }
    }

    /// What stands nearer a disc at `at` than `gap` allows.
    fn overlapping(&self, at: Point, r: f64, gap: f64) -> impl Iterator<Item = &Placed> {
        let (x, y) = self.grid.of(at);
        let around = (-1..=1).flat_map(move |dy| (-1..=1).map(move |dx| (x + dx, y + dy)));
        let cells = around.filter_map(|cell| self.grid.index(cell));
        cells
            .flat_map(|cell| &self.held[cell])
            .filter(move |other| {
                let need = r + other.r + gap;
                let (dx, dy) = (other.at.x - at.x, other.at.y - at.y);
                dx * dx + dy * dy < need * need
            })
    }
}

/// How far from the origin anything stands.
fn farthest(places: &[Point]) -> f64 {
    let edge = |at: &Point| at.x.abs().max(at.y.abs());
    places.iter().map(edge).fold(0.0, f64::max)
}

/// Whether more than `most` pairs stand nearer than `gap`, but for those both shown.
/// O(concepts + near pairs).
fn overlap(all: &[Standing<'_>], places: &[Point], gap: f64, most: usize) -> bool {
    let mut cells = Cells::new(all, farthest(places));
    let mut pairs = 0;
    for (one, &at) in all.iter().zip(places) {
        let chip = (!one.shown).then_some(0);
        let near = cells.overlapping(at, one.r, gap);
        pairs += near.filter(|other| other.chip.or(chip).is_some()).count();
        if pairs > most {
            return true;
        }
        cells.put(Placed { at, r: one.r, chip });
    }
    false
}

/// Where a disc of one radius may stand when its own place is taken: side by side on a lattice.
struct Spots {
    r: f64,
    grid: Grid,
    taken: Vec<bool>,
}

impl Spots {
    /// One lattice a radius among the folded.
    fn of_each_radius(all: &[Standing<'_>], reach: f64) -> Vec<Self> {
        let mut radii: Vec<f64> = (all.iter().filter(|one| !one.shown))
            .map(|one| one.r)
            .collect();
        radii.sort_by(f64::total_cmp);
        radii.dedup();
        let spots = radii.into_iter().map(|r| {
            let grid = Grid::new(2.0 * r + GAP, reach);
            let taken = vec![false; grid.count()];
            Spots { r, grid, taken }
        });
        spots.collect()
    }

    fn take(&mut self, placed: &Placed) {
        let need = self.r + placed.r + GAP;
        let (x, y) = self.grid.of(placed.at);
        let reach = ceil(need / self.grid.size) as i64;
        for cell in (0..=reach).flat_map(|ring| ring_round((x, y), ring)) {
            let spot = self.grid.middle(cell);
            let (dx, dy) = (spot.x - placed.at.x, spot.y - placed.at.y);
            if dx * dx + dy * dy < need * need {
                if let Some(cell) = self.grid.index(cell) {
                    self.taken[cell] = true;
                }
            }
        }
    }

    /// The spot nearest `to` that `free` allows, within `most`; none is nearer than `least`.
    /// O(spots between the two).
    fn nearest(
        &self,
        to: Point,
        (least, most): (f64, f64),
        free: impl Fn(usize, Point) -> bool,
    ) -> Option<(Point, f64)> {
        let middle = self.grid.of(to);
        let mut best = None;
        let mut near = most;
        // A ring's spots stand between its number less a half, and root two of it plus a half.
        let mut ring = (floor(least / self.grid.size / SQRT_2 - 0.5) as i64).max(0);
        while (float(ring) - 0.5) * self.grid.size <= near && ring <= 2 * self.grid.half {
            for cell in ring_round(middle, ring) {
                let Some(index) = self.grid.index(cell) else {
                    continue;
                };
                let spot = self.grid.middle(cell);
                let away = hypot(spot.x - to.x, spot.y - to.y);
                if away < near && free(index, spot) {
                    best = Some((spot, away));
                    near = away;
                }
            }
            ring += 1;
        }
        best
    }
}

fn push_clear(all: &[Standing<'_>], places: &mut [Point], stop: &Stop<'_>) {
    let body = |(one, at): (&Standing<'_>, &Point)| Body {
        id: one.id.to_string(),
        x: at.x,
        y: at.y,
        r: one.r,
        fixed: one.shown,
    };
    let mut bodies: Vec<Body> = all.iter().zip(places.iter()).map(body).collect();
    separate_unless_stopped(&mut bodies, GAP, ROUNDS, stop);
    for (place, body) in places.iter_mut().zip(bodies) {
        *place = Point {
            x: body.x,
            y: body.y,
        };
    }
}

/// Sets the folded down chip by chip, each on its own place where that is clear.
/// O(folded · spots within a crowd's reach).
fn set_down(all: &[Standing<'_>], places: &mut [Point], fan_most: usize, stop: &Stop<'_>) {
    let chips = chips(all, fan_most);
    let largest = all.iter().map(|one| one.r).fold(0.0, f64::max);
    // Room for every concept side by side beyond the farthest.
    let reach = farthest(places) + (2.0 * largest + GAP) * (sqrt(number(all.len())) + 1.0);
    let mut cells = Cells::new(all, reach);
    let mut lattices = Spots::of_each_radius(all, reach);
    let put = |cells: &mut Cells, lattices: &mut [Spots], placed: Placed| {
        lattices.iter_mut().for_each(|spots| spots.take(&placed));
        cells.put(placed);
    };
    for (one, &at) in all.iter().zip(places.iter()).filter(|(one, _)| one.shown) {
        let placed = Placed {
            at,
            r: one.r,
            chip: None,
        };
        put(&mut cells, &mut lattices, placed);
    }
    let seeds = places.to_vec();
    for (number, chip) in chips.iter().enumerate() {
        let (from, to) = (seeds[chip.parent], places[chip.parent]);
        let away = |&at: &usize| hypot(seeds[at].x - from.x, seeds[at].y - from.y);
        let reach = chip.members.iter().map(away).fold(0.0, f64::max) * REACH;
        let above: Vec<usize> =
            std::iter::successors(chip.above, |&chip| chips[chip].above).collect();
        // On the map whenever this chip is open.
        let in_view =
            |chip: Option<usize>| chip.is_none_or(|chip| chip == number || above.contains(&chip));
        // Where a free spot of each lattice was last looked for and how far off the nearest was.
        // Spots only fill, so none is nearer now.
        let mut looked: Vec<Option<(Point, f64)>> = vec![None; lattices.len()];
        for &member in &chip.members {
            if stop.now() {
                return;
            }
            // It comes along where its parent was moved.
            let own = Point {
                x: seeds[member].x + to.x - from.x,
                y: seeds[member].y + to.y - from.y,
            };
            let r = all[member].r;
            let clear_in_view = |at: Point| {
                !cells
                    .overlapping(at, r, GAP)
                    .any(|other| in_view(other.chip))
            };
            let mut at = own;
            let lattice = (lattices.iter()).position(|spots| spots.r.total_cmp(&r).is_eq());
            if let (Some(lattice), true) =
                (lattice, cells.overlapping(own, r, GAP).next().is_some())
            {
                let spots = &lattices[lattice];
                let least = looked[lattice].map_or(0.0, |(from, away)| {
                    away - hypot(from.x - own.x, from.y - own.y)
                });
                let free = spots.nearest(own, (least, reach), |spot, _| !spots.taken[spot]);
                looked[lattice] = Some((own, free.map_or(reach, |(_, away)| away)));
                let found = match free {
                    None if !clear_in_view(own) => {
                        spots.nearest(own, (0.0, f64::INFINITY), |_, at| clear_in_view(at))
                    }
                    free => free,
                };
                at = found.map_or(own, |(at, _)| at);
            }
            places[member] = at;
            let placed = Placed {
                at,
                r,
                chip: Some(number),
            };
            put(&mut cells, &mut lattices, placed);
        }
    }
}

/// Moves what is folded clear, in place. What is shown never moves.
pub(super) fn part_folded(
    all: &[Standing<'_>],
    places: &mut [Point],
    fan_most: usize,
    stop: &Stop<'_>,
) {
    if !overlap(all, places, GAP, all.len()) {
        push_clear(all, places, stop);
        // The last rounds close in on the gap and may never reach it.
        if !overlap(all, places, GAP / 2.0, 0) {
            return;
        }
    }
    set_down(all, places, fan_most, stop);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A project shown, `crowds` crowded concepts round it and `each` in each of them, all folded,
    /// every crowd a spiral whose turns stand `apart`. The last crowd holds another.
    fn crowded(
        crowds: usize,
        each: usize,
        apart: f64,
    ) -> (Vec<(String, Option<usize>)>, Vec<Point>) {
        let mut all = vec![("p".to_string(), None)];
        let mut places = vec![Point { x: 0.0, y: 0.0 }];
        let mut round_of = |parent: usize, count: usize, name: &str| {
            for k in 0..count {
                let (turn, out) = (number(k) * 2.4, apart * sqrt(number(k) + 1.0));
                let from = places[parent];
                all.push((format!("{name}{k}"), Some(parent)));
                places.push(Point {
                    x: from.x + libm::cos(turn) * out,
                    y: from.y + libm::sin(turn) * out,
                });
            }
        };
        round_of(0, crowds, "c");
        for crowd in 1..=crowds {
            round_of(crowd, each, &format!("e{crowd}-"));
        }
        round_of(crowds + crowds * each, each, "deep");
        (all, places)
    }

    fn standing(all: &[(String, Option<usize>)]) -> Vec<Standing<'_>> {
        let one = |(id, parent): &'_ (String, Option<usize>)| (id.len(), *parent);
        (all.iter().map(|named| (named, one(named))))
            .map(|((id, _), (length, parent))| Standing {
                id,
                r: if length % 2 == 0 { 11.0 } else { 7.0 },
                parent,
                shown: parent.is_none(),
            })
            .collect()
    }

    #[test]
    fn a_crowd_too_full_to_push_clear_still_opens_clear_of_itself_and_of_what_is_shown() {
        let (named, seeds) = crowded(30, 40, 14.0);
        let all = standing(&named);
        assert!(overlap(&all, &seeds, GAP, all.len()));
        let mut places = seeds.clone();
        part_folded(&all, &mut places, 12, &Stop::never());
        assert_eq!((places[0].x, places[0].y), (seeds[0].x, seeds[0].y));
        let chips = chips(&all, 12);
        assert_eq!(chips.len(), 32);
        for (number, chip) in chips.iter().enumerate() {
            let mut open = vec![0];
            let up = std::iter::successors(Some(number), |&chip| chips[chip].above);
            open.extend(up.flat_map(|chip| chips[chip].members.iter().copied()));
            let some = |from: &[Point]| open.iter().map(|&at| from[at]).collect::<Vec<_>>();
            let of: Vec<Standing<'_>> = (open.iter())
                .map(|&at| Standing {
                    shown: false,
                    ..all[at]
                })
                .collect();
            assert!(
                !overlap(&of, &some(&places), GAP, 0),
                "{}",
                all[chip.parent].id
            );
        }
    }

    #[test]
    fn chips_that_fit_are_all_clear_of_each_other() {
        let (named, mut places) = crowded(3, 16, 40.0);
        let all = standing(&named);
        assert!(overlap(&all, &places, 0.0, 0) && !overlap(&all, &places, GAP, all.len()));
        part_folded(&all, &mut places, 12, &Stop::never());
        assert!(!overlap(&all, &places, GAP / 2.0, 0));
    }

    /// The large concept finds its nearest room far off; the small one after it has room close by.
    #[test]
    fn how_far_a_large_concept_looked_does_not_send_a_small_one_away() {
        let concept = |id, r, parent: Option<usize>| Standing {
            id,
            r,
            parent,
            shown: parent.is_none(),
        };
        let all = [
            concept("project", 20.0, None),
            concept("large", 40.0, Some(0)),
            concept("small", 5.0, Some(0)),
            concept("edge", 5.0, Some(0)),
        ];
        let at = |x| Point { x, y: 0.0 };
        let mut places = vec![at(0.0), at(10.0), at(10.0), at(200.0)];
        set_down(&all, &mut places, 12, &Stop::never());
        let moved = |at: Point| hypot(at.x - 10.0, at.y);
        assert!(moved(places[1]) > 60.0);
        assert!(moved(places[2]) < 25.0, "{}", moved(places[2]));
    }

    /// The rings skipped hold no spot nearer than what is known to be taken.
    #[test]
    fn a_search_that_starts_farther_out_finds_the_same_spot() {
        let (named, places) = crowded(6, 30, 14.0);
        let all = standing(&named);
        let mut spots = Spots::of_each_radius(&all, 2_000.0).remove(0);
        for (one, &at) in all.iter().zip(&places) {
            let r = one.r;
            spots.take(&Placed { at, r, chip: None });
        }
        let free = |index: usize, _: Point| !spots.taken[index];
        for &from in places.iter().step_by(7) {
            let whole = spots.nearest(from, (0.0, 1_500.0), free).expect("a spot");
            let skipped = spots.nearest(from, (whole.1, 1_500.0), free);
            let skipped = skipped.expect("the same spot");
            assert_eq!((skipped.0.x, skipped.0.y), (whole.0.x, whole.0.y));
        }
    }
}
