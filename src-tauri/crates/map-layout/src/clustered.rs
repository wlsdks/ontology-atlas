//! The organization map's positions (`docs/specs/2026-12-04-organization-map.md`): one
//! ForceAtlas2 over every document, a spring per link and a weaker one from each document to an
//! invisible anchor of its home, so homes gather softly; then each home is drawn in towards its
//! anchor, the anchors towards the middle, and every body is separated by the radius it was
//! given. A held body is fixed where it was shown and still pushes and pulls the others.
//!
//! The same input in any order gives the same bytes: bodies are sorted by id, seeds come from a
//! hash of the id, the iteration count is fixed, and nothing reads a clock or a random source.

use std::collections::{HashMap, HashSet};

use crate::force_atlas2::{run_force_atlas2, Spring};
use crate::seed::{by_id, golden_angle, seed_angle, seed_unit};
use crate::separate::{separate, Body};
use crate::{grow, Bounds, Point};

/// Screen pixels per ForceAtlas2 unit. ForceAtlas2 settles two linked documents a few units apart
/// and moves a body at most about one unit an iteration, so it runs in these units and the result
/// is scaled out.
const WORLD_PER_UNIT: f64 = 8.0;
const LINK_WEIGHT: f64 = 1.0;
/// Weaker than a link, so a document's own lines still decide where it sits inside its home.
const HOME_WEIGHT: f64 = 0.5;
const ITERATIONS: u32 = 500;
/// The distance between successive homes on the seed spiral, in units.
const HOME_SPACING: f64 = 7.0;
/// How far from its home's anchor a document is seeded, at most, in units.
const SEED_REACH: f64 = 3.0;
/// An anchor's radius in units: ForceAtlas2 reads a radius of 0 as 1, and an anchor takes no room.
const ANCHOR_RADIUS: f64 = 1e-3;
/// Rounds that draw each home's documents in towards its anchor, and a document with no home
/// towards the middle, separating after each. ForceAtlas2's anchors repel each other by their
/// combined weight, which leaves homes far apart and a hole at each anchor; these rounds close both.
const GATHER_ROUNDS: u32 = 30;
/// The share of its distance to the middle an anchor with no held document moves each round.
const CENTRE_PULL: f64 = 0.02;
/// The share of its distance to its anchor a document moves each round.
const GATHER_PULL: f64 = 0.08;
const GATHER_SEPARATIONS: u32 = 4;
/// The clear space kept between two bodies' radii, in pixels.
const BODY_GAP: f64 = 6.0;
const SEPARATION_ROUNDS: u32 = 200;
/// What an anchor's id starts with: no slug starts with a NUL.
const ANCHOR_PREFIX: &str = "\u{0}home:";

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

fn anchor_id(home: &str) -> String {
    format!("{ANCHOR_PREFIX}{home}")
}

fn around(centre: Point, angle: f64, reach: f64) -> Point {
    Point {
        x: centre.x + libm::cos(angle) * reach,
        y: centre.y + libm::sin(angle) * reach,
    }
}

/// Where each home's anchor starts, in units: the middle of its held bodies when it has any, else
/// a place on a golden-angle spiral by the home's rank.
fn anchor_seeds(
    homes: &[&str],
    bodies: &[&ClusteredBody],
    held: &HashMap<String, Point>,
) -> HashMap<String, Point> {
    let mut held_sums: HashMap<&str, (f64, f64, f64)> = HashMap::new();
    for body in bodies {
        if let (Some(home), Some(at)) = (body.home.as_deref(), held.get(&body.id)) {
            let sum = held_sums.entry(home).or_insert((0.0, 0.0, 0.0));
            sum.0 += at.x / WORLD_PER_UNIT;
            sum.1 += at.y / WORLD_PER_UNIT;
            sum.2 += 1.0;
        }
    }
    homes
        .iter()
        .enumerate()
        .map(|(rank, home)| {
            let at = match held_sums.get(home) {
                Some((x, y, count)) => Point {
                    x: x / count,
                    y: y / count,
                },
                None => around(
                    Point { x: 0.0, y: 0.0 },
                    rank as f64 * golden_angle(),
                    HOME_SPACING * libm::sqrt(rank as f64 + 0.5),
                ),
            };
            (home.to_string(), at)
        })
        .collect()
}

/// The positions of `input`'s bodies. O(iterations · (B + H)²) for B bodies and H homes, plus the
/// separation passes.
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
    let anchors = anchor_seeds(&homes, &bodies, &input.held);
    let origin = Point { x: 0.0, y: 0.0 };
    let anchor_of = |body: &ClusteredBody| {
        body.home
            .as_deref()
            .and_then(|home| anchors.get(home).copied())
    };

    let mut force_bodies: Vec<Body> = bodies
        .iter()
        .map(|body| {
            let r = body.radius / WORLD_PER_UNIT;
            match input.held.get(&body.id) {
                Some(at) => Body {
                    id: body.id.clone(),
                    x: at.x / WORLD_PER_UNIT,
                    y: at.y / WORLD_PER_UNIT,
                    r,
                    fixed: true,
                },
                None => {
                    let reach =
                        SEED_REACH * (0.5 + 0.5 * seed_unit(&format!("{}\u{0}reach", body.id)));
                    let at = around(
                        anchor_of(body).unwrap_or(origin),
                        seed_angle(&body.id),
                        reach,
                    );
                    Body {
                        id: body.id.clone(),
                        x: at.x,
                        y: at.y,
                        r,
                        fixed: false,
                    }
                }
            }
        })
        .collect();
    let document_count = force_bodies.len();
    force_bodies.extend(homes.iter().map(|home| {
        let at = anchors.get(*home).copied().unwrap_or(origin);
        Body {
            id: anchor_id(home),
            x: at.x,
            y: at.y,
            r: ANCHOR_RADIUS,
            fixed: false,
        }
    }));
    let mut springs: Vec<Spring> = input
        .links
        .iter()
        .map(|link| Spring {
            a: link.from.clone(),
            b: link.to.clone(),
            weight: LINK_WEIGHT,
        })
        .collect();
    springs.extend(bodies.iter().filter_map(|body| {
        Some(Spring {
            a: body.id.clone(),
            b: anchor_id(body.home.as_deref()?),
            weight: HOME_WEIGHT,
        })
    }));
    let settled = run_force_atlas2(&force_bodies, &springs, ITERATIONS);

    let settled_anchors: HashMap<&str, Point> = homes
        .iter()
        .zip(settled.iter().skip(document_count))
        .map(|(home, at)| {
            (
                *home,
                Point {
                    x: at.x * WORLD_PER_UNIT,
                    y: at.y * WORLD_PER_UNIT,
                },
            )
        })
        .collect();
    let mut discs: Vec<Body> = bodies
        .iter()
        .zip(&settled)
        .map(|(body, at)| {
            let held = input.held.get(&body.id);
            let at = held.copied().unwrap_or(Point {
                x: at.x * WORLD_PER_UNIT,
                y: at.y * WORLD_PER_UNIT,
            });
            Body {
                id: body.id.clone(),
                x: at.x,
                y: at.y,
                r: body.radius,
                fixed: held.is_some(),
            }
        })
        .collect();
    let held_homes: HashSet<&str> = bodies
        .iter()
        .filter(|body| input.held.contains_key(&body.id))
        .filter_map(|body| body.home.as_deref())
        .collect();
    // Each document's point to gather towards, and whether that point moves to the middle: a home
    // with a held document stays where it was shown.
    let mut gather_points: Vec<(Point, bool)> = bodies
        .iter()
        .map(|body| match body.home.as_deref() {
            Some(home) => (
                settled_anchors.get(home).copied().unwrap_or(origin),
                !held_homes.contains(home),
            ),
            None => (origin, false),
        })
        .collect();
    for _ in 0..GATHER_ROUNDS {
        for (point, moves) in gather_points.iter_mut() {
            if *moves {
                point.x *= 1.0 - CENTRE_PULL;
                point.y *= 1.0 - CENTRE_PULL;
            }
        }
        for (disc, (anchor, _)) in discs.iter_mut().zip(&gather_points) {
            if !disc.fixed {
                disc.x += (anchor.x - disc.x) * GATHER_PULL;
                disc.y += (anchor.y - disc.y) * GATHER_PULL;
            }
        }
        separate(&mut discs, BODY_GAP, GATHER_SEPARATIONS);
    }
    separate(&mut discs, BODY_GAP, SEPARATION_ROUNDS);

    let mut extent: Option<Bounds> = None;
    let positions = discs
        .into_iter()
        .map(|disc| {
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
            (disc.id, at)
        })
        .collect();
    ClusteredLayout {
        positions,
        extent: extent.unwrap_or(Bounds {
            min_x: 0.0,
            min_y: 0.0,
            max_x: 0.0,
            max_y: 0.0,
        }),
    }
}
