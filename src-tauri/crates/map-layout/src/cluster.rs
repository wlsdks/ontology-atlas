//! One domain's member star: its capabilities through a local ForceAtlas2, spread to the room its
//! title leaves, and kept off the title block.

use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;

use crate::force_atlas2::{Spring, run_force_atlas2};
use crate::room::{Pair, farthest, least_move};
use crate::seed::{by_id, golden_angle, hypot, round_half_up, seed_unit, whole_count};
use crate::separate::{Body, separate_unless_stopped};
use crate::stop::Stop;
use crate::{Bounds, CapabilityDependency, Item, LayoutTokens, Point};

pub(crate) const TITLE_LEFT: &str = "\u{0}title-left";
pub(crate) const TITLE_RIGHT: &str = "\u{0}title-right";
const ANCHOR_PREFIX: &str = "\u{0}anchor:";
/// Bodies before the members: the domain and its title's two halves.
const MEMBERS_FROM: usize = 3;
pub(crate) const PACKING: f64 = 0.62;
const SEED_JITTER: f64 = 0.25;
const CLUSTER_SPREAD: f64 = 0.8;
const FULL_ITERATION_BODIES: usize = 64;
const TITLE_CLEAR_ROUNDS: u32 = 8;
const TITLE_CLEAR_SEPARATIONS: u32 = 6;
/// Shares of its title's room a member star is spread to, widest first; the first whose settled
/// star still ends inside the room is taken, so a spread never enlarges its cluster's footprint.
const STAR_ROOM_SHARES: [f64; 7] = [1.0, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4];
/// How far past its room, as a share of it, a star scaled to that room still ends inside it. The
/// scaled star ends a rounding error either side of the room, and the side follows the last bit of
/// a cosine, which JavaScript engines and `libm` round differently.
const ROOM_ROUNDING: f64 = 1e-9;
/// The angle step, in radians, at which a fan looks for the first bearing clear of a title.
const FAN_STEP: f64 = PI / 90.0;

/// A partner domain as a far anchor: the bearing from this domain's centre to the partner's.
pub(crate) struct Partner {
    pub domain_id: String,
    pub angle: f64,
}

pub(crate) struct LocalCluster {
    pub offsets: HashMap<String, Point>,
    pub reach: HashMap<String, f64>,
    pub footprint: f64,
}

pub(crate) struct ClusterInput<'a> {
    pub dependencies: &'a [&'a CapabilityDependency],
    pub domain_id: &'a str,
    pub items: &'a [Item],
    pub outward: f64,
    pub partners: &'a [Partner],
    pub degree: &'a HashMap<&'a str, u32>,
    pub pinned: &'a HashMap<String, Point>,
    /// Where a member that has gained elements since it was placed stood.
    pub grown: &'a HashMap<String, Point>,
    /// The domain's pinned centre; its members' pins apply only when the domain itself is pinned.
    pub centre: Option<Point>,
    pub title: Bounds,
    pub room: f64,
    pub member_clearance: f64,
    pub stop: &'a Stop<'a>,
}

pub(crate) fn element_fan_radius(count: usize, tokens: &LayoutTokens) -> f64 {
    if count == 0 {
        return 0.0;
    }
    tokens.element_hole + tokens.element_pitch * libm::sqrt(count as f64 / PI / PACKING)
}

pub(crate) fn item_reach(item: &Item, tokens: &LayoutTokens) -> f64 {
    reach_with(item.element_ids.len(), tokens)
}

/// How far from its place an item of `elements` elements reaches.
pub(crate) fn reach_with(elements: usize, tokens: &LayoutTokens) -> f64 {
    (tokens.cap_spacing / 2.0).max(element_fan_radius(elements, tokens))
}

pub(crate) fn estimate_footprint(items: &[Item], tokens: &LayoutTokens) -> f64 {
    footprint_of(items.iter().map(|item| item.element_ids.len()), tokens)
}

/// The radius a domain of items with so many elements each covers. O(items).
pub(crate) fn footprint_of(elements: impl Iterator<Item = usize>, tokens: &LayoutTokens) -> f64 {
    let mut area = PI * (tokens.domain_clearance * tokens.domain_clearance);
    for count in elements {
        let r = reach_with(count, tokens) + tokens.cap_spacing / 2.0;
        area += (PI * (r * r)) / PACKING;
    }
    libm::sqrt(area / PI)
}

/// Exact ForceAtlas2 costs O(iterations · n²) and a fit runs it once per pass. A cluster past
/// `FULL_ITERATION_BODIES` gets the iterations that keep that size's pair work, down to one pass.
fn budgeted_iterations(iterations: u32, body_count: usize) -> u32 {
    if body_count <= FULL_ITERATION_BODIES {
        return iterations;
    }
    let ratio = FULL_ITERATION_BODIES as f64 / body_count as f64;
    let budget = round_half_up(f64::from(iterations) * (ratio * ratio)).max(1.0);
    iterations.min(whole_count(budget))
}

/// Members by dependency degree, most first, then by id: the order the spiral seeds them in.
/// O(n log n).
pub(crate) fn ranked_members<'i>(items: &'i [Item], degree: &HashMap<&str, u32>) -> Vec<&'i Item> {
    let degree_of = |id: &str| degree.get(id).copied().unwrap_or(0);
    let mut ranked: Vec<&Item> = items.iter().collect();
    ranked.sort_by(|a, b| {
        degree_of(&b.id)
            .cmp(&degree_of(&a.id))
            .then_with(|| by_id(&a.id, &b.id))
    });
    ranked
}

/// Where the `k`-th of `count` ranked members starts, about its domain: a golden-angle spiral from
/// the domain's clearance out to its estimated footprint, turned to `outward`. O(1).
pub(crate) fn spiral_seed(
    k: usize,
    count: usize,
    estimate: f64,
    outward: f64,
    id: &str,
    tokens: &LayoutTokens,
) -> Point {
    let (k, count) = (k as f64, count as f64);
    let radius = tokens.domain_clearance
        + (estimate - tokens.domain_clearance) * libm::sqrt((k + 0.5) / count);
    let angle = outward + k * golden_angle() + (seed_unit(id) - 0.5) * SEED_JITTER;
    Point {
        x: libm::cos(angle) * radius,
        y: libm::sin(angle) * radius,
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
pub(crate) fn layout_cluster(input: &ClusterInput<'_>, tokens: &LayoutTokens) -> LocalCluster {
    let ClusterInput {
        domain_id,
        items,
        title,
        room,
        member_clearance,
        stop,
        ..
    } = *input;
    let reach: HashMap<String, f64> = items
        .iter()
        .map(|it| (it.id.clone(), item_reach(it, tokens)))
        .collect();
    let reach_of = |id: &str| reach.get(id).copied().unwrap_or(0.0);
    let ranked = ranked_members(items, input.degree);
    let estimate = estimate_footprint(items, tokens);

    let mut bodies = vec![Body {
        id: domain_id.to_string(),
        x: 0.0,
        y: 0.0,
        r: tokens.domain_clearance.max(title.min_y),
        fixed: true,
    }];
    let title_w = title.max_x - title.min_x;
    let title_mid_y = f64::midpoint(title.min_y, title.max_y);
    let title_r = (title_w / 4.0).max((title.max_y - title.min_y) / 2.0);
    bodies.push(Body {
        id: TITLE_LEFT.to_string(),
        x: title.min_x + title_w / 4.0,
        y: title_mid_y,
        r: title_r,
        fixed: true,
    });
    bodies.push(Body {
        id: TITLE_RIGHT.to_string(),
        x: title.max_x - title_w / 4.0,
        y: title_mid_y,
        r: title_r,
        fixed: true,
    });
    let mut any_pinned = false;
    let count = ranked.len();
    for (k, item) in ranked.iter().enumerate() {
        let pin = input
            .centre
            .and_then(|centre| input.pinned.get(&item.id).map(|pin| (pin, centre)));
        any_pinned |= pin.is_some();
        let (x, y) = if let Some((pin, centre)) = pin {
            (pin.x - centre.x, pin.y - centre.y)
        } else {
            let seed = spiral_seed(k, count, estimate, input.outward, &item.id, tokens);
            (seed.x, seed.y)
        };
        bodies.push(Body {
            id: item.id.clone(),
            x,
            y,
            r: reach_of(&item.id) + tokens.cap_spacing / 2.0,
            fixed: pin.is_some(),
        });
    }
    if let Some(centre) = input.centre {
        any_pinned |= settle_grown(&mut bodies, input.grown, centre, tokens, stop);
    }
    let relaxed_count = bodies.len();

    let mut springs: Vec<Spring> = items
        .iter()
        .map(|it| Spring {
            a: domain_id.to_string(),
            b: it.id.clone(),
            weight: 1.0,
        })
        .collect();
    let members: HashSet<&str> = items.iter().map(|it| it.id.as_str()).collect();
    let mut anchor_of: HashMap<&str, String> = HashMap::new();
    for p in input.partners {
        let id = format!("{ANCHOR_PREFIX}{}", p.domain_id);
        let (x, y) = (
            libm::cos(p.angle) * estimate * tokens.anchor_reach,
            libm::sin(p.angle) * estimate * tokens.anchor_reach,
        );
        bodies.push(Body {
            id: id.clone(),
            x,
            y,
            r: 1.0,
            fixed: true,
        });
        anchor_of.insert(p.domain_id.as_str(), id);
    }
    for dep in input.dependencies {
        let inside = if members.contains(dep.from.as_str()) {
            &dep.from
        } else if members.contains(dep.to.as_str()) {
            &dep.to
        } else {
            continue;
        };
        let from_inside = inside == &dep.from;
        let other = if from_inside { &dep.to } else { &dep.from };
        if members.contains(other.as_str()) {
            springs.push(Spring {
                a: dep.from.clone(),
                b: dep.to.clone(),
                weight: tokens.anchor_weight * 2.0,
            });
            continue;
        }
        let other_domain = if from_inside {
            &dep.to_domain
        } else {
            &dep.from_domain
        };
        if let Some(anchor) = anchor_of.get(other_domain.as_str()) {
            springs.push(Spring {
                a: inside.clone(),
                b: anchor.clone(),
                weight: tokens.anchor_weight,
            });
        }
    }
    let iterations = if ranked.is_empty() {
        0
    } else {
        budgeted_iterations(tokens.capability_iterations, bodies.len())
    };
    let placed = run_force_atlas2(&bodies, &springs, iterations, stop);
    bodies.truncate(relaxed_count);
    let mut relaxed = bodies;
    for (b, at) in relaxed.iter_mut().zip(&placed) {
        if !b.fixed && members.contains(b.id.as_str()) {
            b.x = at.x;
            b.y = at.y;
        }
    }
    let member_range = MEMBERS_FROM..relaxed.len();
    let movable_count = movable(&relaxed).count();

    if !any_pinned && movable_count > 0 {
        let sum = movable(&relaxed).fold(0.0, |s, b| s + b.x * b.x + b.y * b.y);
        let rms = libm::sqrt(sum / movable_count as f64);
        let target = estimate * CLUSTER_SPREAD + tokens.domain_clearance / 2.0;
        if rms > 1e-6 {
            let s = target / rms;
            for b in movable_mut(&mut relaxed) {
                b.x *= s;
                b.y *= s;
            }
        }
    }

    let clear_title = |relaxed: &mut Vec<Body>| {
        fan_clear_of(relaxed, member_range.clone(), &title, member_clearance);
        separate_unless_stopped(relaxed, 0.0, tokens.relax_rounds, stop);
        let mut round = 0;
        while round < TITLE_CLEAR_ROUNDS
            && !stop.seen()
            && clear_box(relaxed, member_range.clone(), &title, member_clearance)
        {
            separate_unless_stopped(relaxed, 0.0, TITLE_CLEAR_SEPARATIONS, stop);
            round += 1;
        }
        clear_box(relaxed, member_range.clone(), &title, member_clearance);
        if any_pinned {
            clear_of_pinned(relaxed, stop);
        }
    };
    let snapshot = |relaxed: &Vec<Body>| {
        movable(relaxed)
            .map(|b| (b.x, b.y, b.r))
            .collect::<Vec<_>>()
    };
    let restore = |relaxed: &mut Vec<Body>, to: &[(f64, f64, f64)]| {
        for (b, &(x, y, r)) in movable_mut(relaxed).zip(to) {
            b.x = x;
            b.y = y;
            b.r = r;
        }
    };
    let natural = snapshot(&relaxed);
    clear_title(&mut relaxed);
    if !any_pinned && star_reach(&relaxed, &reach_of) < room {
        let settled = snapshot(&relaxed);
        let mut taken = false;
        for share in STAR_ROOM_SHARES {
            if stop.seen() {
                break;
            }
            restore(&mut relaxed, &natural);
            if star_reach(&relaxed, &reach_of) >= room * share {
                break;
            }
            scale_star_to(&mut relaxed, &reach_of, room * share);
            for b in movable_mut(&mut relaxed) {
                b.r = b.r.max(member_clearance);
            }
            clear_title(&mut relaxed);
            // The star was just scaled to end at `room`: without the slack, rounding decides this.
            taken = star_reach(&relaxed, &reach_of) <= room * (1.0 + ROOM_ROUNDING);
            if taken {
                break;
            }
        }
        if !taken {
            restore(&mut relaxed, &settled);
        }
    }

    let mut offsets = HashMap::with_capacity(items.len());
    let mut footprint = tokens.domain_clearance.max(room);
    for b in &relaxed {
        if !members.contains(b.id.as_str()) {
            continue;
        }
        offsets.insert(b.id.clone(), Point { x: b.x, y: b.y });
        footprint = footprint.max(hypot(b.x, b.y) + reach_of(&b.id));
    }
    LocalCluster {
        offsets,
        reach,
        footprint,
    }
}

/// How far member `k` must go along `along` to leave the bodies `from` keeps, `slack` short of the
/// room they ask for; `None` when it is clear. O(n).
fn member_leaves_at(
    bodies: &[Body],
    k: usize,
    keeps: &impl Fn(usize, &Body) -> bool,
    slack: f64,
    along: Point,
    gone: f64,
) -> Option<f64> {
    let member = bodies.get(k)?;
    let pairs = bodies
        .iter()
        .enumerate()
        .filter(|&(other, b)| other != k && keeps(other, b))
        .map(|(_, b)| Pair {
            from: Point {
                x: member.x,
                y: member.y,
            },
            to: Point { x: b.x, y: b.y },
            keep: member.r + b.r - slack,
        });
    farthest(pairs, along, gone)
}

/// Takes member `k` off the bodies it keeps from by the least move, when it is over one. O(n)
/// for a clear member.
fn clear_member(
    bodies: &mut [Body],
    k: usize,
    keeps: &impl Fn(usize, &Body) -> bool,
    slack: f64,
    stop: &Stop<'_>,
) {
    let still = Point { x: 1.0, y: 0.0 };
    if member_leaves_at(bodies, k, keeps, slack, still, 0.0).is_none() {
        return;
    }
    let shift = least_move(
        |along, gone| member_leaves_at(bodies, k, keeps, 0.0, along, gone),
        stop,
    );
    if let (Some(b), Some(shift)) = (bodies.get_mut(k), shift) {
        b.x += shift.x;
        b.y += shift.y;
    }
}

/// Puts each member that gained elements where it stood, or by the least move off a neighbour its
/// fan now covers, and fixes it there; reports whether there was one. O(grown · n).
fn settle_grown(
    bodies: &mut [Body],
    grown: &HashMap<String, Point>,
    centre: Point,
    tokens: &LayoutTokens,
    stop: &Stop<'_>,
) -> bool {
    let mut any = false;
    for k in MEMBERS_FROM..bodies.len() {
        let Some(b) = bodies.get_mut(k) else { break };
        let Some(at) = grown.get(&b.id).filter(|_| !b.fixed) else {
            continue;
        };
        b.x = at.x - centre.x;
        b.y = at.y - centre.y;
        clear_member(bodies, k, &|_, b| b.fixed, tokens.cap_spacing, stop);
        if let Some(b) = bodies.get_mut(k) {
            b.fixed = true;
        }
        any = true;
    }
    any
}

/// The last word for new members among ones that keep their place: a separation can leave one
/// wedged between two fixed discs. O(movable · n) when all are clear.
fn clear_of_pinned(bodies: &mut [Body], stop: &Stop<'_>) {
    for k in MEMBERS_FROM..bodies.len() {
        if bodies.get(k).is_some_and(|b| !b.fixed) {
            // The members after it are cleared off this one in turn.
            clear_member(bodies, k, &|other, b| b.fixed || other < k, 1.0, stop);
        }
    }
}

/// The members that may move, in body order: every body after the domain and its two title
/// halves is a member, and a pinned one is fixed.
fn movable(bodies: &[Body]) -> impl Iterator<Item = &Body> {
    bodies.iter().skip(MEMBERS_FROM).filter(|b| !b.fixed)
}

fn movable_mut(bodies: &mut [Body]) -> impl Iterator<Item = &mut Body> {
    bodies.iter_mut().skip(MEMBERS_FROM).filter(|b| !b.fixed)
}

/// How far a member star reaches from its domain: the farthest member's centre plus its own reach. O(n).
fn star_reach(bodies: &[Body], reach_of: &impl Fn(&str) -> f64) -> f64 {
    movable(bodies).fold(0.0, |outer: f64, b| {
        outer.max(hypot(b.x, b.y) + reach_of(&b.id))
    })
}

/// Scales a member star about its domain so the member that reaches farthest ends at `room`: a
/// title is a fixed size on screen, so on a crowded overview the star takes the room its title
/// reserves instead of leaving it empty. O(n).
fn scale_star_to(bodies: &mut [Body], reach_of: &impl Fn(&str) -> f64, room: f64) {
    let mut far: Option<(f64, f64, f64)> = None;
    let mut outer = 0.0;
    for b in movable(bodies) {
        let at = hypot(b.x, b.y) + reach_of(&b.id);
        if at > outer {
            outer = at;
            far = Some((b.x, b.y, reach_of(&b.id)));
        }
    }
    let Some((x, y, far_reach)) = far else {
        return;
    };
    let s = (room - far_reach) / hypot(x, y);
    for b in movable_mut(bodies) {
        b.x *= s;
        b.y *= s;
    }
}

fn distance_to_box(x: f64, y: f64, bounds: &Bounds) -> f64 {
    hypot(
        x - bounds.max_x.min(bounds.min_x.max(x)),
        y - bounds.max_y.min(bounds.min_y.max(y)),
    )
}

/// Turns a star into a fan that leaves the title's wedge open. Each movable body keeps its distance
/// from the domain and its bearing from straight up is compressed into the arc that clears the box
/// at that distance; a body farther out than the box's far side keeps its bearing. O(n / FAN_STEP).
fn fan_clear_of(
    bodies: &mut [Body],
    members: std::ops::Range<usize>,
    bounds: &Bounds,
    member_clearance: f64,
) {
    for b in bodies.get_mut(members).into_iter().flatten() {
        if b.fixed {
            continue;
        }
        let distance = hypot(b.x, b.y);
        if distance <= 1e-6 {
            continue;
        }
        let r = b.r.max(member_clearance);
        let mut open = PI;
        while open > FAN_STEP
            && distance_to_box(
                libm::sin(open) * distance,
                -libm::cos(open) * distance,
                bounds,
            ) < r
        {
            open -= FAN_STEP;
        }
        let bearing = libm::atan2(b.x, -b.y) * (open / PI);
        b.x = libm::sin(bearing) * distance;
        b.y = -libm::cos(bearing) * distance;
    }
}

/// Pushes each movable body out of a fixed box the shortest way, keeping its clearance from the
/// edge; reports whether any moved. O(n).
fn clear_box(
    bodies: &mut [Body],
    members: std::ops::Range<usize>,
    bounds: &Bounds,
    member_clearance: f64,
) -> bool {
    let mut moved = false;
    for b in bodies.get_mut(members).into_iter().flatten() {
        if b.fixed {
            continue;
        }
        let r = b.r.max(member_clearance);
        let nx = bounds.max_x.min(bounds.min_x.max(b.x));
        let ny = bounds.max_y.min(bounds.min_y.max(b.y));
        let d = hypot(b.x - nx, b.y - ny);
        if d >= r {
            continue;
        }
        if d > 1e-6 {
            b.x = nx + ((b.x - nx) / d) * r;
            b.y = ny + ((b.y - ny) / d) * r;
        } else {
            let exits = [
                b.y - bounds.min_y,
                bounds.max_y - b.y,
                b.x - bounds.min_x,
                bounds.max_x - b.x,
            ];
            let least = exits.iter().copied().fold(f64::INFINITY, f64::min);
            match exits.iter().position(|&e| e == least) {
                Some(0) => b.y = bounds.min_y - r,
                Some(1) => b.y = bounds.max_y + r,
                Some(2) => b.x = bounds.min_x - r,
                _ => b.x = bounds.max_x + r,
            }
        }
        moved = true;
    }
    moved
}
