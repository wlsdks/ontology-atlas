//! The organization map's positions (`docs/specs/2026-12-04-organization-map.md`): stress
//! majorization over the folder's links and an invisible anchor per home (`stress.rs`). Each line
//! and each tie to an anchor is as long as the two rooms it joins plus a slack, so a pair of
//! linked documents is drawn about as far apart as their rooms need, a document linked into two
//! homes settles between them, a busy document keeps the room its degree gives it, and the homes
//! that share the most lines lie side by side. With nothing held the picture is turned so its long
//! axis lies across, widened to a window's shape, and every body is then separated by its room. A
//! held body is fixed where it was shown and still pulls the others.
//!
//! Above `HOMES_FIRST_FROM` bodies and homes, stress over the whole folder would draw one ball:
//! a sixth of the lines crossing homes puts every document a few lines from every other. There each
//! home is laid out on its own and the homes are placed as discs by the lines between them
//! (`homes_first`); a fresh layout is then turned onto any held positions, which stay exact.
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
use crate::stress::{align, stress_layout, turn, Edge, Graph, Run, Start};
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
/// Above this many bodies and homes a folder is laid out a home at a time (`homes_first`). Stress
/// over the whole folder already lets homes run into each other at about 200 documents with three
/// lines each, while the two read folders of about 60 keep it; at 100 both read as homes.
const HOMES_FIRST_FROM: usize = 100;
/// The clear space kept between two homes' discs in the large layout, in pixels: wide enough that
/// a home reads as one, and that a large folder keeps about as much room per document as a small one.
const HOME_GAP: f64 = 160.0;
/// The distance between successive homes on the seed spiral, in pixels.
const HOME_SPACING: f64 = 56.0;
/// How far from its home's anchor a document is seeded, at most, in pixels.
const SEED_REACH: f64 = 24.0;
/// The clear space kept between two bodies' radii, in pixels.
const BODY_GAP: f64 = 6.0;
const SEPARATION_ROUNDS: u32 = 200;
/// Places on the spiral a cornered body tries before it goes outside every body; the spiral's
/// reach grows with the square root of the try, so the last is about 8 bodies' widths away.
const CORNERED_TRIES: u32 = 1024;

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
/// the gap to every body; when no place on the spiral does, just outside every body.
///
/// Bodies of an ordinary room (up to twice the median) are kept in a grid of cells as wide as two
/// of them can touch across, so a place is checked against the bodies in the few cells its own
/// room can reach and against the wider rooms, which are few, one by one: a hub with thousands of
/// neighbours costs tries times the bodies near each try, not times all bodies.
fn clear_the_cornered(discs: &mut [Body]) {
    let mut radii: Vec<f64> = discs.iter().map(|disc| disc.r).collect();
    radii.sort_by(f64::total_cmp);
    let ordinary = 2.0 * radii.get(radii.len() / 2).copied().unwrap_or(0.0);
    let cell = (2.0 * ordinary + BODY_GAP).max(1.0);
    let key = |x: f64, y: f64| {
        // Saturating casts: a cell key, never a coordinate; positions here are finite.
        (libm::floor(x / cell) as i64, libm::floor(y / cell) as i64)
    };
    let wide: Vec<usize> = (0..discs.len())
        .filter(|&at| discs[at].r > ordinary)
        .collect();
    let mut grid: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    for (at, disc) in discs.iter().enumerate() {
        if disc.r <= ordinary {
            grid.entry(key(disc.x, disc.y)).or_default().push(at);
        }
    }
    let clear = |grid: &HashMap<(i64, i64), Vec<usize>>,
                 discs: &[Body],
                 at: usize,
                 (x, y): (f64, f64),
                 gap: f64| {
        let apart = |other: usize| {
            let disc = &discs[other];
            let need = disc.r + discs[at].r + gap;
            let (dx, dy) = (disc.x - x, disc.y - y);
            other == at || dx * dx + dy * dy >= need * need
        };
        // Cells an ordinary room touching this one could sit in.
        let rings = libm::ceil((discs[at].r + ordinary + gap) / cell) as i64;
        let (kx, ky) = key(x, y);
        wide.iter().all(|&other| apart(other))
            && (kx.saturating_sub(rings)..=kx.saturating_add(rings)).all(|gx| {
                (ky.saturating_sub(rings)..=ky.saturating_add(rings)).all(|gy| {
                    grid.get(&(gx, gy))
                        .is_none_or(|near| near.iter().all(|&other| apart(other)))
                })
            })
    };
    // How far from the first body's place every body's room reaches: a place beyond it, with a
    // room and a gap to spare, clears every body.
    let (cx, cy) = discs.first().map_or((0.0, 0.0), |disc| (disc.x, disc.y));
    let reach_of = |disc: &Body| {
        let (dx, dy) = (disc.x - cx, disc.y - cy);
        libm::sqrt(dx * dx + dy * dy) + disc.r
    };
    let mut outer = discs.iter().map(reach_of).fold(0.0, f64::max);
    for at in 0..discs.len() {
        if discs[at].fixed || clear(&grid, discs, at, (discs[at].x, discs[at].y), 0.0) {
            continue;
        }
        let (x, y, step) = (discs[at].x, discs[at].y, discs[at].r / 2.0);
        let spot = (1..=CORNERED_TRIES)
            .map(|k| {
                let reach = step * libm::sqrt(f64::from(k));
                let angle = f64::from(k) * golden_angle();
                (x + libm::cos(angle) * reach, y + libm::sin(angle) * reach)
            })
            .find(|&spot| clear(&grid, discs, at, spot, BODY_GAP))
            .unwrap_or_else(|| {
                let reach = outer + discs[at].r + BODY_GAP;
                let (dx, dy) = (x - cx, y - cy);
                let length = libm::sqrt(dx * dx + dy * dy);
                let (ux, uy) = if length > 0.0 {
                    (dx / length, dy / length)
                } else {
                    (1.0, 0.0)
                };
                (cx + ux * reach, cy + uy * reach)
            });
        if discs[at].r <= ordinary {
            if let Some(near) = grid.get_mut(&key(x, y)) {
                near.retain(|&other| other != at);
            }
            grid.entry(key(spot.0, spot.1)).or_default().push(at);
        }
        discs[at].x = spot.0;
        discs[at].y = spot.1;
        outer = outer.max(reach_of(&discs[at]));
    }
}

/// A folder sorted and numbered: bodies by id, homes by rank, links merged per pair.
struct Folder<'a> {
    bodies: &'a [&'a ClusteredBody],
    home_count: usize,
    home_of: &'a [Option<usize>],
    pairs: &'a [(usize, usize)],
    /// Each body's lines that stay in its home, plus one, over all its lines plus one.
    inside_share: Vec<f64>,
}

fn inside_shares(pairs: &[(usize, usize)], home_of: &[Option<usize>]) -> Vec<f64> {
    let mut lines = vec![(1.0_f64, 1.0_f64); home_of.len()];
    for &(a, b) in pairs {
        let inside = if home_of[a].is_some() && home_of[a] == home_of[b] {
            1.0
        } else {
            0.0
        };
        for end in [a, b] {
            lines[end].0 += inside;
            lines[end].1 += 1.0;
        }
    }
    lines
        .into_iter()
        .map(|(inside, all)| inside / all)
        .collect()
}

fn add_edge(adjacency: &mut [Vec<Edge>], a: usize, b: usize, length: f64, weight: f64) {
    adjacency[a].push(Edge {
        to: b,
        length,
        weight,
    });
    adjacency[b].push(Edge {
        to: a,
        length,
        weight,
    });
}

/// The graph with each node's edges sorted, and pairs no path joins kept at least
/// `unjoined_floor` apart.
fn sorted(mut adjacency: Vec<Vec<Edge>>, unjoined_floor: f64) -> Graph {
    for edges in &mut adjacency {
        edges.sort_by_key(|edge| edge.to);
    }
    Graph {
        adjacency,
        unjoined_floor,
    }
}

/// Two of the widest rooms side by side with a line's slack: how far apart two unjoined bodies
/// are kept at least.
fn unjoined_floor(radii: impl Iterator<Item = f64>, slack: f64) -> f64 {
    2.0 * radii.fold(0.0, f64::max) + slack
}

/// A document's tie to its home's anchor: weaker the more of its lines leave the home, so one that
/// answers mostly to other homes settles between them.
fn tie_weight(share: f64) -> f64 {
    TIE_WEIGHT * share * share
}

fn seed_near(centre: Point, id: &str) -> Point {
    let reach = SEED_REACH * (0.5 + 0.5 * seed_unit(&format!("{id}\u{0}reach")));
    around(centre, seed_angle(id), reach)
}

/// Stress over every document and an anchor per home at once, held documents fixed.
fn whole_folder(folder: &Folder, held: &[Option<Point>]) -> Vec<Point> {
    let bodies = folder.bodies;
    let count = bodies.len();
    let mut adjacency: Vec<Vec<Edge>> = vec![Vec::new(); count + folder.home_count];
    for &(a, b) in folder.pairs {
        let across = if folder.home_of[a] == folder.home_of[b] {
            0.0
        } else {
            ACROSS_HOMES
        };
        let length = bodies[a].radius + bodies[b].radius + LINK_SLACK + across;
        add_edge(&mut adjacency, a, b, length, 1.0);
    }
    for (at, body) in bodies.iter().enumerate() {
        if let Some(home) = folder.home_of[at] {
            let weight = tie_weight(folder.inside_share[at]);
            add_edge(
                &mut adjacency,
                at,
                count + home,
                body.radius + HOME_SLACK,
                weight,
            );
        }
    }
    let origin = Point { x: 0.0, y: 0.0 };
    let anchor_seeds: Vec<Point> = (0..folder.home_count)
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
        .zip(held)
        .zip(folder.home_of)
        .map(|((body, held), home)| {
            held.unwrap_or_else(|| {
                seed_near(home.map_or(origin, |rank| anchor_seeds[rank]), &body.id)
            })
        })
        .collect();
    fallback.extend(anchor_seeds.iter().copied());
    let mut fixed: Vec<bool> = held.iter().map(Option::is_some).collect();
    fixed.extend(std::iter::repeat_n(false, folder.home_count));
    let mut settled = stress_layout(&Run {
        graph: &sorted(
            adjacency,
            unjoined_floor(bodies.iter().map(|body| body.radius), LINK_SLACK),
        ),
        fixed: &fixed,
        start: Start {
            fallback: &fallback,
        },
        rounds: STRESS_ROUNDS,
        settled: STRESS_SETTLED_PX,
    });
    settled.truncate(count);
    settled
}

/// The two parts of `(a + bi) · conj(c + di)`.
fn times_conjugate(a: Point, c: Point) -> (f64, f64) {
    (a.x * c.x + a.y * c.y, a.y * c.x - a.x * c.y)
}

/// Lays a large folder out a home at a time: each home's documents by stress around its anchor,
/// then the homes as discs by stress over the lines between them (a pair of homes pulls with the
/// number of lines it shares), each home turned so its documents with lines out face the homes
/// those lines reach. A document with no home is a home of its own and settles among the homes it
/// answers to; one with a home stays in it, at the side facing where its lines go. Stress over a
/// whole large folder cannot keep homes apart: a few lines between homes put every document a few
/// lines from every other.
fn homes_first(folder: &Folder) -> Vec<Point> {
    let bodies = folder.bodies;
    let count = bodies.len();
    let origin = Point { x: 0.0, y: 0.0 };
    let mut alone = folder.home_count;
    let group_of: Vec<usize> = folder
        .home_of
        .iter()
        .map(|home| {
            home.unwrap_or_else(|| {
                alone += 1;
                alone - 1
            })
        })
        .collect();
    let group_count = alone;
    let mut members: Vec<Vec<usize>> = vec![Vec::new(); group_count];
    let mut slot = vec![0_usize; count];
    for (at, &group) in group_of.iter().enumerate() {
        slot[at] = members[group].len();
        members[group].push(at);
    }
    let mut inner: Vec<Vec<(usize, usize)>> = vec![Vec::new(); group_count];
    let mut between: std::collections::BTreeMap<(usize, usize), f64> = Default::default();
    for &(a, b) in folder.pairs {
        let (ga, gb) = (group_of[a], group_of[b]);
        if ga == gb {
            inner[ga].push((slot[a], slot[b]));
        } else {
            *between.entry((ga.min(gb), ga.max(gb))).or_default() += 1.0;
        }
    }

    // Each home on its own, about its anchor at the origin.
    let mut local: Vec<Point> = vec![origin; count];
    let mut reach: Vec<f64> = vec![0.0; group_count];
    for (group, inside) in members.iter().enumerate() {
        if group >= folder.home_count {
            reach[group] = bodies[inside[0]].radius;
            continue;
        }
        let anchor = inside.len();
        let mut adjacency: Vec<Vec<Edge>> = vec![Vec::new(); anchor + 1];
        for &(a, b) in &inner[group] {
            let length = bodies[inside[a]].radius + bodies[inside[b]].radius + LINK_SLACK;
            add_edge(&mut adjacency, a, b, length, 1.0);
        }
        for (k, &at) in inside.iter().enumerate() {
            let weight = tie_weight(folder.inside_share[at]);
            add_edge(
                &mut adjacency,
                k,
                anchor,
                bodies[at].radius + HOME_SLACK,
                weight,
            );
        }
        let mut fallback: Vec<Point> = inside
            .iter()
            .map(|&at| seed_near(origin, &bodies[at].id))
            .collect();
        fallback.push(origin);
        let placed = stress_layout(&Run {
            graph: &sorted(
                adjacency,
                unjoined_floor(inside.iter().map(|&at| bodies[at].radius), LINK_SLACK),
            ),
            fixed: &vec![false; anchor + 1],
            start: Start {
                fallback: &fallback,
            },
            rounds: STRESS_ROUNDS,
            settled: STRESS_SETTLED_PX,
        });
        let centre = placed[anchor];
        let mut discs: Vec<Body> = inside
            .iter()
            .zip(&placed)
            .map(|(&at, point)| Body {
                id: bodies[at].id.clone(),
                x: point.x - centre.x,
                y: point.y - centre.y,
                r: bodies[at].radius,
                fixed: false,
            })
            .collect();
        separate(&mut discs, BODY_GAP, SEPARATION_ROUNDS);
        for (&at, disc) in inside.iter().zip(&discs) {
            let offset = Point {
                x: disc.x,
                y: disc.y,
            };
            local[at] = offset;
            let out = libm::sqrt(offset.x * offset.x + offset.y * offset.y) + bodies[at].radius;
            reach[group] = reach[group].max(out);
        }
    }

    // The homes as discs.
    let mut adjacency: Vec<Vec<Edge>> = vec![Vec::new(); group_count];
    for (&(a, b), &lines) in &between {
        add_edge(&mut adjacency, a, b, reach[a] + reach[b] + HOME_GAP, lines);
    }
    let mean_reach = reach.iter().sum::<f64>() / group_count.max(1) as f64;
    let fallback: Vec<Point> = (0..group_count)
        .map(|group| {
            around(
                origin,
                group as f64 * golden_angle(),
                2.0 * mean_reach * libm::sqrt(group as f64 + 0.5),
            )
        })
        .collect();
    let placed = stress_layout(&Run {
        graph: &sorted(adjacency, unjoined_floor(reach.iter().copied(), HOME_GAP)),
        fixed: &vec![false; group_count],
        start: Start {
            fallback: &fallback,
        },
        rounds: STRESS_ROUNDS,
        settled: STRESS_SETTLED_PX,
    });
    let mut discs: Vec<Body> = placed
        .iter()
        .enumerate()
        .map(|(group, at)| Body {
            id: format!("{group:08}"),
            x: at.x,
            y: at.y,
            r: reach[group],
            fixed: false,
        })
        .collect();
    separate(&mut discs, HOME_GAP, SEPARATION_ROUNDS);
    let centres: Vec<Point> = discs.iter().map(|d| Point { x: d.x, y: d.y }).collect();

    // Each home turned, mirrored or not, so its documents' lines out point where they go.
    let mut facing = vec![(origin, origin); group_count];
    for &(a, b) in folder.pairs {
        let (ga, gb) = (group_of[a], group_of[b]);
        if ga == gb {
            continue;
        }
        for (end, from, to) in [(a, ga, gb), (b, gb, ga)] {
            let (dx, dy) = (
                centres[to].x - centres[from].x,
                centres[to].y - centres[from].y,
            );
            let length = libm::sqrt(dx * dx + dy * dy);
            if length <= 1e-9 {
                continue;
            }
            let towards = Point {
                x: dx / length,
                y: dy / length,
            };
            let at = local[end];
            let mirrored = Point { x: at.x, y: -at.y };
            let (plain, flipped) = (
                times_conjugate(at, towards),
                times_conjugate(mirrored, towards),
            );
            let sums = &mut facing[from];
            sums.0.x += plain.0;
            sums.0.y += plain.1;
            sums.1.x += flipped.0;
            sums.1.y += flipped.1;
        }
    }
    let mut settled = vec![origin; count];
    for (at, offset) in local.iter().enumerate() {
        let group = group_of[at];
        let (plain, flipped) = facing[group];
        let norm = |p: Point| libm::sqrt(p.x * p.x + p.y * p.y);
        let (sum, mirror) = if norm(flipped) > norm(plain) {
            (flipped, true)
        } else {
            (plain, false)
        };
        // The rotation is conj(sum) / |sum|.
        let rotation = if norm(sum) > 1e-9 {
            (sum.x / norm(sum), -sum.y / norm(sum))
        } else {
            (1.0, 0.0)
        };
        let turned = turn(*offset, rotation, mirror);
        settled[at] = Point {
            x: centres[group].x + turned.x,
            y: centres[group].y + turned.y,
        };
    }
    settled
}

/// Lays a fresh layout onto the positions already shown: turned, mirrored or not, to fit the held
/// bodies best, then each held body exactly where it was.
fn hold_onto_shown(fresh: &mut [Point], held: &[Option<Point>]) {
    let pairs: Vec<(Point, Point)> = fresh
        .iter()
        .zip(held)
        .filter_map(|(at, held)| held.map(|shown| (*at, shown)))
        .collect();
    if pairs.is_empty() {
        return;
    }
    let (from_points, to_points): (Vec<Point>, Vec<Point>) = pairs.into_iter().unzip();
    if let Some((from, to, rotation, mirror)) = align(&from_points, &to_points) {
        for at in fresh.iter_mut() {
            let turned = turn(
                Point {
                    x: at.x - from.x,
                    y: at.y - from.y,
                },
                rotation,
                mirror,
            );
            *at = Point {
                x: turned.x + to.x,
                y: turned.y + to.y,
            };
        }
    }
    for (at, held) in fresh.iter_mut().zip(held) {
        if let Some(shown) = held {
            *at = *shown;
        }
    }
}

/// The positions of `input`'s bodies. For N = bodies + homes and L links, up to
/// `HOMES_FIRST_FROM`: O(N · (N + L) log N + sweeps · N²). Above it, the same per home and for the
/// homes, plus O(N + L) to compose; plus the separation passes.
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
    let home_rank: HashMap<&str, usize> = homes
        .iter()
        .enumerate()
        .map(|(rank, home)| (*home, rank))
        .collect();
    let home_of: Vec<Option<usize>> = bodies
        .iter()
        .map(|body| {
            body.home
                .as_deref()
                .and_then(|home| home_rank.get(home).copied())
        })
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
    let held: Vec<Option<Point>> = bodies
        .iter()
        .map(|body| input.held.get(&body.id).copied())
        .collect();
    let anyone_held = held.iter().any(Option::is_some);
    if count < 2 {
        // Nothing to lay out against: no body, or one where it was shown or at the origin.
        let discs: Vec<Body> = bodies
            .iter()
            .zip(&held)
            .map(|(body, held)| {
                let at = held.unwrap_or(Point { x: 0.0, y: 0.0 });
                Body {
                    id: body.id.clone(),
                    x: at.x,
                    y: at.y,
                    r: body.radius,
                    fixed: true,
                }
            })
            .collect();
        return ClusteredLayout {
            extent: extent_of(&discs),
            positions: discs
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
                .collect(),
        };
    }
    let folder = Folder {
        bodies: &bodies,
        home_count: homes.len(),
        home_of: &home_of,
        pairs: &pairs,
        inside_share: inside_shares(&pairs, &home_of),
    };
    let settled = if count + homes.len() > HOMES_FIRST_FROM {
        let mut fresh = homes_first(&folder);
        hold_onto_shown(&mut fresh, &held);
        fresh
    } else {
        whole_folder(&folder, &held)
    };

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
