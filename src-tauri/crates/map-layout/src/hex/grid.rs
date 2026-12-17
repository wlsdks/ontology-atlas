//! Flat-top hexagons in axial `(q, r)` cells and unit space (circumradius 1), as the board draws
//! them (`src/widgets/ontology-map/model/board/hex-grid.ts`): centre `x = 1.5q`, `y = √3(r + q/2)`.

use crate::seed::round_half_up;
use crate::Point;

pub(crate) const SQRT3: f64 = 1.732_050_807_568_877_2;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Cell {
    pub q: i32,
    pub r: i32,
}

/// The six neighbours, each across the edge it is listed for (edge `i` at `(i + ½)·60°`).
pub(crate) const NEIGHBOURS: [Cell; 6] = [
    Cell::new(1, 0),
    Cell::new(0, 1),
    Cell::new(-1, 1),
    Cell::new(-1, 0),
    Cell::new(0, -1),
    Cell::new(1, -1),
];

const RING_STEPS: [Cell; 6] = [
    Cell::new(1, 0),
    Cell::new(1, -1),
    Cell::new(0, -1),
    Cell::new(-1, 0),
    Cell::new(-1, 1),
    Cell::new(0, 1),
];

impl Cell {
    pub const CENTRE: Cell = Cell::new(0, 0);

    pub const fn new(q: i32, r: i32) -> Self {
        Cell { q, r }
    }

    pub(crate) const fn plus(self, step: Cell) -> Self {
        Cell::new(self.q + step.q, self.r + step.r)
    }

    const fn times(self, k: i32) -> Self {
        Cell::new(self.q * k, self.r * k)
    }

    pub fn distance(self, other: Cell) -> i32 {
        let (dq, dr) = (self.q - other.q, self.r - other.r);
        dq.abs().max(dr.abs()).max((dq + dr).abs())
    }

    /// The cell's centre in unit space.
    pub fn centre(self) -> Point {
        let (q, r) = (f64::from(self.q), f64::from(self.r));
        Point {
            x: 1.5 * q,
            y: SQRT3 * (r + q / 2.0),
        }
    }

    /// The cell holding a fractional axial place: the component rounded furthest is recomputed.
    pub(crate) fn holding(q: f64, r: f64) -> Self {
        let y = -q - r;
        let (mut rq, ry, mut rr) = (round_half_up(q), round_half_up(y), round_half_up(r));
        let (dq, dy, dr) = ((rq - q).abs(), (ry - y).abs(), (rr - r).abs());
        if dq > dy && dq > dr {
            rq = -ry - rr;
        } else if dr >= dy {
            rr = -rq - ry;
        }
        Cell::new(rq as i32, rr as i32)
    }
}

/// The spiral's slots times `k`, slot 0 the centre: ring `n` starts at `(-n, n)` and walks six
/// sides, so a slot never depends on how many are asked for.
pub(crate) fn spiral(k: i32) -> impl Iterator<Item = Cell> {
    let rings = (1_i32..).flat_map(|ring| {
        let mut at = Cell::new(-ring, ring);
        RING_STEPS
            .into_iter()
            .flat_map(move |step| std::iter::repeat_n(step, ring.unsigned_abs() as usize))
            .map(move |step| {
                let here = at;
                at = at.plus(step);
                here
            })
    });
    std::iter::once(Cell::CENTRE)
        .chain(rings)
        .map(move |cell| cell.times(k))
}

/// The least number of rings round a centre, itself taken, that hold `n` cells. O(√n).
pub(crate) fn rings_for(n: usize) -> u32 {
    let (mut rings, mut cells) = (0_u32, 1_usize);
    while cells < n.saturating_add(1) {
        rings += 1;
        cells += 6 * rings as usize;
    }
    rings
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_spiral_walks_ring_by_ring() {
        let slots: Vec<Cell> = spiral(1).take(19).collect();
        assert_eq!(
            slots.iter().collect::<std::collections::HashSet<_>>().len(),
            19
        );
        for (i, cell) in slots.iter().enumerate() {
            let ring = if i == 0 {
                0
            } else if i <= 6 {
                1
            } else {
                2
            };
            assert_eq!(cell.distance(Cell::CENTRE), ring);
        }
    }

    #[test]
    fn rings_hold_the_cells_asked_for() {
        assert_eq!([0, 6, 7, 18, 19].map(rings_for), [0, 1, 2, 2, 3]);
    }

    #[test]
    fn a_fractional_place_rounds_to_the_cell_holding_it() {
        assert_eq!(Cell::holding(0.1, -0.05), Cell::CENTRE);
        for cell in spiral(1).take(40) {
            let (q, r) = (f64::from(cell.q), f64::from(cell.r));
            assert_eq!(Cell::holding(q + 0.2, r - 0.1), cell);
        }
    }

    #[test]
    fn the_root_of_three_is_the_one_the_drawing_uses() {
        assert_eq!(SQRT3, libm::sqrt(3.0));
    }
}
