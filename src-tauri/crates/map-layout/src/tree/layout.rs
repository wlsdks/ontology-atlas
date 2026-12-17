//! Where each node of the tree stands: hubs on a dome over the trunk, a crown of branches round
//! each, leaves fanned at the twigs' ends. Lengths are world units; the trunk base is the origin
//! and y is up. A node reads only its anchor's frame, its ordinal, its sibling count, its own
//! subtree's size and a hash of its id, so adding a concept moves as little as it can.
#![allow(
    clippy::indexing_slicing,
    reason = "every index is a node of the preorder the model made, and every list has one entry a node"
)]

use std::f64::consts::PI;

use super::model::{NodeKind, TreeModel};
use crate::concept_graph::ConceptGraph;
use crate::seed::{golden_angle, hypot, round_half_up};
use crate::stop::{Stop, Stopped};

/// The trunk's two inner control points as fractions of its height, a slight S-bend.
const TRUNK_CONTROLS: [Vec3; 2] = [Vec3(-0.04, 0.34, 0.02), Vec3(0.05, 0.69, -0.014)];
/// The trunk's share of the tree's nominal height: trunk, dome radius, crown height.
const TRUNK_SHARE: f64 = 0.2;
/// A crown's nominal height above its hub; crowns keep their size at every domain count.
const CROWN_TOP: f64 = 250.0;

/// Hubs lie on a dome over the trunk top: domain k at azimuth slot k of D and squared cap radius
/// frac(k * golden), a Fibonacci lattice, so neighbours by index share a sector. Hub 0 takes the
/// top and its fair share 1/D of the cap; the others fill the rest.
const DOME_HALF_ANGLE: f64 = (60.0 * PI) / 180.0;
/// Distance kept between neighbouring hubs; the dome's radius grows with the square root of D.
const HUB_SPACING: f64 = 640.0;
const DOME_RADIUS_MIN: f64 = 420.0;
const DOME_RADIUS_JITTER: f64 = 0.04;
const DOMAIN_AZIMUTH_START: f64 = (200.0 * PI) / 180.0;

/// The tree turns about its trunk so that, seen from the rest pose, nominal crowns of one size
/// stand apart. Only the domain count decides the turn, so adding a concept never turns the tree.
const FACING_TURNS: u32 = 72;
/// The view's pitch at rest, the one number this layout shares with the camera
/// (`TREE_PITCH_REST` in `src/widgets/ontology-map/model/tree-view/tree-camera.ts`).
pub const REST_PITCH: f64 = 0.42;
/// A nominal crown's centre lies this far from its hub along the crown axis.
const NOMINAL_CROWN_REACH: f64 = 100.0;
/// A trunk fork leans toward its sector at this squared cap radius.
const FORK_DOME_SPREAD: f64 = 0.3;

/// The low shoot holding concepts under no domain: below the dome's rim, part way out.
const LOOSE_POLAR: f64 = (70.0 * PI) / 180.0;
const LOOSE_REACH_SHARE: f64 = 0.45;

/// A crown opens around `out * CROWN_AXIS_OUT + up`.
const CROWN_AXIS_OUT: f64 = 0.7;
const CROWN_HALF_ANGLE: f64 = 1.05;
const CROWN_HALF_ANGLE_PER_CHILD: f64 = 0.03;
const CROWN_HALF_ANGLE_MAX: f64 = 1.35;
/// Least upward component of a branch direction, so no branch droops below its hub.
const CROWN_FLOOR_Y: f64 = 0.12;
const BRANCH_LENGTH: f64 = 90.0;
const BRANCH_LENGTH_PER_TWIG: f64 = 8.0;
const BRANCH_LENGTH_PER_ROOT_SIBLING: f64 = 18.0;
const BRANCH_LENGTH_JITTER: f64 = 14.0;

/// A fork at nesting level k sits at 1 - FORK_STEP^k of its branches' base length, or of the
/// dome's radius.
const FORK_STEP: f64 = 0.7;
const FORK_AXIS_PULL: f64 = 0.5;
/// A stem carrying a domain's or the loose shoot's own elements, out from the hub.
const STEM_LENGTH: f64 = 36.0;

const TWIG_LIMIT: u32 = 12;
const TWIG_LENGTH: f64 = 42.0;
const TWIG_LENGTH_JITTER: f64 = 7.0;
const TWIG_HALF_ANGLE: f64 = 1.25;
/// Leaves fan around their capability's direction tilted up by this much.
const LEAF_AXIS_RISE: f64 = 0.25;
/// A domain's own leaves hang out and slightly down, below its branches.
const DOMAIN_LEAF_DROP: f64 = 0.2;
/// Least distance between two leaves of one head.
const LEAF_PITCH: f64 = 10.0;
/// Least neighbour distance of a unit golden-angle disc, measured 1.546 over its first 4,000 points.
const GOLDEN_DISC_MIN_SPACING: f64 = 1.5;
const HEAD_SPACING: f64 = LEAF_PITCH / GOLDEN_DISC_MIN_SPACING;
const HEAD_STEM_PER_RADIUS: f64 = 0.6;
const HEAD_DOME: f64 = 0.35;

const CURVE_HANDLE: f64 = 0.33;
const CURVE_LEAVE_HEADING: f64 = 0.8;
const CURVE_ARRIVE_DIRECTION: f64 = 0.6;

/// Wood keeps its cross-section through a fork: each child starts with the share of its parent's
/// end area that its subtree's concepts carry. Widths are shares of the tree's height.
const TRUNK_WIDTH: [f64; 2] = [0.03, 0.02];
const BRANCH_TAPER: f64 = 0.8;
const LEAF_TAPER: f64 = 0.4;
/// Least width, so a twig of a very large tree stays drawable; below it a fork gains area.
const WIDTH_FLOOR: f64 = 0.0002;

/// Covers `f32` rounding of positions a few thousand units from the origin.
const BOUND_EPSILON: f64 = 0.01;
/// Golden-section steps for the height of the tree sphere's centre; each narrows the range by 0.618.
const TREE_SPHERE_SEARCH_STEPS: u32 = 40;
/// `(√5 − 1) / 2`.
const GOLDEN_RATIO_INVERSE: f64 = 0.618_033_988_749_894_9;
const TAU: f64 = PI * 2.0;

/// Nodes placed between two asks whether to stop.
const NODES_PER_STOP: usize = 1024;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Vec3(f64, f64, f64);

impl Vec3 {
    const UP: Vec3 = Vec3(0.0, 1.0, 0.0);

    fn plus(self, o: Vec3) -> Vec3 {
        Vec3(self.0 + o.0, self.1 + o.1, self.2 + o.2)
    }

    fn minus(self, o: Vec3) -> Vec3 {
        Vec3(self.0 - o.0, self.1 - o.1, self.2 - o.2)
    }

    fn times(self, k: f64) -> Vec3 {
        Vec3(self.0 * k, self.1 * k, self.2 * k)
    }

    fn over(self, k: f64) -> Vec3 {
        Vec3(self.0 / k, self.1 / k, self.2 / k)
    }

    fn length(self) -> f64 {
        hypot3(self.0, self.1, self.2)
    }

    /// The length, or 1 for the zero vector, so dividing by it is safe.
    fn divisor(self) -> f64 {
        let length = self.length();
        if length == 0.0 {
            1.0
        } else {
            length
        }
    }

    fn unit(self) -> Vec3 {
        self.over(self.divisor())
    }

    fn to_f32(self) -> [f32; 3] {
        [self.0 as f32, self.1 as f32, self.2 as f32]
    }
}

/// `Math.hypot` of three values, scaled and summed as [`hypot`] does.
fn hypot3(x: f64, y: f64, z: f64) -> f64 {
    let values = [x.abs(), y.abs(), z.abs()];
    let max = values.into_iter().fold(0.0_f64, f64::max);
    if max == 0.0 {
        return 0.0;
    }
    let (mut sum, mut compensation) = (0.0_f64, 0.0_f64);
    for value in values {
        let scaled = value / max;
        let summand = scaled * scaled - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    libm::sqrt(sum) * max
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Sphere {
    pub centre: [f64; 3],
    pub radius: f64,
}

/// One entry a node, in the model's preorder, at the precision the view draws with.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TreeLayout {
    /// Node 0 stands at the top of the trunk.
    pub position: Vec<[f32; 3]>,
    /// The inner control points of the cubic from the parent, from the origin for node 0.
    pub control: Vec<[f32; 6]>,
    /// Branch thickness at the parent's end and at the node's.
    pub width_start: Vec<f32>,
    pub width_end: Vec<f32>,
    /// Centre and radius of a sphere holding the subtree.
    pub bound: Vec<[f32; 4]>,
    /// Least distance between two children; 0 for a leaf.
    pub child_pitch: Vec<f32>,
    /// Path length from the trunk base, 0 to 1.
    pub reach: Vec<f32>,
    /// The least sphere centred on the trunk axis that holds the whole tree.
    pub sphere: Sphere,
}

/// A jitter in -1..1 from an id's UTF-16 units; 0 for a node without one.
fn hash_unit(id: Option<&str>, salt: u32) -> f64 {
    let Some(id) = id else { return 0.0 };
    let mut h = 0x811c_9dc5_u32 ^ (salt + 1).wrapping_mul(0x9e37_79b9);
    for unit in id.encode_utf16() {
        h = (h ^ u32::from(unit)).wrapping_mul(0x0100_0193);
    }
    h = (h ^ (h >> 16)).wrapping_mul(0x85eb_ca6b);
    h = (h ^ (h >> 13)).wrapping_mul(0xc2b2_ae35);
    h ^= h >> 16;
    (f64::from(h) / 4_294_967_296.0) * 2.0 - 1.0
}

/// The dome's radius for D hubs `HUB_SPACING` apart on a cap of `DOME_HALF_ANGLE`.
fn dome_radius(domains: f64) -> f64 {
    let cap_area = TAU * (1.0 - libm::cos(DOME_HALF_ANGLE));
    DOME_RADIUS_MIN.max(HUB_SPACING * libm::sqrt(domains / cap_area))
}

/// Polar angle on the dome for a squared cap radius in 0..1, area-uniform.
fn dome_polar(cap_radius_sq: f64) -> f64 {
    libm::acos(1.0 - cap_radius_sq * (1.0 - libm::cos(DOME_HALF_ANGLE)))
}

/// Hub 0 tops the dome; the others spread over the rest of the cap by a golden-ratio step.
fn domain_cap_radius_sq(slot: u32, domains: f64) -> f64 {
    if slot == 0 {
        return 0.0;
    }
    1.0 / domains + (1.0 - 1.0 / domains) * ((f64::from(slot) * GOLDEN_RATIO_INVERSE) % 1.0)
}

fn slot_azimuth(slot: f64, domains: f64, turn: f64) -> f64 {
    DOMAIN_AZIMUTH_START + turn + ((slot + 0.5) * TAU) / domains
}

/// The sampled turn whose nominal crown centres, seen orthographically at the rest pitch, keep the
/// largest least distance; the lowest turn wins a tie. It reads only the domain count. `None` when
/// stopped. O(FACING_TURNS · D log D) while the centres spread out, and never more than every pair.
fn facing_turn(domains: u32, stop: &Stop<'_>) -> Option<f64> {
    if domains < 2 {
        return Some(0.0);
    }
    let count = f64::from(domains);
    let dome = dome_radius(count);
    let (cos_pitch, sin_pitch) = (libm::cos(REST_PITCH), libm::sin(REST_PITCH));
    let axis_length = hypot(CROWN_AXIS_OUT, 1.0);
    let crowns: Vec<(f64, f64, f64)> = (0..domains)
        .map(|k| {
            let polar = dome_polar(domain_cap_radius_sq(k, count));
            let outward =
                libm::sin(polar) * dome + (NOMINAL_CROWN_REACH * CROWN_AXIS_OUT) / axis_length;
            let height = libm::cos(polar) * dome + NOMINAL_CROWN_REACH / axis_length;
            (f64::from(k), outward, height)
        })
        .collect();
    let (mut best, mut best_gap) = (0.0, f64::NEG_INFINITY);
    let mut seen: Vec<(f64, f64)> = Vec::with_capacity(crowns.len());
    for t in 0..FACING_TURNS {
        if stop.now() {
            return None;
        }
        let turn = (f64::from(t) * TAU) / f64::from(FACING_TURNS);
        seen.clear();
        seen.extend(crowns.iter().map(|&(k, outward, height)| {
            let azimuth = slot_azimuth(k, count, turn);
            let up = height * cos_pitch - libm::sin(azimuth) * outward * sin_pitch;
            (libm::cos(azimuth) * outward, up)
        }));
        seen.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        let least = least_gap(&seen, best_gap + 1e-9);
        if least > best_gap + 1e-9 {
            best_gap = least;
            best = turn;
        }
    }
    Some(best)
}

/// The least distance between two points in order of their first coordinate, or any distance at or
/// below `enough` once one is found.
fn least_gap(points: &[(f64, f64)], enough: f64) -> f64 {
    let mut least = f64::INFINITY;
    for (i, a) in points.iter().enumerate() {
        for b in &points[i + 1..] {
            if b.0 - a.0 >= least {
                break;
            }
            least = least.min(hypot(a.0 - b.0, a.1 - b.1));
        }
        if least <= enough {
            break;
        }
    }
    least
}

fn crown_half_angle(siblings: f64) -> f64 {
    CROWN_HALF_ANGLE_MAX.min(CROWN_HALF_ANGLE + siblings * CROWN_HALF_ANGLE_PER_CHILD)
}

fn branch_base_length(siblings: f64) -> f64 {
    BRANCH_LENGTH + BRANCH_LENGTH_PER_ROOT_SIBLING * libm::sqrt(siblings)
}

fn head_radius(leaves: f64) -> f64 {
    HEAD_SPACING * libm::sqrt(leaves)
}

/// Phase of ordinal k on a Fermat spiral: consecutive ordinals are neighbours, so a fork's run of
/// siblings stays together; small counts stretch to go round once.
fn spiral_phase(k: f64, siblings: f64) -> f64 {
    if siblings < 2.0 {
        return 0.0;
    }
    let span = libm::sqrt(4.0 * PI * (siblings - 0.5)) - libm::sqrt(2.0 * PI);
    let stretch = 1.0_f64.max((TAU * (siblings - 1.0)) / siblings / span);
    libm::sqrt(4.0 * PI * (k + 0.5)) * stretch
}

/// The shape of the preorder, read once before anything is placed.
struct Anchors {
    /// The nearest concept, stem or loose root above each node: what it stands from.
    of: Vec<usize>,
    /// How many branches and leaves stand from each anchor.
    branches: Vec<u32>,
    leaves: Vec<u32>,
    /// How many branches each grouping fork gathers.
    fork_span: Vec<u32>,
}

struct Shape<'m> {
    model: &'m TreeModel,
}

impl Shape<'_> {
    fn kind(&self, i: usize) -> NodeKind {
        self.model.kinds[i]
    }

    fn parent(&self, i: usize) -> usize {
        self.model.parent[i] as usize
    }

    fn end(&self, i: usize) -> usize {
        self.model.subtree_end[i] as usize
    }

    fn is_loose_root(&self, i: usize) -> bool {
        self.model.loose_root.is_some_and(|root| root as usize == i)
    }

    /// A fork holding a parent's own elements. A fork always has a child, the node after it.
    fn is_stem(&self, i: usize) -> bool {
        self.kind(i) == NodeKind::Fork
            && !self.is_loose_root(i)
            && self.model.kinds.get(i + 1) == Some(&NodeKind::Element)
    }

    fn is_grouping_fork(&self, i: usize) -> bool {
        self.kind(i) == NodeKind::Fork && !self.is_stem(i)
    }

    fn is_anchor(&self, i: usize) -> bool {
        self.kind(i) != NodeKind::Fork || self.is_loose_root(i) || self.is_stem(i)
    }

    /// The direct children, each the end of the one before. O(children).
    fn children(&self, i: usize) -> impl Iterator<Item = usize> + '_ {
        let end = self.end(i);
        let inside = move |child: usize| (child < end).then_some(child);
        std::iter::successors(inside(i + 1), move |&child| inside(self.end(child)))
    }

    fn anchors(&self) -> Anchors {
        let n = self.model.len();
        let mut anchors = Anchors {
            of: vec![0; n],
            branches: vec![0; n],
            leaves: vec![0; n],
            fork_span: vec![0; n],
        };
        for i in 1..n {
            let p = self.parent(i);
            let anchor = if self.is_anchor(p) { p } else { anchors.of[p] };
            anchors.of[i] = anchor;
            match self.kind(i) {
                NodeKind::Element => anchors.leaves[anchor] += 1,
                NodeKind::Fork => {}
                _ => anchors.branches[anchor] += 1,
            }
        }
        for i in (1..n).rev() {
            let p = self.parent(i);
            if !self.is_anchor(p) {
                anchors.fork_span[p] += if self.kind(i) == NodeKind::Fork {
                    anchors.fork_span[i]
                } else {
                    1
                };
            }
        }
        anchors
    }
}

/// One node while the tree is placed.
#[derive(Clone, Copy, Default)]
struct Placed {
    at: Vec3,
    control: [Vec3; 2],
    /// Where its curve arrives, which its children's curves leave along.
    heading: Vec3,
    dir: Vec3,
    /// The outward direction in the plane, as cosine and sine of its azimuth.
    out: (f64, f64),
    /// The axes its branches and its leaves open around.
    axis: Vec3,
    leaf_axis: Vec3,
}

/// Two vectors spanning the plane across `along` (unit); both turn with the azimuth `out`.
fn frame_across(along: Vec3, out: (f64, f64)) -> (Vec3, Vec3) {
    let Vec3(ax, ay, az) = along;
    let (sx, sz) = (-out.1, out.0);
    let b1 = Vec3(ay * sz, az * sx - ax * sz, -ay * sx).unit();
    let b2 = Vec3(
        ay * b1.2 - az * b1.1,
        az * b1.0 - ax * b1.2,
        ax * b1.1 - ay * b1.0,
    );
    (b1, b2)
}

fn along_and_across(axis: Vec3, u: f64, frame: (Vec3, Vec3), c: f64, s: f64) -> Vec3 {
    axis.times(u).plus(frame.0.times(c)).plus(frame.1.times(s))
}

/// Direction from an anchor of its ordinal `k` among `siblings` branches. Each azimuth reaches only
/// to the floor and spreads by area within that reach: one-to-one, so no two coincide.
fn crown_direction(anchor: &Placed, k: f64, siblings: f64) -> Vec3 {
    let frame = frame_across(anchor.axis, anchor.out);
    let r2 = if siblings == 1.0 {
        0.0
    } else {
        (k + 0.5) / siblings
    };
    let phi = spiral_phase(k, siblings);
    let (cos_phi, sin_phi) = (libm::cos(phi), libm::sin(phi));
    let rise = anchor.axis.1;
    let side_rise = frame.0 .1 * cos_phi + frame.1 .1 * sin_phi;
    let amplitude = hypot(rise, side_rise);
    let to_floor =
        libm::atan2(side_rise, rise) + libm::acos(1.0_f64.min(CROWN_FLOOR_Y / amplitude));
    let widest = crown_half_angle(siblings).min(to_floor);
    let theta = libm::acos(1.0 - r2 * (1.0 - libm::cos(widest)));
    let (c, s) = (libm::sin(theta) * cos_phi, libm::sin(theta) * sin_phi);
    along_and_across(anchor.axis, libm::cos(theta), frame, c, s)
}

/// Inner control points of the cubic from the parent: leave along the parent's heading, arrive
/// along the node's direction.
fn curve_from(parent: &Placed, node: &mut Placed) {
    let chord = node.at.minus(parent.at);
    let length = chord.length();
    if length == 0.0 {
        node.control = [parent.at; 2];
        node.heading = parent.heading;
        return;
    }
    let chord = chord.over(length);
    let leave = parent.heading.times(CURVE_LEAVE_HEADING).plus(chord);
    let leave = leave.over(leave.divisor() / (length * CURVE_HANDLE));
    let arrive = chord.plus(node.dir.times(CURVE_ARRIVE_DIRECTION)).unit();
    let handle = length * CURVE_HANDLE;
    node.control = [parent.at.plus(leave), node.at.minus(arrive.times(handle))];
    node.heading = arrive;
}

struct Dome {
    domains: u32,
    count: f64,
    radius: f64,
    trunk_height: f64,
    turn: f64,
}

impl Dome {
    /// Stands a node at `distance` from the trunk top along the dome direction (polar, azimuth).
    fn place(&self, polar: f64, azimuth: f64, distance: f64) -> Placed {
        let out = (libm::cos(azimuth), libm::sin(azimuth));
        let dir = Vec3(
            libm::sin(polar) * out.0,
            libm::cos(polar),
            libm::sin(polar) * out.1,
        )
        .unit();
        Placed {
            at: Vec3(
                dir.0 * distance,
                self.trunk_height + dir.1 * distance,
                dir.2 * distance,
            ),
            dir,
            out,
            ..Placed::default()
        }
    }
}

/// A domain-like anchor: crown axis tilted out, own leaves hanging out and down; a lone crown
/// points both up.
fn open_crown(node: &mut Placed, upright: bool) {
    let (ox, oz) = node.out;
    if upright {
        node.axis = Vec3::UP;
        node.leaf_axis = Vec3::UP;
        return;
    }
    node.axis = Vec3(ox * CROWN_AXIS_OUT, 1.0, oz * CROWN_AXIS_OUT).unit();
    node.leaf_axis = Vec3(ox, -DOMAIN_LEAF_DROP, oz).unit();
}

/// A leaf of an anchor with more than `TWIG_LIMIT`: one stem to a domed golden-angle disc.
fn head_leaf(anchor: &Placed, k: f64, leaves: f64) -> Placed {
    let axis = anchor.leaf_axis;
    let frame = frame_across(axis, anchor.out);
    let radius = head_radius(leaves);
    let stem = TWIG_LENGTH + radius * HEAD_STEM_PER_RADIUS;
    let r = HEAD_SPACING * libm::sqrt(k + 0.5);
    let phi = k * golden_angle();
    let (c, s) = (r * libm::cos(phi), r * libm::sin(phi));
    let share = r / radius;
    let lift = stem + radius * HEAD_DOME * (1.0 - share * share);
    let at = anchor
        .at
        .plus(axis.times(lift))
        .plus(frame.0.times(c))
        .plus(frame.1.times(s));
    let half = stem / 2.0;
    let control = [
        anchor.at.plus(axis.times(half)),
        anchor.at.plus(axis.times(stem)),
    ];
    let dir = at.minus(control[1]).unit();
    Placed {
        at,
        control,
        heading: dir.unit(),
        dir,
        out: anchor.out,
        ..Placed::default()
    }
}

/// Every node's place, parents first. `None` when stopped. O(V) beside the facing turn.
fn place_nodes(
    shape: &Shape<'_>,
    graph: &ConceptGraph<'_>,
    stop: &Stop<'_>,
) -> Option<Vec<Placed>> {
    let model = shape.model;
    let n = model.len();
    let anchors = shape.anchors();
    let id_of = |i: usize| {
        model.concepts[i]
            .and_then(|c| graph.concept(c))
            .map(|c| c.id)
    };
    let domains = anchors.branches[0];
    let count = f64::from(domains);
    let radius = dome_radius(count);
    let dome = Dome {
        domains,
        count,
        radius,
        trunk_height: (TRUNK_SHARE / (1.0 - TRUNK_SHARE)) * (radius + CROWN_TOP),
        turn: facing_turn(domains, stop)?,
    };
    let facing = DOMAIN_AZIMUTH_START + dome.turn;

    let mut nodes: Vec<Placed> = Vec::with_capacity(n);
    nodes.push(Placed {
        at: Vec3(0.0, dome.trunk_height, 0.0),
        control: TRUNK_CONTROLS.map(|c| c.times(dome.trunk_height)),
        heading: Vec3::UP,
        dir: Vec3::UP,
        out: (libm::cos(facing), libm::sin(facing)),
        ..Placed::default()
    });
    let mut fork_level = vec![0_u32; n];
    let mut branch_seen = vec![0_u32; n];
    let mut leaf_seen = vec![0_u32; n];
    for i in 1..n {
        if i % NODES_PER_STOP == 0 && stop.now() {
            return None;
        }
        let (p, a) = (shape.parent(i), anchors.of[i]);
        let anchor = nodes[a];
        let siblings = anchors.branches[a];
        let mut node = if shape.is_loose_root(i) {
            let mut root = if dome.domains == 0 {
                dome.place(0.0, facing, dome.radius)
            } else {
                dome.place(LOOSE_POLAR, facing, dome.radius * LOOSE_REACH_SHARE)
            };
            open_crown(&mut root, dome.domains == 0);
            root
        } else if shape.is_stem(i) {
            Placed {
                at: anchor.at.plus(anchor.leaf_axis.times(STEM_LENGTH)),
                dir: anchor.leaf_axis.unit(),
                leaf_axis: anchor.leaf_axis,
                out: anchor.out,
                ..Placed::default()
            }
        } else {
            match shape.kind(i) {
                NodeKind::Fork => {
                    let mid =
                        f64::from(branch_seen[a]) + (f64::from(anchors.fork_span[i]) - 1.0) / 2.0;
                    let level = if shape.is_anchor(p) {
                        1
                    } else {
                        fork_level[p] + 1
                    };
                    fork_level[i] = level;
                    let share = 1.0 - libm::pow(FORK_STEP, f64::from(level));
                    let siblings = f64::from(siblings);
                    if a == 0 {
                        let azimuth = slot_azimuth(mid, siblings, dome.turn);
                        dome.place(dome_polar(FORK_DOME_SPREAD), azimuth, dome.radius * share)
                    } else {
                        let toward = crown_direction(&anchor, round_half_up(mid), siblings);
                        let dir = toward.plus(anchor.axis.times(FORK_AXIS_PULL)).unit();
                        Placed {
                            at: anchor
                                .at
                                .plus(dir.times(branch_base_length(siblings) * share)),
                            dir,
                            out: anchor.out,
                            ..Placed::default()
                        }
                    }
                }
                NodeKind::Domain => {
                    let slot = branch_seen[0];
                    branch_seen[0] += 1;
                    let mut hub = dome.place(
                        dome_polar(domain_cap_radius_sq(slot, dome.count)),
                        slot_azimuth(f64::from(slot), dome.count, dome.turn),
                        dome.radius * (1.0 + hash_unit(id_of(i), 1) * DOME_RADIUS_JITTER),
                    );
                    open_crown(&mut hub, false);
                    hub
                }
                NodeKind::Capability | NodeKind::Project => {
                    let k = branch_seen[a];
                    branch_seen[a] += 1;
                    let siblings = f64::from(siblings);
                    let leaves = anchors.leaves[i];
                    let toward = crown_direction(&anchor, f64::from(k), siblings);
                    let dir = toward.unit();
                    let head = if leaves > TWIG_LIMIT {
                        head_radius(f64::from(leaves))
                    } else {
                        0.0
                    };
                    let length = branch_base_length(siblings)
                        + BRANCH_LENGTH_PER_TWIG * f64::from(leaves.min(TWIG_LIMIT))
                        + head
                        + hash_unit(id_of(i), 3) * BRANCH_LENGTH_JITTER;
                    Placed {
                        at: anchor.at.plus(dir.times(length)),
                        dir,
                        out: anchor.out,
                        leaf_axis: Vec3(toward.0, toward.1 + LEAF_AXIS_RISE, toward.2).unit(),
                        ..Placed::default()
                    }
                }
                NodeKind::Element => {
                    let k = f64::from(leaf_seen[a]);
                    leaf_seen[a] += 1;
                    let leaves = anchors.leaves[a];
                    if leaves > TWIG_LIMIT {
                        nodes.push(head_leaf(&anchor, k, f64::from(leaves)));
                        continue;
                    }
                    let t = if leaves == 1 {
                        0.0
                    } else {
                        (k + 0.5) / f64::from(leaves)
                    };
                    let theta = TWIG_HALF_ANGLE * libm::sqrt(t);
                    let phi = hash_unit(id_of(a), 4) * PI + k * golden_angle();
                    let (c, s) = (
                        libm::sin(theta) * libm::cos(phi),
                        libm::sin(theta) * libm::sin(phi),
                    );
                    let frame = frame_across(anchor.leaf_axis, anchor.out);
                    let dir =
                        along_and_across(anchor.leaf_axis, libm::cos(theta), frame, c, s).unit();
                    Placed {
                        at: anchor.at.plus(
                            dir.times(TWIG_LENGTH + hash_unit(id_of(i), 5) * TWIG_LENGTH_JITTER),
                        ),
                        dir,
                        out: anchor.out,
                        ..Placed::default()
                    }
                }
            }
        };
        curve_from(&nodes[p], &mut node);
        nodes.push(node);
    }
    Some(nodes)
}

/// Arc length of a node's cubic, estimated as the mean of its chord and its control polygon.
fn curve_length(from: Vec3, node: &Placed) -> f64 {
    let chord = node.at.minus(from).length();
    let polygon = node.control[0].minus(from).length()
        + node.control[1].minus(node.control[0]).length()
        + node.at.minus(node.control[1]).length();
    (chord + polygon) / 2.0
}

/// Each node's path length from the trunk base as a share of the longest.
fn reaches(shape: &Shape<'_>, nodes: &[Placed]) -> Vec<f32> {
    let mut arc: Vec<f64> = Vec::with_capacity(nodes.len());
    for (i, node) in nodes.iter().enumerate() {
        let (before, from) = if i == 0 {
            (0.0, Vec3::default())
        } else {
            let p = shape.parent(i);
            (arc[p], nodes[p].at)
        };
        arc.push(before + curve_length(from, node));
    }
    let farthest = arc.iter().copied().fold(0.0, f64::max);
    arc.into_iter()
        .map(|arc| {
            if farthest > 0.0 {
                (arc / farthest) as f32
            } else {
                0.0
            }
        })
        .collect()
}

/// The greatest height any node or control point stands at, never below the ground.
fn tree_height(nodes: &[Placed]) -> f64 {
    nodes
        .iter()
        .flat_map(|node| [node.at.1, node.control[0].1, node.control[1].1])
        .fold(0.0, f64::max)
}

/// Branch widths at both ends. A child reads its parent's end as the `f32` it is stored at.
fn widths(shape: &Shape<'_>, height: f64) -> (Vec<f32>, Vec<f32>) {
    let n = shape.model.len();
    let mut carried: Vec<f64> = (0..n)
        .map(|i| {
            if shape.kind(i) == NodeKind::Fork {
                0.0
            } else {
                1.0
            }
        })
        .collect();
    for i in (1..n).rev() {
        carried[shape.parent(i)] += carried[i];
    }
    let floor = WIDTH_FLOOR * height;
    let mut starts: Vec<f32> = Vec::with_capacity(n);
    let mut ends: Vec<f32> = Vec::with_capacity(n);
    starts.push((TRUNK_WIDTH[0] * height) as f32);
    ends.push((TRUNK_WIDTH[1] * height) as f32);
    for i in 1..n {
        let p = shape.parent(i);
        let passed_on = carried[p]
            - if shape.kind(p) == NodeKind::Fork {
                0.0
            } else {
                1.0
            };
        let from = f64::from(ends[p]);
        let start = from.min(floor.max(from * libm::sqrt(carried[i] / passed_on)));
        let taper = if shape.end(i) > i + 1 {
            BRANCH_TAPER
        } else {
            LEAF_TAPER
        };
        starts.push(start as f32);
        ends.push(start.min(floor.max(start * taper)) as f32);
    }
    (starts, ends)
}

/// Grows `sphere` to the least one holding it and the given one.
fn merge(sphere: &mut (Vec3, f64), at: Vec3, r: f64) {
    let (centre, radius) = *sphere;
    let toward = at.minus(centre);
    let d = toward.length();
    if d + r <= radius {
        return;
    }
    if d + radius <= r {
        *sphere = (at, r);
        return;
    }
    let grown = (d + radius + r) / 2.0;
    *sphere = (centre.plus(toward.times((grown - radius) / d)), grown);
}

/// A sphere round each node's whole subtree, its branch included.
fn bounds(shape: &Shape<'_>, nodes: &[Placed]) -> Vec<[f32; 4]> {
    let mut spheres: Vec<(Vec3, f64)> = nodes
        .iter()
        .map(|node| {
            let mut sphere = (node.at, 0.0);
            for control in node.control {
                merge(&mut sphere, control, 0.0);
            }
            sphere
        })
        .collect();
    merge(&mut spheres[0], Vec3::default(), 0.0);
    for i in (1..spheres.len()).rev() {
        let (centre, radius) = spheres[i];
        merge(&mut spheres[shape.parent(i)], centre, radius);
    }
    spheres
        .into_iter()
        .map(|(centre, radius)| {
            let [x, y, z] = centre.to_f32();
            [x, y, z, (radius + BOUND_EPSILON) as f32]
        })
        .collect()
}

/// The least distance between two of each node's children, a grouping fork standing for its own. A
/// parent of more than `TWIG_LIMIT` leaves is known from its disc. O(V), children being few.
fn child_pitches(shape: &Shape<'_>, nodes: &[Placed]) -> Vec<f32> {
    let n = nodes.len();
    let mut pitch = vec![0.0_f32; n];
    let mut direct: Vec<Vec3> = Vec::new();
    for i in (0..n).rev() {
        direct.clear();
        let mut least = f64::INFINITY;
        let mut leaves = 0_u32;
        for child in shape.children(i) {
            leaves += u32::from(shape.kind(child) == NodeKind::Element);
            if !shape.is_grouping_fork(child) {
                direct.push(nodes[child].at);
            } else if pitch[child] != 0.0 {
                least = least.min(f64::from(pitch[child]));
            }
        }
        if leaves > TWIG_LIMIT {
            least = LEAF_PITCH;
        } else {
            for (x, a) in direct.iter().enumerate() {
                for b in &direct[x + 1..] {
                    least = least.min(a.minus(*b).length());
                }
            }
        }
        pitch[i] = if least.is_finite() { least as f32 } else { 0.0 };
    }
    pitch
}

/// The least sphere centred on the trunk axis that holds every position, control point and the
/// trunk base. The farthest distance is convex in the centre's height, so a golden-section search
/// finds it. O(V) per step.
fn tree_sphere(nodes: &[Placed]) -> Sphere {
    let points: Vec<(f64, f64)> = nodes
        .iter()
        .flat_map(|node| [node.at, node.control[0], node.control[1]])
        .map(|p| (p.0 * p.0 + p.2 * p.2, p.1))
        .collect();
    let farthest_sq = |height: f64| {
        points
            .iter()
            .map(|&(across, y)| across + (y - height) * (y - height))
            .fold(height * height, f64::max)
    };
    let (mut low, mut high) = (0.0, tree_height(nodes));
    let mut left = high - (high - low) * GOLDEN_RATIO_INVERSE;
    let mut right = low + (high - low) * GOLDEN_RATIO_INVERSE;
    let (mut left_value, mut right_value) = (farthest_sq(left), farthest_sq(right));
    for _ in 0..TREE_SPHERE_SEARCH_STEPS {
        if left_value <= right_value {
            high = right;
            right = left;
            right_value = left_value;
            left = high - (high - low) * GOLDEN_RATIO_INVERSE;
            left_value = farthest_sq(left);
        } else {
            low = left;
            left = right;
            left_value = right_value;
            right = low + (high - low) * GOLDEN_RATIO_INVERSE;
            right_value = farthest_sq(right);
        }
    }
    let height = (low + high) / 2.0;
    Sphere {
        centre: [0.0, height, 0.0],
        radius: libm::sqrt(farthest_sq(height)) + BOUND_EPSILON,
    }
}

/// The tree's places, or `None` once `stopped` answers yes. O(V) time and space, no recursion,
/// beside the facing turn's search over the domains.
pub fn lay_out_tree(
    model: &TreeModel,
    graph: &ConceptGraph<'_>,
    stopped: Stopped<'_>,
) -> Option<TreeLayout> {
    if model.is_empty() {
        return Some(TreeLayout::default());
    }
    let stop = Stop::new(stopped);
    let shape = Shape { model };
    let nodes = place_nodes(&shape, graph, &stop)?;
    let (width_start, width_end) = widths(&shape, tree_height(&nodes));
    Some(TreeLayout {
        position: nodes.iter().map(|node| node.at.to_f32()).collect(),
        control: nodes
            .iter()
            .map(|node| {
                let ([a, b, c], [d, e, f]) = (node.control[0].to_f32(), node.control[1].to_f32());
                [a, b, c, d, e, f]
            })
            .collect(),
        width_start,
        width_end,
        bound: bounds(&shape, &nodes),
        child_pitch: child_pitches(&shape, &nodes),
        reach: reaches(&shape, &nodes),
        sphere: tree_sphere(&nodes),
    })
}
