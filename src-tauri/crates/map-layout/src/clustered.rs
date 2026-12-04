//! The organization map's positions (`docs/specs/2026-12-04-organization-map.md`): stress
//! majorization over the folder's links and an invisible anchor per home (`stress.rs`). Each line
//! and each tie to an anchor is as long as the two rooms it joins plus a slack, so a pair of
//! linked documents is drawn about as far apart as their rooms need, a document linked into two
//! homes settles between them, a busy document keeps the room its degree gives it, and the homes
//! that share the most lines lie side by side. With nothing held the picture is turned so its long
//! axis lies across, widened to a window's shape, and every body is then separated by its room. A
//! held body is fixed where it was shown and still pulls the others.
//!
//! The same input in any order gives the same bytes: bodies are sorted by id, links are merged per
//! pair and sorted, seeds come from a hash of the id, and only `+ - * /` and `sqrt` (correctly
//! rounded everywhere) or `libm` touch a coordinate; nothing reads a clock or a random source.
#![expect(
    clippy::indexing_slicing,
    reason = "every index is a body, home or link this module numbered from its input; the caller runs a layout inside catch_unwind"
)]

use std::collections::HashMap;

use crate::seed::{by_id, golden_angle, seed_angle, seed_unit};
use crate::separate::{separate, Body};
use crate::stress::{stress_layout, Graph, Run, Start};
use crate::untangle::untangle;
use crate::{grow, Bounds, Point};

/// Pixels a line adds to the two rooms it joins.
const LINK_SLACK: f64 = 40.0;
/// Pixels a line between two homes adds on top, so homes stand apart.
const ACROSS_HOMES: f64 = 30.0;
/// Pixels a tie to its home's anchor adds to the document's room.
const HOME_SLACK: f64 = 40.0;
/// How many times its distance's weight a document's tie to its home's anchor pulls with.
const TIE_WEIGHT: f64 = 10.0;
/// Stress sweeps at most, and the move in pixels under which a sweep ends them.
const STRESS_ROUNDS: u32 = 300;
const STRESS_SETTLED_PX: f64 = 0.05;
/// The width over height the picture is widened to when it is narrower, with nothing held.
const ASPECT_GOAL: f64 = 1.5;
/// Untangling tries swaps while bodies × lines stay within this: it costs about a line scan per
/// swap tried, too much for a large folder's first paint.
const UNTANGLE_WORK: usize = 60_000;
/// The distance between successive homes on the seed spiral, in pixels.
const HOME_SPACING: f64 = 56.0;
/// How far from its home's anchor a document is seeded, at most, in pixels.
const SEED_REACH: f64 = 24.0;
/// The clear space kept between two bodies' radii, in pixels.
const BODY_GAP: f64 = 6.0;
const SEPARATION_ROUNDS: u32 = 200;
/// Places on the spiral a cornered body tries; the spiral's reach grows with the square root of
/// the try, so the last is about 30 bodies' widths away.
const CORNERED_TRIES: u32 = 4096;

#[derive(Clone, Debug, PartialEq)]
pub struct ClusteredBody {
    pub id: String,
    /// The anchor the body gathers around, `None` for a body that gathers around none.
    pub home: Option<String>,
    /// The room the body keeps clear around its centre, in pixels.
    pub radius: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ClusteredLink {
    pub from: String,
    pub to: String,
}

#[derive(Clone, Debug, Default)]
pub struct ClusteredInput {
    pub bodies: Vec<ClusteredBody>,
    /// A link naming an unknown body or its own body pulls nothing.
    pub links: Vec<ClusteredLink>,
    /// Positions already shown, by id; an id that is not a body is ignored.
    pub held: HashMap<String, Point>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ClusteredLayout {
    /// Every body's position, by id in the order ids sort in.
    pub positions: Vec<(String, Point)>,
    /// The bodies' discs; all zero when there is none.
    pub extent: Bounds,
}

fn around(centre: Point, angle: f64, reach: f64) -> Point {
    Point {
        x: centre.x + libm::cos(angle) * reach,
        y: centre.y + libm::sin(angle) * reach,
    }
}

/// The bodies' discs' bounds; all zero when there is none.
fn extent_of(discs: &[Body]) -> Bounds {
    let mut extent: Option<Bounds> = None;
    for disc in discs {
        let at = Point {
            x: disc.x,
            y: disc.y,
        };
        match extent.as_mut() {
            Some(bounds) => grow(bounds, at, disc.r),
            None => {
                extent = Some(Bounds {
                    min_x: at.x - disc.r,
                    min_y: at.y - disc.r,
                    max_x: at.x + disc.r,
                    max_y: at.y + disc.r,
                });
            }
        }
    }
    extent.unwrap_or(Bounds {
        min_x: 0.0,
        min_y: 0.0,
        max_x: 0.0,
        max_y: 0.0,
    })
}

/// Turns the discs about their centre so their long axis lies across, then widens a picture
/// narrower than `aspect_goal` to it, keeping its area.
fn lay_across(discs: &mut [Body]) {
    let count = discs.len() as f64;
    if discs.len() < 2 {
        return;
    }
    let cx = discs.iter().map(|d| d.x).sum::<f64>() / count;
    let cy = discs.iter().map(|d| d.y).sum::<f64>() / count;
    let (mut sxx, mut syy, mut sxy) = (0.0, 0.0, 0.0);
    for disc in discs.iter() {
        let (dx, dy) = (disc.x - cx, disc.y - cy);
        sxx += dx * dx;
        syy += dy * dy;
        sxy += dx * dy;
    }
    // The covariance's leading eigenvector, from whichever of its two forms is longer.
    let half = (sxx - syy) / 2.0;
    let leading = (sxx + syy) / 2.0 + libm::sqrt(half * half + sxy * sxy);
    let (ax, ay) = (sxy, leading - sxx);
    let (bx, by) = (leading - syy, sxy);
    let (vx, vy) = if ax * ax + ay * ay > bx * bx + by * by {
        (ax, ay)
    } else {
        (bx, by)
    };
    let length = libm::sqrt(vx * vx + vy * vy);
    let (cos, sin) = if length > 1e-9 {
        (vx / length, vy / length)
    } else {
        (1.0, 0.0)
    };
    for disc in discs.iter_mut() {
        let (dx, dy) = (disc.x - cx, disc.y - cy);
        disc.x = dx * cos + dy * sin;
        disc.y = dy * cos - dx * sin;
    }
    let bounds = extent_of(discs);
    let (width, height) = (bounds.max_x - bounds.min_x, bounds.max_y - bounds.min_y);
    if height <= 0.0 || width / height >= ASPECT_GOAL {
        return;
    }
    let stretch = libm::sqrt(ASPECT_GOAL / (width / height));
    for disc in discs.iter_mut() {
        disc.x *= stretch;
        disc.y /= stretch;
    }
}

/// Moves each free body whose room separation left overlapping another's (one cornered by held
/// bodies, which never give way) to the nearest place on a spiral around where it was that keeps
/// the gap to every body.
fn clear_the_cornered(discs: &mut [Body]) {
    let clear = |discs: &[Body], at: usize, x: f64, y: f64, gap: f64| {
        discs.iter().enumerate().all(|(other, disc)| {
            let need = disc.r + discs[at].r + gap;
            let (dx, dy) = (disc.x - x, disc.y - y);
            other == at || dx * dx + dy * dy >= need * need
        })
    };
    for at in 0..discs.len() {
        if discs[at].fixed || clear(discs, at, discs[at].x, discs[at].y, 0.0) {
            continue;
        }
        let (x, y, step) = (discs[at].x, discs[at].y, discs[at].r / 2.0);
        for k in 1..=CORNERED_TRIES {
            let reach = step * libm::sqrt(f64::from(k));
            let angle = f64::from(k) * golden_angle();
            let (cx, cy) = (x + libm::cos(angle) * reach, y + libm::sin(angle) * reach);
            if clear(discs, at, cx, cy, BODY_GAP) {
                discs[at].x = cx;
                discs[at].y = cy;
                break;
            }
        }
    }
}

/// The positions of `input`'s bodies. For N = bodies + homes and L links: O(N · (N + L) log N)
/// and O(sweeps · N²) up to `stress.rs`'s all-pairs limit, O(N · (P + degree)) a sweep above it
/// for P pivots; plus the separation passes.
pub fn layout_clustered_graph(input: &ClusteredInput) -> ClusteredLayout {
    let mut bodies: Vec<&ClusteredBody> = input.bodies.iter().collect();
    bodies.sort_by(|a, b| by_id(&a.id, &b.id));
    bodies.dedup_by(|a, b| a.id == b.id);
    let mut homes: Vec<&str> = bodies
        .iter()
        .filter_map(|body| body.home.as_deref())
        .collect();
    homes.sort_by(|a, b| by_id(a, b));
    homes.dedup();
    let count = bodies.len();
    let index: HashMap<&str, usize> = bodies
        .iter()
        .enumerate()
        .map(|(at, body)| (body.id.as_str(), at))
        .collect();
    let home_index: HashMap<&str, usize> = homes
        .iter()
        .enumerate()
        .map(|(rank, home)| (*home, count + rank))
        .collect();

    let mut pairs: Vec<(usize, usize)> = input
        .links
        .iter()
        .filter_map(|link| {
            let (a, b) = (
                *index.get(link.from.as_str())?,
                *index.get(link.to.as_str())?,
            );
            (a != b).then(|| (a.min(b), a.max(b)))
        })
        .collect();
    pairs.sort_unstable();
    pairs.dedup();
    let mut adjacency: Vec<Vec<(usize, f64)>> = vec![Vec::new(); count + homes.len()];
    for &(a, b) in &pairs {
        let across = if bodies[a].home == bodies[b].home {
            0.0
        } else {
            ACROSS_HOMES
        };
        let length = bodies[a].radius + bodies[b].radius + LINK_SLACK + across;
        adjacency[a].push((b, length));
        adjacency[b].push((a, length));
    }
    for (at, body) in bodies.iter().enumerate() {
        if let Some(&anchor) = body.home.as_deref().and_then(|home| home_index.get(home)) {
            let length = body.radius + HOME_SLACK;
            adjacency[at].push((anchor, length));
            adjacency[anchor].push((at, length));
        }
    }
    for neighbours in &mut adjacency {
        neighbours.sort_by_key(|&(neighbour, _)| neighbour);
    }

    let held: Vec<Option<Point>> = bodies
        .iter()
        .map(|body| input.held.get(&body.id).copied())
        .collect();
    let anyone_held = held.iter().any(Option::is_some);
    let origin = Point { x: 0.0, y: 0.0 };
    let anchor_seeds: Vec<Point> = (0..homes.len())
        .map(|rank| {
            around(
                origin,
                rank as f64 * golden_angle(),
                HOME_SPACING * libm::sqrt(rank as f64 + 0.5),
            )
        })
        .collect();
    let mut fallback: Vec<Point> = bodies
        .iter()
        .zip(&held)
        .map(|(body, held)| {
            held.unwrap_or_else(|| {
                let centre = body
                    .home
                    .as_deref()
                    .and_then(|home| home_index.get(home))
                    .map_or(origin, |&anchor| anchor_seeds[anchor - count]);
                let reach = SEED_REACH * (0.5 + 0.5 * seed_unit(&format!("{}\u{0}reach", body.id)));
                around(centre, seed_angle(&body.id), reach)
            })
        })
        .collect();
    fallback.extend(anchor_seeds.iter().copied());
    let mut fixed: Vec<bool> = held.iter().map(Option::is_some).collect();
    fixed.extend(std::iter::repeat_n(false, homes.len()));
    let home_of: Vec<Option<usize>> = bodies
        .iter()
        .map(|body| {
            body.home
                .as_deref()
                .and_then(|home| home_index.get(home).copied())
        })
        .collect();
    // A document's tie to its home weakens with the share of its lines that leave the home, so
    // one that answers mostly to other homes settles between them.
    let mut lines_in = vec![(0.0_f64, 0.0_f64); count];
    for &(a, b) in &pairs {
        let inside = if home_of[a].is_some() && home_of[a] == home_of[b] {
            1.0
        } else {
            0.0
        };
        for end in [a, b] {
            lines_in[end].0 += inside;
            lines_in[end].1 += 1.0;
        }
    }
    let mut ties: Vec<Option<(usize, f64)>> = home_of
        .iter()
        .zip(&lines_in)
        .map(|(home, &(inside, all))| {
            home.map(|anchor| {
                let share = (inside + 1.0) / (all + 1.0);
                (anchor, TIE_WEIGHT * share * share)
            })
        })
        .collect();
    ties.extend(std::iter::repeat_n(None, homes.len()));
    let graph = Graph { adjacency, ties };
    let settled = stress_layout(&Run {
        graph: &graph,
        fixed: &fixed,
        start: Start {
            fallback: &fallback,
        },
        rounds: STRESS_ROUNDS,
        settled: STRESS_SETTLED_PX,
    });

    let mut discs: Vec<Body> = bodies
        .iter()
        .zip(&settled)
        .zip(&held)
        .map(|((body, at), held)| {
            let at = held.unwrap_or(*at);
            Body {
                id: body.id.clone(),
                x: at.x,
                y: at.y,
                r: body.radius,
                fixed: held.is_some(),
            }
        })
        .collect();
    if !anyone_held {
        lay_across(&mut discs);
    }
    separate(&mut discs, BODY_GAP, SEPARATION_ROUNDS);
    if count * pairs.len() <= UNTANGLE_WORK {
        untangle(&mut discs, &pairs, &home_of);
        separate(&mut discs, BODY_GAP, SEPARATION_ROUNDS);
    }
    clear_the_cornered(&mut discs);
    let extent = extent_of(&discs);
    let positions = discs
        .into_iter()
        .map(|disc| {
            (
                disc.id,
                Point {
                    x: disc.x,
                    y: disc.y,
                },
            )
        })
        .collect();
    ClusteredLayout { positions, extent }
}
