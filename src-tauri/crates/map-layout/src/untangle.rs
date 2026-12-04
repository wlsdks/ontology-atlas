//! Swaps of two nearby bodies of the same home where the swap leaves fewer lines crossing or
//! shorter lines, a crossing counted as `CROSSING_IN_LINES` of the mean line: a stress layout
//! settles each body near its neighbours but cannot pass one body through another, so two bodies
//! that each sit on the other's side keep their lines crossed. Only bodies of one home trade
//! places, so the homes keep their members.
//!
//! Deterministic: bodies in index order, candidates by distance then index, a swap kept only when
//! it is strictly better; only `+ - * /` and `sqrt` touch a coordinate.
#![expect(
    clippy::indexing_slicing,
    reason = "every index is a body or a line this module was handed; the caller runs a layout inside catch_unwind"
)]

use crate::separate::Body;

/// Bodies tried against each body, nearest first.
const CANDIDATES: usize = 8;
const SWEEPS: u32 = 4;
/// What one crossing is worth in line length, as a share of the mean line.
const CROSSING_IN_LINES: f64 = 0.3;

fn crosses(a: (f64, f64), b: (f64, f64), c: (f64, f64), d: (f64, f64)) -> bool {
    let side = |p: (f64, f64), q: (f64, f64), r: (f64, f64)| {
        (q.0 - p.0) * (r.1 - p.1) - (q.1 - p.1) * (r.0 - p.0)
    };
    side(a, b, c) * side(a, b, d) < 0.0 && side(c, d, a) * side(c, d, b) < 0.0
}

/// The cost of the lines meeting `bodies`: their length, and each crossing between one of them
/// and any line that shares no end with it.
fn local_cost(
    discs: &[Body],
    lines: &[(usize, usize)],
    meeting: &[Vec<usize>],
    bodies: &[usize],
    per_crossing: f64,
) -> f64 {
    let at = |i: usize| (discs[i].x, discs[i].y);
    let mut own: Vec<usize> = bodies
        .iter()
        .flat_map(|&body| meeting[body].iter().copied())
        .collect();
    own.sort_unstable();
    own.dedup();
    let mut cost = 0.0;
    for &line in &own {
        let (a, b) = lines[line];
        let (pa, pb) = (at(a), at(b));
        cost += libm::sqrt((pa.0 - pb.0) * (pa.0 - pb.0) + (pa.1 - pb.1) * (pa.1 - pb.1));
        for (other, &(c, d)) in lines.iter().enumerate() {
            // A crossing of two of the body's own lines is counted once, from the lower.
            if c == a
                || c == b
                || d == a
                || d == b
                || (other < line && own.binary_search(&other).is_ok())
            {
                continue;
            }
            if crosses(pa, pb, at(c), at(d)) {
                cost += per_crossing;
            }
        }
    }
    cost
}

/// Swaps the places of bodies with the same `homes` entry while that lowers the cost; fixed bodies
/// never move. O(sweeps · bodies · (bodies log bodies + candidates · degree · lines)).
pub fn untangle(discs: &mut [Body], lines: &[(usize, usize)], homes: &[Option<usize>]) {
    let n = discs.len();
    if lines.is_empty() || n < 3 {
        return;
    }
    let mut meeting: Vec<Vec<usize>> = vec![Vec::new(); n];
    for (line, &(a, b)) in lines.iter().enumerate() {
        meeting[a].push(line);
        meeting[b].push(line);
    }
    let mean_line = lines
        .iter()
        .map(|&(a, b)| {
            let (dx, dy) = (discs[a].x - discs[b].x, discs[a].y - discs[b].y);
            libm::sqrt(dx * dx + dy * dy)
        })
        .sum::<f64>()
        / lines.len() as f64;
    let per_crossing = CROSSING_IN_LINES * mean_line;
    for _ in 0..SWEEPS {
        let mut swapped = false;
        for u in 0..n {
            if discs[u].fixed || meeting[u].is_empty() {
                continue;
            }
            let mut near: Vec<(f64, usize)> = (0..n)
                .filter(|&v| v != u && !discs[v].fixed && homes[v] == homes[u])
                .map(|v| {
                    let (dx, dy) = (discs[u].x - discs[v].x, discs[u].y - discs[v].y);
                    (dx * dx + dy * dy, v)
                })
                .collect();
            near.sort_by(|p, q| p.0.total_cmp(&q.0).then(p.1.cmp(&q.1)));
            for &(_, v) in near.iter().take(CANDIDATES) {
                let pair = [u, v];
                let before = local_cost(discs, lines, &meeting, &pair, per_crossing);
                let place = |discs: &mut [Body]| {
                    let (ux, uy) = (discs[u].x, discs[u].y);
                    discs[u].x = discs[v].x;
                    discs[u].y = discs[v].y;
                    discs[v].x = ux;
                    discs[v].y = uy;
                };
                place(discs);
                let after = local_cost(discs, lines, &meeting, &pair, per_crossing);
                if after < before - 1e-9 {
                    swapped = true;
                    break;
                }
                place(discs);
            }
        }
        if !swapped {
            break;
        }
    }
}
