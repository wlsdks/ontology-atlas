//! Parts the discs that overlap where concepts were set down. Each round compares every disc with
//! the later ones near it, in order, and pushes a pair that overlaps apart along the line between
//! them; a held disc never moves.
//!
//! `separate` does the same for the Flat map and for a crowd a chip folds. What these maps show is
//! parted here because a packed crowd grows the smallest difference round after round: only this
//! arithmetic and order leave every concept where the map has always drawn it.
#![expect(
    clippy::indexing_slicing,
    reason = "every index is below the disc count this module was handed; the caller runs a layout inside catch_unwind"
)]

use std::collections::HashMap;
use std::f64::consts::TAU;

use libm::{cos, floor, sin};

use crate::seed::hypot;
use crate::stop::Stop;

/// Room between two discs once parted, and the rounds that part them.
pub(super) const GAP: f64 = 6.0;
pub(super) const ROUNDS: u32 = 60;
/// How far a disc's own pushes may carry it in its turn before its near ones are read again.
const SLACK: f64 = 8.0;
/// Discs compared between two questions whether to stop.
const ROWS_BETWEEN_STOPS: usize = 512;

#[derive(Clone, Copy, Debug)]
pub(super) struct Disc<'a> {
    pub id: &'a str,
    pub x: f64,
    pub y: f64,
    pub r: f64,
    /// Others move round it.
    pub held: bool,
}

/// The discs by square cell, each cell's in order.
struct Cells {
    size: f64,
    of: Vec<(i64, i64)>,
    held: HashMap<(i64, i64), Vec<usize>>,
}

impl Cells {
    /// O(discs).
    fn fill(&mut self, discs: &[Disc<'_>]) {
        self.held.values_mut().for_each(Vec::clear);
        self.of.clear();
        for (at, disc) in discs.iter().enumerate() {
            let cell = (cell_of(disc.x, self.size), cell_of(disc.y, self.size));
            self.of.push(cell);
            self.held.entry(cell).or_default().push(at);
        }
    }

    /// Puts into `near` the discs after `from`, in order, that `one` may have to part from: those of
    /// its own cell and the eight round it that its pushes could bring within reach.
    fn near(&self, discs: &[Disc<'_>], one: usize, from: usize, near: &mut Vec<usize>) {
        near.clear();
        let (x, y) = self.of[one];
        let disc = &discs[one];
        for dx in -1..=1 {
            for dy in -1..=1 {
                let Some(cell) = (self.held).get(&(x.saturating_add(dx), y.saturating_add(dy)))
                else {
                    continue;
                };
                for &at in &cell[cell.partition_point(|&at| at <= from)..] {
                    let other = &discs[at];
                    let (dx, dy) = (other.x - disc.x, other.y - disc.y);
                    let reach = disc.r + other.r + GAP + 1.0 + SLACK;
                    if dx * dx + dy * dy < reach * reach {
                        near.push(at);
                    }
                }
            }
        }
        near.sort_unstable();
    }
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "a place over a cell is far below 2^53, and a float cast saturates"
)]
fn cell_of(value: f64, size: f64) -> i64 {
    floor(value / size) as i64
}

/// The way two discs at one place part, which their ids alone decide.
fn way_apart(a: &str, b: &str) -> (f64, f64) {
    let pair = a
        .encode_utf16()
        .chain([u16::from(b'|')])
        .chain(b.encode_utf16());
    let hash = pair.fold(0_i32, |hash, unit| {
        hash.wrapping_mul(31).wrapping_add(i32::from(unit))
    });
    let angle = f64::from(hash.unsigned_abs() % 1000) / 1000.0 * TAU;
    (cos(angle), sin(angle))
}

/// Parts `discs[a]` and `discs[b]` if they overlap; whether either moved.
fn part(discs: &mut [Disc<'_>], a: usize, b: usize) -> bool {
    let (one, other) = (&discs[a], &discs[b]);
    if one.held && other.held {
        return false;
    }
    let need = one.r + other.r + GAP;
    let (mut dx, mut dy) = (other.x - one.x, other.y - one.y);
    // A square saves the root of most pairs; the unit keeps its rounding out of the answer.
    if dx * dx + dy * dy >= (need + 1.0) * (need + 1.0) {
        return false;
    }
    let mut distance = hypot(dx, dy);
    if distance >= need {
        return false;
    }
    if distance == 0.0 {
        (dx, dy) = way_apart(one.id, other.id);
        distance = 1.0;
    }
    let push = (need - distance) / 2.0;
    let (x, y) = (dx / distance * push, dy / distance * push);
    let (back, forth) = match (one.held, other.held) {
        (true, _) => (0.0, 2.0),
        (_, true) => (2.0, 0.0),
        _ => (1.0, 1.0),
    };
    discs[a].x -= x * back;
    discs[a].y -= y * back;
    discs[b].x += x * forth;
    discs[b].y += y * forth;
    true
}

/// Parts `discs` in place. O(rounds · discs · near ones); a round that moves nothing is the last.
/// Ends early, with the discs part way, once stopped.
pub(super) fn unpile(discs: &mut [Disc<'_>], largest: f64, stop: &Stop<'_>) {
    let mut cells = Cells {
        // Twice the largest reach, so no round's pushes bring in a disc from beyond the next cell.
        size: ((2.0 * largest + GAP) * 2.0).max(1.0),
        of: Vec::with_capacity(discs.len()),
        held: HashMap::new(),
    };
    let mut near = Vec::new();
    for _ in 0..ROUNDS {
        cells.fill(discs);
        let mut moved = false;
        for a in 0..discs.len() {
            if a % ROWS_BETWEEN_STOPS == 0 && stop.now() {
                return;
            }
            cells.near(discs, a, a, &mut near);
            let (mut x, mut y) = (discs[a].x, discs[a].y);
            let mut next = 0;
            while let Some(&b) = near.get(next) {
                next += 1;
                if !part(discs, a, b) {
                    continue;
                }
                moved = true;
                if (discs[a].x - x).abs().max((discs[a].y - y).abs()) * 2.0 > SLACK {
                    cells.near(discs, a, b, &mut near);
                    (x, y) = (discs[a].x, discs[a].y);
                    next = 0;
                }
            }
        }
        if !moved {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn crowd(count: u32) -> Vec<(String, f64, f64)> {
        (0..count)
            .map(|k| {
                let at = f64::from(k);
                (format!("n{k}"), (at * 7.3) % 190.0, (at * 13.7) % 160.0)
            })
            .collect()
    }

    fn discs(crowd: &[(String, f64, f64)]) -> Vec<Disc<'_>> {
        (crowd.iter().zip(0_u32..))
            .map(|((id, x, y), k)| Disc {
                id,
                x: *x,
                y: *y,
                r: f64::from(5 + k % 3 * 4),
                held: k % 17 == 0,
            })
            .collect()
    }

    /// What the slack leaves out never overlaps: a packed crowd parts as when each disc is compared
    /// with every later one of the cells round it.
    #[test]
    fn near_discs_alone_part_as_all_of_the_cells_round_them_do() {
        let crowd = crowd(900);
        let mut near = discs(&crowd);
        unpile(&mut near, 13.0, &Stop::never());
        let mut all = discs(&crowd);
        let size = (2.0 * 13.0 + GAP) * 2.0;
        for _ in 0..ROUNDS {
            let cells: Vec<_> = (all.iter())
                .map(|d| (cell_of(d.x, size), cell_of(d.y, size)))
                .collect();
            for a in 0..all.len() {
                for b in a + 1..all.len() {
                    let (dx, dy) = (cells[a].0 - cells[b].0, cells[a].1 - cells[b].1);
                    if dx.abs() <= 1 && dy.abs() <= 1 {
                        part(&mut all, a, b);
                    }
                }
            }
        }
        let places = |discs: &[Disc<'_>]| discs.iter().map(|d| (d.x, d.y)).collect::<Vec<_>>();
        assert_eq!(places(&near), places(&all));
        assert_ne!(places(&near), places(&discs(&crowd)));
    }

    #[test]
    fn two_discs_at_one_place_part_and_a_held_one_stays() {
        let at = |id, held| Disc {
            id,
            x: 3.0,
            y: 4.0,
            r: 5.0,
            held,
        };
        let mut pair = [at("a", true), at("b", false)];
        unpile(&mut pair, 5.0, &Stop::never());
        assert_eq!((pair[0].x, pair[0].y), (3.0, 4.0));
        assert!((hypot(pair[1].x - 3.0, pair[1].y - 4.0) - 16.0).abs() < 1e-9);
    }
}
