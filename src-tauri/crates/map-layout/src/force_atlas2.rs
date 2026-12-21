//! ForceAtlas2 with anti-collision sizes, as `graphology-layout-forceatlas2` 0.10.1 runs it: node
//! state in `f32` rows, arithmetic in `f64`, the same Barnes-Hut quadtree and the same order of
//! every sum. One iteration costs O(n²) exactly, or O(n log n) from `BARNES_HUT_BODIES` bodies.
// Adapted from https://github.com/graphology/graphology/tree/master/src/layout-forceatlas2 (MIT, © Guillaume Plique)
// version 0.10.1, iterate.js and helpers.js.
#![expect(
    clippy::indexing_slicing,
    reason = "every index is a row this module built from the body list; the caller runs a layout inside catch_unwind"
)]

use std::collections::HashMap;

use crate::Point;
use crate::seed::by_id;
use crate::separate::Body;
use crate::stop::Stop;

/// From this many bodies Barnes-Hut is faster than exact repulsion (measured in Node 24: 0.9x at
/// 512 bodies, 1.4x at 1,000, 15x at 20,000).
const BARNES_HUT_BODIES: usize = 800;
const BARNES_HUT_THETA_SQUARED: f64 = 0.5 * 0.5;
const SCALING_RATIO: f64 = 2.0;
const GRAVITY: f64 = 1.0;
const SLOW_DOWN: f64 = 2.0;
const MAX_FORCE: f64 = 10.0;
const SUBDIVISION_ATTEMPTS: u32 = 3;

/// Fields of one node row.
const NODE_X: usize = 0;
const NODE_Y: usize = 1;
const NODE_DX: usize = 2;
const NODE_DY: usize = 3;
const NODE_OLD_DX: usize = 4;
const NODE_OLD_DY: usize = 5;
const NODE_MASS: usize = 6;
const NODE_CONVERGENCE: usize = 7;
const NODE_SIZE: usize = 8;
const NODE_FIXED: usize = 9;
const PPN: usize = 10;

pub struct Spring {
    pub a: String,
    pub b: String,
    pub weight: f64,
}

struct Edge {
    source: usize,
    target: usize,
    /// The merged weight, which a node's mass adds unrounded.
    mass_weight: f64,
    weight: f32,
}

/// One quadtree cell; `node`, `next` and `first_child` are -1 when absent.
#[derive(Clone, Copy)]
struct Region {
    node: isize,
    centre_x: f64,
    centre_y: f64,
    size: f64,
    next: isize,
    first_child: isize,
    mass: f64,
    mass_x: f64,
    mass_y: f64,
}

impl Region {
    fn empty(centre_x: f64, centre_y: f64, size: f64, next: isize) -> Self {
        Self {
            node: -1,
            centre_x,
            centre_y,
            size,
            next,
            first_child: -1,
            mass: 0.0,
            mass_x: 0.0,
            mass_y: 0.0,
        }
    }
}

fn read(rows: &[f32], at: usize) -> f64 {
    f64::from(rows[at])
}

/// Stores `value` as the `f32` a typed array keeps, rounded to nearest.
fn store(rows: &mut [f32], at: usize, value: f64) {
    rows[at] = value as f32;
}

fn add(rows: &mut [f32], at: usize, value: f64) {
    let sum = read(rows, at) + value;
    store(rows, at, sum);
}

/// Synchronous ForceAtlas2 over bodies sorted by id and springs merged per pair: identical input
/// gives identical output. Returns each body's position in input order; a run that moves nothing
/// returns the input positions unrounded. `stop` is asked before each iteration; a stopped run
/// returns where it got to.
pub(crate) fn run_force_atlas2(
    bodies: &[Body],
    springs: &[Spring],
    iterations: u32,
    stop: &Stop<'_>,
) -> Vec<Point> {
    let unmoved = || {
        bodies
            .iter()
            .map(|b| Point { x: b.x, y: b.y })
            .collect::<Vec<_>>()
    };
    if bodies.iter().all(|b| b.fixed) {
        return unmoved();
    }
    let mut sorted: Vec<usize> = (0..bodies.len()).collect();
    sorted.sort_by(|&p, &q| by_id(&bodies[p].id, &bodies[q].id));
    let mut row_of: HashMap<&str, usize> = HashMap::with_capacity(bodies.len());
    for (row, &index) in sorted.iter().enumerate() {
        row_of.entry(bodies[index].id.as_str()).or_insert(row);
    }
    let edges = merged_edges(springs, &row_of);
    if edges.is_empty() || iterations == 0 {
        return unmoved();
    }
    let mut rows = vec![0.0_f32; sorted.len() * PPN];
    for (row, &index) in sorted.iter().enumerate() {
        let b = &bodies[index];
        let at = row * PPN;
        store(&mut rows, at + NODE_X, b.x);
        store(&mut rows, at + NODE_Y, b.y);
        rows[at + NODE_MASS] = 1.0;
        rows[at + NODE_CONVERGENCE] = 1.0;
        let size = if b.r == 0.0 || b.r.is_nan() { 1.0 } else { b.r };
        store(&mut rows, at + NODE_SIZE, size);
        rows[at + NODE_FIXED] = if b.fixed { 1.0 } else { 0.0 };
    }
    for e in &edges {
        add(&mut rows, e.source + NODE_MASS, e.mass_weight);
        add(&mut rows, e.target + NODE_MASS, e.mass_weight);
    }
    let barnes_hut = sorted.len() >= BARNES_HUT_BODIES;
    let mut regions = Vec::new();
    for _ in 0..iterations {
        if stop.now() {
            break;
        }
        iterate(&mut rows, &edges, barnes_hut, &mut regions);
    }
    let mut out = unmoved();
    for (row, &index) in sorted.iter().enumerate() {
        out[index] = Point {
            x: read(&rows, row * PPN + NODE_X),
            y: read(&rows, row * PPN + NODE_Y),
        };
    }
    out
}

/// Springs between two known, distinct bodies, merged per unordered pair and ordered by the pair's
/// ids. O(s log s).
fn merged_edges(springs: &[Spring], row_of: &HashMap<&str, usize>) -> Vec<Edge> {
    let mut merged: HashMap<String, (usize, usize, f64)> = HashMap::new();
    for s in springs {
        if s.a == s.b {
            continue;
        }
        let (Some(&ra), Some(&rb)) = (row_of.get(s.a.as_str()), row_of.get(s.b.as_str())) else {
            continue;
        };
        let (a, b, row_a, row_b) = if by_id(&s.a, &s.b).is_lt() {
            (&s.a, &s.b, ra, rb)
        } else {
            (&s.b, &s.a, rb, ra)
        };
        let key = format!("{a}\u{0}{b}");
        merged
            .entry(key)
            .and_modify(|hit| hit.2 += s.weight)
            .or_insert((row_a, row_b, s.weight));
    }
    let mut keyed: Vec<(String, (usize, usize, f64))> = merged.into_iter().collect();
    keyed.sort_by(|p, q| by_id(&p.0, &q.0));
    keyed
        .into_iter()
        .map(|(_, (a, b, weight))| Edge {
            source: a * PPN,
            target: b * PPN,
            mass_weight: weight,
            weight: weight as f32,
        })
        .collect()
}

fn quadrant(first_child: usize, x: f64, y: f64, region: &Region) -> usize {
    match (x < region.centre_x, y < region.centre_y) {
        (true, true) => first_child,
        (true, false) => first_child + 1,
        (false, true) => first_child + 2,
        (false, false) => first_child + 3,
    }
}

fn build_quadtree(rows: &[f32], regions: &mut Vec<Region>) {
    let order = rows.len();
    let (mut min_x, mut max_x, mut min_y, mut max_y) = (
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
    );
    for n in (0..order).step_by(PPN) {
        let (x, y) = (read(rows, n + NODE_X), read(rows, n + NODE_Y));
        min_x = min_x.min(x);
        max_x = max_x.max(x);
        min_y = min_y.min(y);
        max_y = max_y.max(y);
    }
    let (dx, dy) = (max_x - min_x, max_y - min_y);
    if dx > dy {
        min_y -= (dx - dy) / 2.0;
        max_y = min_y + dx;
    } else {
        min_x -= (dy - dx) / 2.0;
        max_x = min_x + dy;
    }
    regions.clear();
    regions.push(Region::empty(
        f64::midpoint(min_x, max_x),
        f64::midpoint(min_y, max_y),
        (max_x - min_x).max(max_y - min_y),
        -1,
    ));
    for n in (0..order).step_by(PPN) {
        let (x, y, mass) = (
            read(rows, n + NODE_X),
            read(rows, n + NODE_Y),
            read(rows, n + NODE_MASS),
        );
        let mut r = 0_usize;
        let mut attempts = SUBDIVISION_ATTEMPTS;
        loop {
            let region = regions[r];
            if region.first_child >= 0 {
                let q = quadrant(region.first_child as usize, x, y, &region);
                let cell = &mut regions[r];
                cell.mass_x = (cell.mass_x * cell.mass + x * mass) / (cell.mass + mass);
                cell.mass_y = (cell.mass_y * cell.mass + y * mass) / (cell.mass + mass);
                cell.mass += mass;
                r = q;
                continue;
            }
            if region.node < 0 {
                regions[r].node = n as isize;
                break;
            }
            let first = regions.len();
            let w = region.size / 2.0;
            let (cx, cy) = (region.centre_x, region.centre_y);
            regions.push(Region::empty(cx - w, cy - w, w, (first + 1) as isize));
            regions.push(Region::empty(cx - w, cy + w, w, (first + 2) as isize));
            regions.push(Region::empty(cx + w, cy - w, w, (first + 3) as isize));
            regions.push(Region::empty(cx + w, cy + w, w, region.next));
            regions[r].first_child = first as isize;
            let old = region.node as usize;
            let (old_x, old_y) = (read(rows, old + NODE_X), read(rows, old + NODE_Y));
            let q = quadrant(first, old_x, old_y, &region);
            let cell = &mut regions[r];
            cell.mass = read(rows, old + NODE_MASS);
            cell.mass_x = old_x;
            cell.mass_y = old_y;
            cell.node = -1;
            regions[q].node = old as isize;
            let q2 = quadrant(first, x, y, &region);
            if q == q2 {
                if attempts > 0 {
                    attempts -= 1;
                    r = q;
                    continue;
                }
                break;
            }
            regions[q2].node = n as isize;
            break;
        }
    }
}

fn repulse_barnes_hut(rows: &mut [f32], regions: &[Region]) {
    let order = rows.len();
    for n in (0..order).step_by(PPN) {
        let (x, y, mass) = (
            read(rows, n + NODE_X),
            read(rows, n + NODE_Y),
            read(rows, n + NODE_MASS),
        );
        let mut r = 0_usize;
        loop {
            let region = &regions[r];
            let next = if region.first_child >= 0 {
                let (xd, yd) = (x - region.mass_x, y - region.mass_y);
                let distance = xd * xd + yd * yd;
                let s = region.size;
                if (4.0 * s * s) / distance < BARNES_HUT_THETA_SQUARED {
                    if distance > 0.0 {
                        let factor = (SCALING_RATIO * mass * region.mass) / distance;
                        add(rows, n + NODE_DX, xd * factor);
                        add(rows, n + NODE_DY, yd * factor);
                    }
                    region.next
                } else {
                    region.first_child
                }
            } else {
                let other = region.node;
                if other >= 0 && other as usize != n {
                    let rn = other as usize;
                    let xd = x - read(rows, rn + NODE_X);
                    let yd = y - read(rows, rn + NODE_Y);
                    let distance = xd * xd + yd * yd;
                    if distance > 0.0 {
                        let factor = (SCALING_RATIO * mass * read(rows, rn + NODE_MASS)) / distance;
                        add(rows, n + NODE_DX, xd * factor);
                        add(rows, n + NODE_DY, yd * factor);
                    }
                }
                region.next
            };
            if next < 0 {
                break;
            }
            r = next as usize;
        }
    }
}

/// Exact anti-collision repulsion over every pair. A fixed body never moves, so a pair of two fixed
/// bodies is skipped and a fixed body's own force is never summed: every movable body's sums stay
/// as they were, in the same order.
fn repulse_exact(rows: &mut [f32]) {
    let order = rows.len();
    for n1 in (0..order).step_by(PPN) {
        let fixed1 = rows[n1 + NODE_FIXED] == 1.0;
        let (x1, y1, size1, mass1) = (
            read(rows, n1 + NODE_X),
            read(rows, n1 + NODE_Y),
            read(rows, n1 + NODE_SIZE),
            read(rows, n1 + NODE_MASS),
        );
        let (mut dx1, mut dy1) = (rows[n1 + NODE_DX], rows[n1 + NODE_DY]);
        for n2 in (0..n1).step_by(PPN) {
            let fixed2 = rows[n2 + NODE_FIXED] == 1.0;
            if fixed1 && fixed2 {
                continue;
            }
            let xd = x1 - read(rows, n2 + NODE_X);
            let yd = y1 - read(rows, n2 + NODE_Y);
            let distance = libm::sqrt(xd * xd + yd * yd) - size1 - read(rows, n2 + NODE_SIZE);
            let factor = if distance > 0.0 {
                SCALING_RATIO * mass1 * read(rows, n2 + NODE_MASS) / distance / distance
            } else if distance < 0.0 {
                100.0 * SCALING_RATIO * mass1 * read(rows, n2 + NODE_MASS)
            } else {
                continue;
            };
            if !fixed1 {
                dx1 = (f64::from(dx1) + xd * factor) as f32;
                dy1 = (f64::from(dy1) + yd * factor) as f32;
            }
            if !fixed2 {
                add(rows, n2 + NODE_DX, -(xd * factor));
                add(rows, n2 + NODE_DY, -(yd * factor));
            }
        }
        rows[n1 + NODE_DX] = dx1;
        rows[n1 + NODE_DY] = dy1;
    }
}

fn iterate(rows: &mut [f32], edges: &[Edge], barnes_hut: bool, regions: &mut Vec<Region>) {
    let order = rows.len();
    for n in (0..order).step_by(PPN) {
        rows[n + NODE_OLD_DX] = rows[n + NODE_DX];
        rows[n + NODE_OLD_DY] = rows[n + NODE_DY];
        rows[n + NODE_DX] = 0.0;
        rows[n + NODE_DY] = 0.0;
    }
    if barnes_hut {
        build_quadtree(rows, regions);
        repulse_barnes_hut(rows, regions);
    } else {
        repulse_exact(rows);
    }

    let g = GRAVITY / SCALING_RATIO;
    for n in (0..order).step_by(PPN) {
        let (xd, yd) = (read(rows, n + NODE_X), read(rows, n + NODE_Y));
        let distance = libm::sqrt(xd * xd + yd * yd);
        let factor = if distance > 0.0 {
            (SCALING_RATIO * read(rows, n + NODE_MASS) * g) / distance
        } else {
            0.0
        };
        add(rows, n + NODE_DX, -(xd * factor));
        add(rows, n + NODE_DY, -(yd * factor));
    }

    for e in edges {
        let (n1, n2) = (e.source, e.target);
        let xd = read(rows, n1 + NODE_X) - read(rows, n2 + NODE_X);
        let yd = read(rows, n1 + NODE_Y) - read(rows, n2 + NODE_Y);
        let distance =
            libm::sqrt(xd * xd + yd * yd) - read(rows, n1 + NODE_SIZE) - read(rows, n2 + NODE_SIZE);
        if distance > 0.0 {
            let factor = -f64::from(e.weight);
            add(rows, n1 + NODE_DX, xd * factor);
            add(rows, n1 + NODE_DY, yd * factor);
            add(rows, n2 + NODE_DX, -(xd * factor));
            add(rows, n2 + NODE_DY, -(yd * factor));
        }
    }

    for n in (0..order).step_by(PPN) {
        if rows[n + NODE_FIXED] == 1.0 {
            continue;
        }
        let force = libm::sqrt(
            read(rows, n + NODE_DX) * read(rows, n + NODE_DX)
                + read(rows, n + NODE_DY) * read(rows, n + NODE_DY),
        );
        if force > MAX_FORCE {
            let (dx, dy) = (read(rows, n + NODE_DX), read(rows, n + NODE_DY));
            store(rows, n + NODE_DX, (dx * MAX_FORCE) / force);
            store(rows, n + NODE_DY, (dy * MAX_FORCE) / force);
        }
        let (dx, dy) = (read(rows, n + NODE_DX), read(rows, n + NODE_DY));
        let (old_dx, old_dy) = (read(rows, n + NODE_OLD_DX), read(rows, n + NODE_OLD_DY));
        let swinging = read(rows, n + NODE_MASS)
            * libm::sqrt((old_dx - dx) * (old_dx - dx) + (old_dy - dy) * (old_dy - dy));
        let traction =
            libm::sqrt((old_dx + dx) * (old_dx + dx) + (old_dy + dy) * (old_dy + dy)) / 2.0;
        let speed = (0.1 * libm::log(1.0 + traction)) / (1.0 + libm::sqrt(swinging));
        let x = read(rows, n + NODE_X) + dx * (speed / SLOW_DOWN);
        store(rows, n + NODE_X, x);
        let y = read(rows, n + NODE_Y) + dy * (speed / SLOW_DOWN);
        store(rows, n + NODE_Y, y);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stop::tests::After;

    fn bodies() -> Vec<Body> {
        (0..12)
            .map(|k| Body {
                id: format!("b{k:02}"),
                x: f64::from(k % 4) * 7.0,
                y: f64::from(k / 4) * 5.0,
                r: 2.0,
                fixed: k == 0,
            })
            .collect()
    }

    fn springs() -> Vec<Spring> {
        (1..12)
            .map(|k| Spring {
                a: "b00".to_string(),
                b: format!("b{k:02}"),
                weight: 1.0,
            })
            .collect()
    }

    #[test]
    fn a_run_stopped_before_its_fourth_iteration_ends_where_three_iterations_end() {
        let after = After::new(4);
        let asked = || after.ask();
        let stopped = run_force_atlas2(&bodies(), &springs(), 50, &Stop::new(&asked));
        let three = run_force_atlas2(&bodies(), &springs(), 3, &Stop::never());
        assert_eq!(stopped, three);
        assert_ne!(
            three,
            run_force_atlas2(&bodies(), &springs(), 4, &Stop::never())
        );
        assert_eq!(after.calls(), 4);
    }
}
