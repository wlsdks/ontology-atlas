//! Pairwise separation of discs: fixed bodies never move, the others are pushed apart in index
//! order until every pair keeps its gap or the rounds run out.
#![expect(
    clippy::indexing_slicing,
    reason = "every index is below the body count this module was handed; the caller runs a layout inside catch_unwind"
)]

use crate::seed::seed_angle;
use crate::stop::Stop;

/// The neighbour list's skin, as a share of the median padded body diameter.
const SEPARATION_SKIN: f64 = 0.5;
/// Bodies from which a neighbour list beats testing every pair in each separation round.
const NEIGHBOUR_LIST_FROM: usize = 96;

#[derive(Clone, Debug)]
pub struct Body {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub r: f64,
    pub fixed: bool,
}

/// Each body's later neighbours, ascending: `to[start[i]..start[i + 1]]`.
struct NeighbourList {
    start: Vec<usize>,
    to: Vec<usize>,
}

/// For each body, the later bodies within `reach` of touching it; fixed pairs are left out. A
/// sweep over x, then a sort of the pair keys: O(n log n + x-overlapping pairs + listed pairs · log).
/// Asks `stop` once a body of the sweep, whose x-overlapping pairs can be O(n) each; `None` once
/// stopped.
fn neighbour_list(bodies: &[Body], gap: f64, reach: f64, stop: &Stop<'_>) -> Option<NeighbourList> {
    let n = bodies.len();
    let mut by_left: Vec<usize> = (0..n).collect();
    by_left.sort_by(|&a, &b| {
        let (left_a, left_b) = (bodies[a].x - bodies[a].r, bodies[b].x - bodies[b].r);
        left_a.total_cmp(&left_b)
    });
    let mut keys: Vec<u64> = Vec::new();
    for s in 0..n {
        if stop.now() {
            return None;
        }
        let i = by_left[s];
        let p = &bodies[i];
        let right = p.x + p.r + gap + reach;
        for &j in &by_left[s + 1..] {
            let q = &bodies[j];
            if q.x - q.r >= right {
                break;
            }
            if p.fixed && q.fixed {
                continue;
            }
            let near = p.r + q.r + gap + reach;
            let dx = q.x - p.x;
            let dy = q.y - p.y;
            if dx * dx + dy * dy < near * near {
                let (low, high) = if i < j { (i, j) } else { (j, i) };
                keys.push(low as u64 * n as u64 + high as u64);
            }
        }
    }
    keys.sort_unstable();
    let mut start = vec![0_usize; n + 1];
    let mut to = Vec::with_capacity(keys.len());
    for key in keys {
        start[(key / n as u64) as usize + 1] += 1;
        to.push((key % n as u64) as usize);
    }
    for i in 0..n {
        start[i + 1] += start[i];
    }
    Some(NeighbourList { start, to })
}

#[expect(
    clippy::many_single_char_names,
    reason = "the names follow the notation of the formula the code computes"
)]
/// Pushes two bodies apart until they keep `gap`, a fixed one never moving; reports whether they
/// overlapped.
fn push_apart(bodies: &mut [Body], i: usize, j: usize, gap: f64) -> bool {
    let (p, q) = (&bodies[i], &bodies[j]);
    let need = p.r + q.r + gap;
    let mut dx = q.x - p.x;
    let mut dy = q.y - p.y;
    let squared = dx * dx + dy * dy;
    if squared >= need * need {
        return false;
    }
    let mut d = libm::sqrt(squared);
    if d < 1e-6 {
        let a = seed_angle(&format!("{}|{}", p.id, q.id));
        dx = libm::cos(a);
        dy = libm::sin(a);
        d = 1.0;
    }
    let push = need - d;
    let ux = dx / d;
    let uy = dy / d;
    let p_share = if p.fixed {
        0.0
    } else if q.fixed {
        1.0
    } else {
        0.5
    };
    let q_share = 1.0 - p_share;
    let p = &mut bodies[i];
    p.x -= ux * push * p_share;
    p.y -= uy * push * p_share;
    let q = &mut bodies[j];
    q.x += ux * push * q_share;
    q.y += uy * push * q_share;
    true
}

/// Pairwise separation in index order, asking `stop` before each round and, on the neighbour
/// list, once a body inside one; fixed bodies never move. A separation stopped at a round's start
/// keeps the rounds it ran. Below `NEIGHBOUR_LIST_FROM` bodies every pair is tested,
/// O(rounds · n²); above it a round tests a neighbour list, see `separate_near`.
pub(crate) fn separate_unless_stopped(bodies: &mut [Body], gap: f64, rounds: u32, stop: &Stop<'_>) {
    let n = bodies.len();
    if n >= NEIGHBOUR_LIST_FROM {
        separate_near(bodies, gap, rounds, stop);
        return;
    }
    separate_pairs(bodies, gap, rounds, stop);
}

/// The pair test over positions copied into flat arrays, with `push_apart`'s arithmetic inlined:
/// the same pushes in the same order, with no per-pair borrow of the bodies.
fn separate_pairs(bodies: &mut [Body], gap: f64, rounds: u32, stop: &Stop<'_>) {
    let n = bodies.len();
    let mut xs: Vec<f64> = bodies.iter().map(|b| b.x).collect();
    let mut ys: Vec<f64> = bodies.iter().map(|b| b.y).collect();
    let rs: Vec<f64> = bodies.iter().map(|b| b.r).collect();
    let fixed: Vec<bool> = bodies.iter().map(|b| b.fixed).collect();
    for _ in 0..rounds {
        if stop.now() {
            break;
        }
        let mut moved = false;
        for i in 0..n {
            for j in i + 1..n {
                if fixed[i] && fixed[j] {
                    continue;
                }
                let need = rs[i] + rs[j] + gap;
                let mut dx = xs[j] - xs[i];
                let mut dy = ys[j] - ys[i];
                let squared = dx * dx + dy * dy;
                if squared >= need * need {
                    continue;
                }
                let mut d = libm::sqrt(squared);
                if d < 1e-6 {
                    let a = seed_angle(&format!("{}|{}", bodies[i].id, bodies[j].id));
                    dx = libm::cos(a);
                    dy = libm::sin(a);
                    d = 1.0;
                }
                let push = need - d;
                let ux = dx / d;
                let uy = dy / d;
                let p_share = if fixed[i] {
                    0.0
                } else if fixed[j] {
                    1.0
                } else {
                    0.5
                };
                let q_share = 1.0 - p_share;
                xs[i] -= ux * push * p_share;
                ys[i] -= uy * push * p_share;
                xs[j] += ux * push * q_share;
                ys[j] += uy * push * q_share;
                moved = true;
            }
        }
        if !moved {
            break;
        }
    }
    for (b, (x, y)) in bodies.iter_mut().zip(xs.into_iter().zip(ys)) {
        b.x = x;
        b.y = y;
    }
}

/// Separation over a neighbour list with a skin, rebuilt when a body has drifted half the skin, so
/// a round that moves nothing has tested every overlapping pair.
/// O(rounds · n + rebuilds · n log n + listed pairs).
fn separate_near(bodies: &mut [Body], gap: f64, rounds: u32, stop: &Stop<'_>) {
    let n = bodies.len();
    let mut diameters: Vec<f64> = bodies.iter().map(|b| 2.0 * b.r + gap).collect();
    diameters.sort_by(f64::total_cmp);
    let skin = SEPARATION_SKIN * diameters[n >> 1];
    let limit = (skin / 2.0) * (skin / 2.0);
    let mut built_x = vec![0.0_f64; n];
    let mut built_y = vec![0.0_f64; n];
    let mut list: Option<NeighbourList> = None;
    for _ in 0..rounds {
        if stop.now() {
            return;
        }
        let drifted = list.is_none()
            || bodies
                .iter()
                .zip(built_x.iter().zip(&built_y))
                .any(|(b, (&x, &y))| {
                    let (dx, dy) = (b.x - x, b.y - y);
                    dx * dx + dy * dy > limit
                });
        if drifted {
            list = neighbour_list(bodies, gap, skin, stop);
            for (b, (x, y)) in bodies
                .iter()
                .zip(built_x.iter_mut().zip(built_y.iter_mut()))
            {
                *x = b.x;
                *y = b.y;
            }
        }
        let Some(NeighbourList { start, to }) = &list else {
            return;
        };
        let mut moved = false;
        for i in 0..n {
            // A crowded body can list O(n) neighbours, so a round asks once a body.
            if stop.now() {
                return;
            }
            for &j in &to[start[i]..start[i + 1]] {
                if push_apart(bodies, i, j, gap) {
                    moved = true;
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

    fn disc(id: &str, x: f64, y: f64, fixed: bool) -> Body {
        Body {
            id: id.to_string(),
            x,
            y,
            r: 1.0,
            fixed,
        }
    }

    fn crowd(count: usize) -> Vec<Body> {
        (0..count)
            .map(|k| {
                disc(
                    &format!("b{k}"),
                    (k % 12) as f64 * 1.2,
                    (k / 12) as f64 * 1.2,
                    false,
                )
            })
            .collect()
    }

    /// A separation nothing stops.
    fn separate(bodies: &mut [Body], gap: f64, rounds: u32) {
        separate_unless_stopped(bodies, gap, rounds, &Stop::never());
    }

    fn positions(bodies: &[Body]) -> Vec<(f64, f64)> {
        bodies.iter().map(|b| (b.x, b.y)).collect()
    }

    /// The checks an unstopped separation of `rounds` rounds makes.
    fn checks_in(count: usize, rounds: u32) -> usize {
        let never = crate::stop::tests::After::new(usize::MAX);
        let asked = || never.ask();
        separate_unless_stopped(&mut crowd(count), 0.1, rounds, &Stop::new(&asked));
        never.calls()
    }

    /// Both paths, the pair test below `NEIGHBOUR_LIST_FROM` bodies and the neighbour list above it.
    /// The stop answers yes at the first check of the third round.
    #[test]
    fn a_separation_stopped_before_its_third_round_ends_where_two_rounds_end() {
        for count in [24, 120] {
            let third_round = checks_in(count, 2) + 1;
            let after = crate::stop::tests::After::new(third_round);
            let asked = || after.ask();
            let mut stopped = crowd(count);
            separate_unless_stopped(&mut stopped, 0.1, 50, &Stop::new(&asked));
            let mut two = crowd(count);
            separate(&mut two, 0.1, 2);
            let mut three = crowd(count);
            separate(&mut three, 0.1, 3);
            assert_eq!(positions(&stopped), positions(&two), "{count} bodies");
            assert_ne!(positions(&two), positions(&three), "{count} bodies");
            assert_eq!(after.calls(), third_round, "{count} bodies");
        }
    }

    /// The neighbour list's sweep and each round's pushes ask once a body, so a crowd whose
    /// bodies all overlap in x waits O(n) pairs for a stop, not O(n²).
    #[test]
    fn a_neighbour_list_round_asks_once_a_body() {
        let count = 2_000;
        let mut column: Vec<Body> = (0..count)
            .map(|k| disc(&format!("b{k}"), 0.0, k as f64 * 3.0, false))
            .collect();
        let never = crate::stop::tests::After::new(usize::MAX);
        let asked = || never.ask();
        separate_unless_stopped(&mut column, 0.1, 1, &Stop::new(&asked));
        assert!(never.calls() >= 2 * count, "{} checks", never.calls());
    }

    /// A body at no number leaves the sweep's order of the others: before, it compared equal to
    /// every body, so a far body stayed between two that touch and the sweep stopped at it.
    #[test]
    fn a_body_at_no_number_leaves_the_sweep_s_pairs_of_the_others() {
        let bodies = [
            disc("a", 0.0, 0.0, false),
            disc("far", 100.0, 0.0, false),
            disc("lost", f64::NAN, 0.0, false),
            disc("b", 0.5, 0.0, false),
        ];
        let list = neighbour_list(&bodies, 0.1, 0.5, &Stop::never()).expect("never stopped");
        assert_eq!(&list.to[list.start[0]..list.start[1]], [3]);
    }

    /// A body of no size leaves the median diameter, and so the skin, a number: before, it could
    /// land in the middle, and a skin of no number listed no pair, so nothing was pushed apart.
    #[test]
    fn a_body_of_no_size_leaves_the_others_pushed_apart() {
        let mut bodies = vec![
            Body {
                r: 3.0,
                ..disc("a", 0.0, 0.0, false)
            },
            Body {
                r: f64::NAN,
                ..disc("lost", 100.0, 0.0, false)
            },
            disc("b", 0.5, 0.0, false),
        ];
        separate_near(&mut bodies, 0.1, 50, &Stop::never());
        let d = (bodies[2].x - bodies[0].x).hypot(bodies[2].y - bodies[0].y);
        assert!(d >= 4.1 - 1e-9, "a and b overlap at {d}");
    }

    #[test]
    fn a_fixed_body_never_moves_and_the_other_takes_the_whole_push() {
        let mut bodies = vec![disc("a", 0.0, 0.0, true), disc("b", 0.5, 0.0, false)];
        separate(&mut bodies, 0.0, 4);
        assert_eq!((bodies[0].x, bodies[0].y), (0.0, 0.0));
        assert!((bodies[1].x - 2.0).abs() < 1e-12);
    }

    #[test]
    fn a_crowd_past_the_neighbour_list_threshold_ends_with_no_overlap() {
        let crowd = |count: usize| -> Vec<Body> {
            (0..count)
                .map(|k| {
                    disc(
                        &format!("b{k}"),
                        (k % 12) as f64 * 2.0,
                        (k / 12) as f64 * 2.0,
                        false,
                    )
                })
                .collect()
        };
        let mut many = crowd(120);
        separate(&mut many, 0.1, 200);
        for i in 0..many.len() {
            for j in i + 1..many.len() {
                let d = ((many[i].x - many[j].x).powi(2) + (many[i].y - many[j].y).powi(2)).sqrt();
                assert!(d >= 2.1 - 1e-6, "{i} and {j} overlap at {d}");
            }
        }
    }
}
