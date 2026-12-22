//! Discs pushed apart until none overlap, each looking only at the cells its reach touches.
#![expect(
    clippy::indexing_slicing,
    reason = "a bucket is masked to the table's size, and a point is one of those the grid holds"
)]

use std::ops::Range;

use super::Point3;
use super::octree::{COINCIDENT_SQUARED, add, minus, parting, squared};
use crate::stop::Stop;

const NO_POINT: u32 = u32::MAX;

#[derive(Default)]
pub(super) struct CollisionGrid {
    cell_size: f64,
    /// The first point of each bucket; its length is a power of two.
    buckets: Vec<u32>,
    /// The next point of the same bucket.
    next: Vec<u32>,
    cells: Vec<[i32; 3]>,
}

impl CollisionGrid {
    fn bucket_of(&self, [x, y, z]: [i32; 3]) -> usize {
        let mixed =
            x.wrapping_mul(73_856_093) ^ y.wrapping_mul(19_349_663) ^ z.wrapping_mul(83_492_791);
        mixed.cast_unsigned() as usize & (self.buckets.len() - 1)
    }

    /// O(n), keeping its storage.
    pub(super) fn build(&mut self, points: &[Point3], cell_size: f64) {
        self.cell_size = cell_size;
        self.buckets.clear();
        self.buckets
            .resize((points.len() * 2).next_power_of_two().max(16), NO_POINT);
        self.next.clear();
        self.cells.clear();
        for (i, p) in (0_u32..).zip(points) {
            let cell = p.map(|at| (at / cell_size).floor() as i32);
            let bucket = self.bucket_of(cell);
            self.cells.push(cell);
            self.next.push(self.buckets[bucket]);
            self.buckets[bucket] = i;
        }
    }

    /// Adds every pair point `i` may have to part from to `pairs`: the smaller discs in the cells
    /// its reach touches, the later of two equal ones counting as the smaller, so each pair is met
    /// once. Cells are read as they were when the grid was built, so a list holds good while the
    /// pairs before it move. O(cells in reach + points in them).
    pub(super) fn pairs_of(&self, i: u32, radius: &[f64], pairs: &mut Vec<(u32, u32)>) {
        let own = radius[i as usize];
        let reach = (2.0 * own / self.cell_size).ceil() as i32;
        let [cx, cy, cz] = self.cells[i as usize];
        // A cell far out is held at the edge of `i32`, so the cells in reach stop there too.
        let around = |at: i32| at.saturating_sub(reach)..=at.saturating_add(reach);
        for z in around(cz) {
            for y in around(cy) {
                for x in around(cx) {
                    let mut q = self.buckets[self.bucket_of([x, y, z])];
                    while q != NO_POINT {
                        let j = q;
                        q = self.next[j as usize];
                        let other = radius[j as usize];
                        let smaller = other < own || (other == own && j > i);
                        if smaller && self.cells[j as usize] == [x, y, z] {
                            pairs.push((i, j));
                        }
                    }
                }
            }
        }
    }
}

/// The most pairs one list holds before the rest of its points wait, a quarter of a megabyte. The
/// longest lists of folders of 2,000 to 20,000 files in several domains hold 7,000 to 21,000.
const PAIRS_HELD: usize = 1 << 15;

/// The pairs of a run of points, as many as may be held at once.
#[derive(Default)]
pub(super) struct Held {
    pairs: Vec<(u32, u32)>,
    /// The points whose pairs are not listed yet.
    left: Range<u32>,
}

impl Held {
    /// Lists the pairs of `points` from the first on, until they are all listed or [`PAIRS_HELD`]
    /// are. O(pairs listed), holding one point's pairs more than that at most.
    pub(super) fn list(&mut self, grid: &CollisionGrid, points: Range<u32>, radius: &[f64]) {
        self.pairs.clear();
        self.left = points;
        while self.pairs.len() < PAIRS_HELD {
            let Some(i) = self.left.next() else { return };
            grid.pairs_of(i, radius, &mut self.pairs);
        }
    }

    /// Parts every pair of the run, listing those still left as it goes, in the order one list of
    /// them all would have. `None` when stopped.
    pub(super) fn separate(
        &mut self,
        grid: &CollisionGrid,
        points: &mut [Point3],
        radius: &[f64],
        relax: f64,
        stop: &Stop<'_>,
    ) -> Option<()> {
        loop {
            separate(&self.pairs, points, radius, relax);
            if self.left.is_empty() {
                return Some(());
            }
            if stop.now() {
                return None;
            }
            self.list(grid, self.left.clone(), radius);
        }
    }

    #[cfg(test)]
    pub(super) fn bytes(&self) -> usize {
        self.pairs.capacity() * size_of::<(u32, u32)>()
    }
}

/// Pushes the two points of each pair apart by `relax` of their overlap. Each pair sees where the
/// ones before it went, so the pairs keep their order.
pub(super) fn separate(pairs: &[(u32, u32)], points: &mut [Point3], radius: &[f64], relax: f64) {
    for &(i, j) in pairs {
        let (i, j) = (i as usize, j as usize);
        let mut away = minus(points[i], points[j]);
        let mut d2 = squared(away);
        let want = radius[i] + radius[j];
        if d2 >= want * want {
            continue;
        }
        if d2 < COINCIDENT_SQUARED {
            away = parting(i, j);
            d2 = squared(away);
        }
        let d = d2.sqrt();
        let push = ((want - d) / d) * relax * 0.5;
        add(&mut points[i], away, push);
        add(&mut points[j], away, -push);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CELL: f64 = 4.0;

    /// A lattice of discs nudged off it, one in twenty three times as wide.
    fn crowd(side: usize) -> (Vec<Point3>, Vec<f64>) {
        let step = |k: usize| (k % 7) as f64 * 0.4 - 1.0;
        let cube = side * side * side;
        let points = (0..cube)
            .map(|i| {
                let at = [i % side, i / side % side, i / side / side];
                [step(i), step(i * 3), step(i * 5)]
                    .into_iter()
                    .zip(at)
                    .map(|(nudge, k)| k as f64 * 3.5 - 12.0 + nudge)
                    .collect::<Vec<_>>()
                    .try_into()
                    .unwrap()
            })
            .collect();
        let radius = (0..cube).map(|i| if i % 20 == 0 { 6.0 } else { 2.0 });
        (points, radius.collect())
    }

    fn pairs(points: &[Point3], radius: &[f64]) -> Vec<(u32, u32)> {
        let mut grid = CollisionGrid::default();
        grid.build(points, CELL);
        let mut found = Vec::new();
        (0_u32..)
            .take(points.len())
            .for_each(|i| grid.pairs_of(i, radius, &mut found));
        found
    }

    #[test]
    fn every_overlapping_pair_is_found_once() {
        let (points, radius) = crowd(7);
        let overlaps = |&(i, j): &(u32, u32)| {
            let (i, j) = (i as usize, j as usize);
            squared(minus(points[i], points[j])).sqrt() < radius[i] + radius[j]
        };
        let mut found: Vec<(u32, u32)> = pairs(&points, &radius)
            .into_iter()
            .filter(overlaps)
            .map(|(i, j)| (i.min(j), i.max(j)))
            .collect();
        found.sort_unstable();
        let count = u32::try_from(points.len()).unwrap();
        let every: Vec<(u32, u32)> = (0..count)
            .flat_map(|i| (i + 1..count).map(move |j| (i, j)))
            .filter(overlaps)
            .collect();
        assert!(!every.is_empty());
        assert_eq!(found, every);
    }

    #[test]
    fn eight_times_the_discs_at_one_density_give_about_eight_times_the_pairs() {
        let count = |side| {
            let (points, radius) = crowd(side);
            pairs(&points, &radius).len() as f64
        };
        assert!(count(20) / count(10) < 12.0);
    }

    /// A cell past the range of `i32` is held at its edge, and the cells in reach stop there too:
    /// before, the reach added past the edge, a panic here and, in a release build, an empty range
    /// that skipped the pair.
    #[test]
    fn two_discs_past_the_cell_range_still_pair() {
        let points = [[1e12, 0.0, 0.0], [1e12 + 1.0, 0.0, 0.0]];
        let mut found = pairs(&points, &[2.0; 2]);
        found.sort_unstable();
        assert_eq!(found, [(0, 1)]);
        let points = [[-1e12, 0.0, 0.0], [-1e12 - 1.0, 0.0, 0.0]];
        assert_eq!(pairs(&points, &[2.0; 2]), [(0, 1)]);
    }

    #[test]
    fn two_discs_in_one_place_part() {
        let mut points = vec![[1.0; 3]; 2];
        separate(&[(0, 1)], &mut points, &[2.0; 2], 0.5);
        assert!(squared(minus(points[0], points[1])) > 0.0);
    }
}
