//! Barnes-Hut repulsion: a far cell of points pushes as one point at its centre of mass.
#![expect(
    clippy::indexing_slicing,
    reason = "a cell names cells this tree made, and a point is one of those it was built over"
)]

use super::Point3;

/// A cell pushes as one point once it is this many of its own widths away.
const THETA_SQUARED: f64 = 1.0;
const MAX_DEPTH: usize = 24;
const LEAF_POINTS: u32 = 8;
const NO_POINT: u32 = u32::MAX;
const NO_CELL: usize = 0;

/// Closer than this two points count as one place, and their indexes say which way they part, so
/// the cloud stays the same on every run.
pub(super) const COINCIDENT_SQUARED: f64 = 1e-6;

#[derive(Clone, Copy)]
struct Cell {
    centre: Point3,
    half: f64,
    /// The points under it, and their summed place.
    count: u32,
    mass_at: Point3,
    /// The first of its eight children, or [`NO_CELL`]: no child is the root.
    children: usize,
    /// The first point of a leaf's list.
    head: u32,
}

/// A cell as [`Octree::push_on`] meets it.
#[derive(Clone, Copy)]
struct Step {
    mass_at: Point3,
    /// Further than this, squared, from its centre of mass the cell pushes as one point.
    far_squared: f64,
    count: f64,
    /// The step after everything under this cell.
    after: u32,
    /// A leaf's points, a run of [`Octree::held`]; empty for a cell with children.
    held: [u32; 2],
    centre: Point3,
    half: f64,
}

#[derive(Default)]
pub(super) struct Octree {
    cells: Vec<Cell>,
    /// The next point of the same leaf.
    next: Vec<u32>,
    /// The cells that hold a point, each before its children and they in octant order, so a push is
    /// one walk forward that skips what a far cell answers for.
    steps: Vec<Step>,
    /// Every leaf's points with their places, leaf after leaf.
    held: Vec<(u32, Point3)>,
}

/// The vector from `b` to `a`, and where the two coincide a small one their order decides.
pub(super) fn parting(a: usize, b: usize) -> Point3 {
    let apart = (a as f64 - b as f64) * 1e-3;
    [apart, if a < b { 1e-3 } else { -1e-3 }, -apart]
}

pub(super) fn minus(a: Point3, b: Point3) -> Point3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

pub(super) fn squared(v: Point3) -> f64 {
    v[0] * v[0] + v[1] * v[1] + v[2] * v[2]
}

/// `to += v · k`.
pub(super) fn add(to: &mut Point3, v: Point3, k: f64) {
    to[0] += v[0] * k;
    to[1] += v[1] * k;
    to[2] += v[2] * k;
}

impl Cell {
    fn octant(&self, p: Point3) -> usize {
        let above = |axis: usize| usize::from(p[axis] >= self.centre[axis]) << axis;
        above(0) | above(1) | above(2)
    }

    fn hold(&mut self, p: Point3) {
        self.count += 1;
        add(&mut self.mass_at, p, 1.0);
    }
}

impl Octree {
    /// Builds the tree over `members`, places in `points`. O(m log m), keeping its storage.
    pub(super) fn build(&mut self, points: &[Point3], members: &[u32]) {
        self.next.resize(points.len(), NO_POINT);
        self.cells.clear();
        let (mut low, mut high) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
        for &m in members {
            for (axis, &at) in points[m as usize].iter().enumerate() {
                low[axis] = low[axis].min(at);
                high[axis] = high[axis].max(at);
            }
        }
        let widest = (0..3).map(|k| high[k] - low[k]).fold(1.0, f64::max);
        let centre = std::array::from_fn(|k| f64::midpoint(low[k], high[k]));
        self.grow(centre, widest * 0.5 * 1.0001);
        for &m in members {
            self.insert(points, m);
        }
        self.steps.clear();
        self.held.clear();
        self.lay_in_order(points, 0);
    }

    /// Adds the cell and everything under it to [`Octree::steps`]. O(cells + points under it), no
    /// deeper than [`MAX_DEPTH`].
    fn lay_in_order(&mut self, points: &[Point3], c: usize) {
        let cell = self.cells[c];
        if cell.count == 0 {
            return;
        }
        let (at, first) = (self.steps.len(), self.held.len() as u32);
        let count = f64::from(cell.count);
        let mut q = cell.head;
        while q != NO_POINT {
            self.held.push((q, points[q as usize]));
            q = self.next[q as usize];
        }
        self.steps.push(Step {
            centre: cell.centre,
            half: cell.half,
            mass_at: cell.mass_at.map(|sum| sum / count),
            far_squared: 4.0 * cell.half * cell.half / THETA_SQUARED,
            count,
            after: 0,
            held: [first, self.held.len() as u32],
        });
        if cell.children != NO_CELL {
            for child in cell.children..cell.children + 8 {
                self.lay_in_order(points, child);
            }
        }
        self.steps[at].after = self.steps.len() as u32;
    }

    /// The push every other point of the tree gives point `i`, at `strength` over the squared
    /// distance. O(log m) for points spread out.
    pub(super) fn push_on(&self, points: &[Point3], i: usize, strength: f64) -> Point3 {
        let at = points[i];
        let mut push = [0.0; 3];
        let mut next = 0;
        while let Some(step) = self.steps.get(next) {
            let [first, end] = step.held;
            if first != end {
                for &(other, place) in &self.held[first as usize..end as usize] {
                    if other as usize == i {
                        continue;
                    }
                    let mut away = minus(at, place);
                    let mut d2 = squared(away);
                    if d2 < COINCIDENT_SQUARED {
                        away = parting(i, other as usize);
                        d2 = squared(away);
                    }
                    add(&mut push, away, strength / (d2 * d2.sqrt()));
                }
                next += 1;
                continue;
            }
            let away = minus(at, step.mass_at);
            let d2 = squared(away);
            let outside = || (0..3).any(|k| (at[k] - step.centre[k]).abs() > step.half);
            if step.far_squared < d2 && outside() {
                add(&mut push, away, (strength * step.count) / (d2 * d2.sqrt()));
                next = step.after as usize;
            } else {
                next += 1;
            }
        }
        push
    }

    fn insert(&mut self, points: &[Point3], m: u32) {
        let p = points[m as usize];
        let mut c = 0;
        for depth in 0.. {
            self.cells[c].hold(p);
            let cell = self.cells[c];
            if cell.children != NO_CELL {
                c = cell.children + cell.octant(p);
                continue;
            }
            if cell.count <= LEAF_POINTS || depth >= MAX_DEPTH {
                self.next[m as usize] = cell.head;
                self.cells[c].head = m;
                return;
            }
            let children = self.split(c);
            let mut q = cell.head;
            while q != NO_POINT {
                let following = self.next[q as usize];
                let held = points[q as usize];
                let child = &mut self.cells[children + cell.octant(held)];
                child.hold(held);
                self.next[q as usize] = child.head;
                child.head = q;
                q = following;
            }
            self.cells[c].head = NO_POINT;
            c = children + cell.octant(p);
        }
    }

    fn split(&mut self, c: usize) -> usize {
        let Cell { centre, half, .. } = self.cells[c];
        let quarter = half / 2.0;
        let first = self.cells.len();
        for octant in 0..8_usize {
            let side = |axis: usize| {
                if octant & (1 << axis) == 0 {
                    -quarter
                } else {
                    quarter
                }
            };
            self.grow(std::array::from_fn(|k| centre[k] + side(k)), quarter);
        }
        self.cells[c].children = first;
        first
    }

    fn grow(&mut self, centre: Point3, half: f64) {
        self.cells.push(Cell {
            centre,
            half,
            count: 0,
            mass_at: [0.0; 3],
            children: NO_CELL,
            head: NO_POINT,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::super::length;
    use super::*;

    /// Points on a golden-angle spiral through a ball, three of them in one place.
    fn spiral(count: u32) -> Vec<Point3> {
        let mut points: Vec<Point3> = (0..count)
            .map(|i| {
                let out = 200.0 * (f64::from(i) / f64::from(count)).cbrt();
                let up = f64::from(i % 97) / 48.0 - 1.0;
                let around = f64::from(i) * 2.399_963;
                let ring = (1.0 - up * up).sqrt();
                [
                    out * ring * around.cos(),
                    out * up,
                    out * ring * around.sin(),
                ]
            })
            .collect();
        points[3] = points[1];
        points[2] = points[1];
        points
    }

    #[test]
    fn the_tree_pushes_nearly_as_every_pair_does() {
        let points = spiral(600);
        let all: Vec<u32> = (0..600).collect();
        let mut tree = Octree::default();
        tree.build(&points, &all);
        let (mut off, mut whole) = (0.0, 0.0);
        for i in 0..points.len() {
            let mut exact = [0.0; 3];
            for j in (0..points.len()).filter(|&j| j != i) {
                let mut away = minus(points[i], points[j]);
                if squared(away) < COINCIDENT_SQUARED {
                    away = parting(i, j);
                }
                add(&mut exact, away, 1.0 / length(away).powi(3));
            }
            let push = tree.push_on(&points, i, 1.0);
            off += length(minus(push, exact));
            whole += length(exact);
        }
        assert!(off / whole < 0.02, "the tree is {} off", off / whole);
    }
}
