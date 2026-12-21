//! Which cell each domain and capability takes. Placement is append-only: a kept record is
//! honoured, a new domain takes the next spiral slot and a new capability its region's first free
//! cell.

use std::collections::{BTreeSet, HashSet};
use std::f64::consts::PI;

use super::grid::{Cell, NEIGHBOURS, SQRT3, spiral};
use crate::stop::Stop;

/// Domains a first board stands on a ring round the project; more take spiral slots.
const RING_DOMAINS: usize = 6;
/// Sideways stretches a first ring placement tries; the largest cell at fit wins.
const STRETCHES: [f64; 6] = [1.0, 1.12, 1.25, 1.38, 1.5, 1.62];
/// Spiral slots tried for a new domain before one is taken regardless.
const SPIRAL_SLOTS: usize = 10_000;
/// Rings beyond a region's own in which its capabilities may land.
const OVERHANG: i32 = 4;

/// The cells an earlier board gave, by place in `regions` and `capabilities`.
pub(super) struct Kept {
    pub(super) seeds: Vec<Option<Cell>>,
    pub(super) cells: Vec<Vec<Option<Cell>>>,
}

pub(super) struct Placement {
    pub(super) seeds: Vec<Cell>,
    /// One list per domain, one cell per capability; complete only when `homeless` is false.
    pub(super) cells: Vec<Vec<Cell>>,
    /// A region ran out of free cells.
    pub(super) homeless: bool,
}

/// `counts` is each domain's capability count, `reg` the region radius the seeds are spaced for.
pub(super) struct Board<'a> {
    pub(super) counts: &'a [usize],
    pub(super) aspect: f64,
    pub(super) stop: &'a Stop<'a>,
}

impl Board<'_> {
    /// `None` when stopped. O(domains² + domains · reg² · near domains), times the stretches of a
    /// first ring placement.
    pub(super) fn place(&self, reg: i32, kept: Option<&Kept>) -> Option<Placement> {
        let spacing = 2 * reg + 2;
        if let Some(kept) = kept {
            let mut seeds: Vec<Cell> = kept.seeds.iter().flatten().copied().collect();
            let all = kept
                .seeds
                .iter()
                .map(|seed| {
                    seed.unwrap_or_else(|| {
                        let next = next_free_seed(&seeds, spacing);
                        seeds.push(next);
                        next
                    })
                })
                .collect();
            return self.settle(all, reg, Some(kept));
        }
        if self.counts.len() > RING_DOMAINS {
            let seeds = spiral(spacing).skip(1).take(self.counts.len()).collect();
            return self.settle(seeds, reg, None);
        }
        let mut best: Option<Placement> = None;
        let mut best_score = f64::NEG_INFINITY;
        for stretch in STRETCHES {
            let placed = self.settle(ring_seeds(self.counts.len(), reg, stretch), reg, None)?;
            if placed.homeless {
                continue;
            }
            let score = self.cell_at_fit(&placed);
            if score > best_score + 1e-9 {
                best_score = score;
                best = Some(placed);
            }
        }
        match best {
            Some(best) => Some(best),
            None => self.settle(ring_seeds(self.counts.len(), reg, 1.0), reg, None),
        }
    }

    /// The cell size this placement gets in a room of the board's aspect, up to the room's height.
    fn cell_at_fit(&self, placed: &Placement) -> f64 {
        let (mut x, mut y) = ((0.0_f64, 0.0_f64), (0.0_f64, 0.0_f64));
        for cell in placed.seeds.iter().chain(placed.cells.iter().flatten()) {
            let at = cell.centre();
            x = (x.0.min(at.x), x.1.max(at.x));
            y = (y.0.min(at.y), y.1.max(at.y));
        }
        let (w, h) = (x.1 - x.0 + 2.0, y.1 - y.0 + SQRT3);
        (self.aspect / w).min(1.0 / h)
    }

    fn settle(&self, seeds: Vec<Cell>, reg: i32, kept: Option<&Kept>) -> Option<Placement> {
        let reach = reg + OVERHANG;
        let mut occupied: HashSet<Cell> = seeds.iter().copied().collect();
        occupied.insert(Cell::CENTRE);
        let mut cells = Vec::with_capacity(seeds.len());
        let mut homeless = false;
        for (k, &seed) in seeds.iter().enumerate() {
            if self.stop.now() {
                return None;
            }
            let count = self.counts.get(k).copied().unwrap_or(0);
            let before = kept.and_then(|kept| kept.cells.get(k));
            let mut region = Region::around(k, seed, reach, &seeds);
            let mut mine: Vec<Option<Cell>> = (0..count)
                .map(|c| {
                    let cell = before.and_then(|cells| cells.get(c).copied().flatten())?;
                    let held = !occupied.contains(&cell) && owns(k, cell, &seeds);
                    held.then(|| {
                        occupied.insert(cell);
                        region.take(cell);
                        cell
                    })
                })
                .collect();
            for cell in mine.iter_mut().filter(|cell| cell.is_none()) {
                *cell = region.next_free(&occupied).inspect(|&free| {
                    occupied.insert(free);
                    region.take(free);
                });
            }
            homeless |= mine.iter().any(Option::is_none);
            cells.push(mine.into_iter().flatten().collect());
        }
        Some(Placement {
            seeds,
            cells,
            homeless,
        })
    }
}

/// Whether `cell` is domain `k`'s to hold: off the project's ring, and its seed nearer than every
/// other by two rings, which leaves the moat between regions. O(seeds).
fn owns(k: usize, cell: Cell, seeds: &[Cell]) -> bool {
    let Some(own) = seeds.get(k).map(|seed| cell.distance(*seed)) else {
        return false;
    };
    cell.distance(Cell::CENTRE) > 1
        && seeds
            .iter()
            .enumerate()
            .all(|(other, seed)| other == k || cell.distance(*seed) >= own + 2)
}

/// One domain's free cells, in the order its capabilities take them: by ring from the seed, then by
/// angle from the spoke to the project.
struct Region {
    seed: Cell,
    reach: i32,
    order: Vec<Cell>,
    /// Where each cell of the square round the seed stands in `order`.
    rank: Vec<Option<u32>>,
    /// Ranks of the cells beside the region, taken ones included until they are met.
    beside: BTreeSet<u32>,
}

impl Region {
    /// O(reach² · near seeds + reach² log reach).
    fn around(k: usize, seed: Cell, reach: i32, seeds: &[Cell]) -> Self {
        let here = seed.centre();
        let spoke = libm::atan2(here.y, here.x);
        // A cell within `reach` is contested only by a seed within `2·reach + 1` of this one.
        let near: Vec<Cell> = seeds
            .iter()
            .enumerate()
            .filter(|&(other, at)| other != k && at.distance(seed) < 2 * reach + 2)
            .map(|(_, &at)| at)
            .collect();
        let mut candidates: Vec<(i32, f64, Cell)> = Vec::new();
        for q in -reach..=reach {
            for r in -reach..=reach {
                let offset = Cell::new(q, r);
                let ring = offset.distance(Cell::CENTRE);
                let cell = seed.plus(offset);
                if ring == 0
                    || ring > reach
                    || cell.distance(Cell::CENTRE) <= 1
                    || near.iter().any(|&other| cell.distance(other) < ring + 2)
                {
                    continue;
                }
                let at = offset.centre();
                let turn = 2.0 * PI;
                let angle = ((libm::atan2(at.y, at.x) - spoke) % turn + turn) % turn;
                candidates.push((ring, angle, cell));
            }
        }
        candidates
            .sort_unstable_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)).then(a.2.cmp(&b.2)));
        let order: Vec<Cell> = candidates.into_iter().map(|(_, _, cell)| cell).collect();
        let side = (2 * reach + 1).unsigned_abs() as usize;
        let mut region = Region {
            seed,
            reach,
            order,
            rank: vec![None; side * side],
            beside: BTreeSet::new(),
        };
        for (rank, &cell) in (0_u32..).zip(&region.order) {
            let slot = region.slot(cell).and_then(|slot| region.rank.get_mut(slot));
            if let Some(slot) = slot {
                *slot = Some(rank);
            }
        }
        region.take(seed);
        region
    }

    fn slot(&self, cell: Cell) -> Option<usize> {
        let along = |value: i32| {
            let at = usize::try_from(value + self.reach).ok()?;
            (value <= self.reach).then_some(at)
        };
        let side = (2 * self.reach + 1).unsigned_abs() as usize;
        Some(along(cell.q - self.seed.q)? * side + along(cell.r - self.seed.r)?)
    }

    /// Adds a cell to the region, which opens the cells beside it. O(log region).
    fn take(&mut self, cell: Cell) {
        for step in NEIGHBOURS {
            let rank = self
                .slot(cell.plus(step))
                .and_then(|slot| self.rank.get(slot).copied().flatten());
            if let Some(rank) = rank {
                self.beside.insert(rank);
            }
        }
    }

    /// The first free cell touching the region. Every cell is passed over once, so a region's
    /// capabilities cost O(cells log cells) together.
    fn next_free(&mut self, occupied: &HashSet<Cell>) -> Option<Cell> {
        while let Some(rank) = self.beside.pop_first() {
            let cell = self.order.get(rank as usize).copied()?;
            if !occupied.contains(&cell) {
                return Some(cell);
            }
        }
        None
    }
}

/// A first board's domains round the project, the first at the upper right, two never on one cell.
fn ring_seeds(count: usize, reg: i32, stretch: f64) -> Vec<Cell> {
    let n = count as f64;
    let radius = f64::from(reg + 2);
    let mut seeds: Vec<Cell> = Vec::with_capacity(count);
    for i in 0..count {
        let turn = ((-90.0 + 180.0 / n + (360.0 * i as f64) / n) * PI) / 180.0;
        let x = radius * libm::cos(turn) * (1.05 * stretch);
        let y = radius * libm::sin(turn) * 0.95;
        let q = x / 1.5;
        let mut cell = Cell::holding(q, y / SQRT3 - q / 2.0);
        while cell == Cell::CENTRE || seeds.contains(&cell) {
            cell = cell.plus(Cell::new(1, 0));
        }
        seeds.push(cell);
    }
    seeds
}

/// The first spiral slot far enough from the project and every seed that its region keeps the
/// common margin. O(slots · seeds).
fn next_free_seed(seeds: &[Cell], spacing: i32) -> Cell {
    let mut last = Cell::CENTRE;
    for (slot, cell) in spiral(spacing).enumerate().skip(1) {
        last = cell;
        let free = cell.distance(Cell::CENTRE) >= spacing
            && seeds.iter().all(|seed| seed.distance(cell) >= spacing);
        if free || slot >= SPIRAL_SLOTS {
            break;
        }
    }
    last
}
