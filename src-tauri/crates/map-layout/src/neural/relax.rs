//! The relaxation that pulls the cloud into shape: every two concepts repel, each relation is a
//! spring, a domain draws its members, and no concept leaves its cluster's reach.
#![expect(
    clippy::indexing_slicing,
    reason = "every place comes from the list of concepts these lists are as long as"
)]

use std::ops::Range;
use std::sync::Mutex;

use super::grid::{CollisionGrid, Held};
use super::groups::coupling_groups;
use super::octree::{COINCIDENT_SQUARED, Octree, add, minus, squared};
use super::volume::{cluster_anchors, cluster_radius};
use super::{At, FIT_RADIUS, Link, Point3, length};
use crate::concept_graph::ConceptKind;
use crate::seed::{hypot, round_half_up, whole_count};
use crate::stop::Stop;

/// A ceiling: relaxation ends earlier once nothing moves further than [`SETTLE_EPSILON`].
const ITERATIONS: usize = 260;
/// Above [`EXACT_MAX`] concepts iterations fall with their number, to this many at least.
const ITERATIONS_MIN: usize = 60;
const SETTLE_EPSILON: f64 = 0.05;
/// Up to this many concepts every pair is measured; above, far ones are measured as a group.
const EXACT_MAX: usize = 400;
/// Over the squared distance.
const REPULSION: f64 = 16_000.0;
/// Concepts of one coupling group repel by this share of it.
const LOCAL_REPULSION: f64 = 0.25;
const SPRING: f64 = 0.02;
/// A relation between two clusters pulls by this share, so clusters keep apart.
const CROSS_DOMAIN_SPRING_SHARE: f64 = 0.15;
const REST_LENGTH: f64 = 92.0;
/// How strongly a coupling group draws its members together.
const COHESION: f64 = 0.02;
/// Weak, so members spread to fill their cluster's reach rather than crowd its heart.
const DOMAIN_PULL: f64 = 0.04;
/// Keeps the cloud from inflating without bound.
const CENTERING: f64 = 0.0016;
/// The furthest one iteration moves a concept.
const MAX_STEP: f64 = 9.0;
/// A cluster's warm start opens to this share of its reach, leaving springs room to settle it.
const SEED_SHARE_OF_REACH: f64 = 0.9;
/// The most one axis of a drawn cluster is stretched, so two members on a line do not fly apart.
const ROUND_MAX_STRETCH: f64 = 4.0;
/// Half at a time, as resolving a whole overlap oscillates.
const COLLIDE_RELAX: f64 = 0.5;
/// An element's collision disc, which sizes the grid's cells.
const ELEMENT_DISC: f64 = 2.05 * COLLIDE_SCALE;
/// Room for another disc between two, over the discs' first drawn size.
const COLLIDE_SCALE: f64 = 2.1 * 2.4;
/// Rows a thread takes at a time: enough to outweigh taking them.
const ROWS_AT_ONCE: usize = 256;

fn collision_radius(kind: ConceptKind) -> f64 {
    match kind {
        ConceptKind::Project => 10.5 * COLLIDE_SCALE,
        ConceptKind::Domain => 4.6 * COLLIDE_SCALE,
        ConceptKind::Capability => 3.1 * COLLIDE_SCALE,
        ConceptKind::Element => ELEMENT_DISC,
    }
}

pub(super) struct Given<'g> {
    pub concepts: &'g [(&'g str, ConceptKind)],
    pub links: &'g [Link],
    pub clusters: &'g [Option<At>],
    /// In id order.
    pub domains: &'g [At],
}

/// One cluster: its domain, or no domain for the concepts outside every one.
struct Cluster {
    domain: Option<At>,
    anchor: Point3,
    /// No member stands further from the anchor; `None` holds nobody.
    reach: Option<f64>,
}

/// `places` relaxed until they settle and brought to [`FIT_RADIUS`]; `None` when stopped. The
/// answer does not depend on `threads`. `places` hold at least two.
pub(super) fn relax(
    given: &Given<'_>,
    mut places: Vec<Point3>,
    threads: usize,
    stop: &Stop<'_>,
) -> Option<Vec<Point3>> {
    let count = places.len();
    let (clusters, cluster_of) = clusters(given);
    start_at_anchors(&clusters, &cluster_of, &mut places);
    if stop.now() {
        return None;
    }
    let groups = Groups::of(coupling_groups(given.concepts, given.links));
    let radius: Vec<f64> = given
        .concepts
        .iter()
        .map(|(_, kind)| collision_radius(*kind))
        .collect();
    let springs = springs(given.links, &clusters, &cluster_of);
    let iterations = if count <= EXACT_MAX {
        ITERATIONS
    } else {
        let share = (ITERATIONS * EXACT_MAX) as f64 / count as f64;
        ITERATIONS_MIN.max(whole_count(round_half_up(share)) as usize)
    };
    let mut crowd = (count > EXACT_MAX).then(|| Crowd::over(&groups, &radius, threads));
    let mut force = vec![[0.0; 3]; count];
    for iteration in 0..iterations {
        if stop.now() {
            return None;
        }
        force.fill([0.0; 3]);
        match &mut crowd {
            None => repel_every_pair(&mut places, &groups, &radius, &mut force),
            Some(crowd) => crowd.part(&mut places, &mut force, stop)?,
        }
        pull_along_links(&springs, &places, &mut force);
        groups.draw_together(&places, &mut force);
        for i in 0..count {
            let Some(domain) = clusters[cluster_of[i]].domain.filter(|&d| d != i) else {
                continue;
            };
            add(&mut force[i], minus(places[domain], places[i]), DOMAIN_PULL);
        }
        let cool = 1.0 - iteration as f64 / iterations as f64;
        let furthest = step(&mut places, &mut force, cool);
        hold_in_clusters(&clusters, &cluster_of, &mut places);
        if furthest < SETTLE_EPSILON {
            break;
        }
    }
    Some(drawn(&clusters, &cluster_of, &places))
}

/// The clusters, the concepts outside every domain last, and each concept's. With fewer than two
/// domains nothing separates those concepts from the rest, so nothing holds them.
fn clusters(given: &Given<'_>) -> (Vec<Cluster>, Vec<usize>) {
    let outside = given.domains.len();
    let mut slot = vec![outside; given.clusters.len()];
    for (k, &domain) in given.domains.iter().enumerate() {
        slot[domain] = k;
    }
    let of = |domain: &Option<At>| domain.map_or(outside, |domain| slot[domain]);
    let cluster_of: Vec<usize> = given.clusters.iter().map(of).collect();
    let mut members = vec![0_usize; outside + 1];
    for &cluster in &cluster_of {
        members[cluster] += 1;
    }
    let reach: Vec<f64> = members.iter().map(|&count| cluster_radius(count)).collect();
    let (reach, outer) = reach.split_at(outside);
    let outer = outer.first().copied().filter(|_| outside >= 2);
    let (anchors, centre) = cluster_anchors(reach, outer);
    let mut clusters: Vec<Cluster> = given
        .domains
        .iter()
        .zip(anchors.into_iter().zip(reach))
        .map(|(&domain, (anchor, &reach))| Cluster {
            domain: Some(domain),
            anchor,
            reach: Some(reach),
        })
        .collect();
    clusters.push(Cluster {
        domain: None,
        anchor: centre,
        reach: outer,
    });
    (clusters, cluster_of)
}

/// Moves each cluster's warm start onto its anchor, its spread scaled to fit its reach. O(V).
fn start_at_anchors(clusters: &[Cluster], cluster_of: &[usize], places: &mut [Point3]) {
    let hearts: Vec<Option<Point3>> = clusters
        .iter()
        .map(|cluster| cluster.domain.map(|domain| places[domain]))
        .collect();
    let mut spread = vec![0.0_f64; clusters.len()];
    for (place, &k) in places.iter().zip(cluster_of) {
        if let Some(heart) = hearts[k] {
            spread[k] = spread[k].max(length(minus(*place, heart)));
        }
    }
    for (place, &k) in places.iter_mut().zip(cluster_of) {
        let Cluster { anchor, reach, .. } = clusters[k];
        let Some(reach) = reach.map(|reach| reach * SEED_SHARE_OF_REACH) else {
            continue;
        };
        let (from, share) = match hearts[k] {
            Some(heart) if spread[k] > 1e-6 => (minus(*place, heart), reach / spread[k]),
            Some(heart) => (minus(*place, heart), 0.0),
            None => {
                let flat = [place[0], 0.0, place[2]];
                let off = hypot(place[0], place[2]);
                (flat, (reach / if off == 0.0 { 1.0 } else { off }).min(1.0))
            }
        };
        *place = anchor;
        add(place, from, share);
    }
}

/// Each domain stands on its anchor and no member leaves its cluster's reach, so clusters never
/// meet. O(V).
fn hold_in_clusters(clusters: &[Cluster], cluster_of: &[usize], places: &mut [Point3]) {
    for cluster in clusters {
        if let Some(domain) = cluster.domain {
            places[domain] = cluster.anchor;
        }
    }
    for (place, &k) in places.iter_mut().zip(cluster_of) {
        let Cluster { anchor, reach, .. } = clusters[k];
        let from = minus(*place, anchor);
        let off = length(from);
        if let Some(reach) = reach.filter(|&reach| off > reach) {
            *place = anchor;
            add(place, from, reach / off);
        }
    }
}

struct Spring {
    a: At,
    b: At,
    strength: f64,
}

fn springs(links: &[Link], clusters: &[Cluster], cluster_of: &[usize]) -> Vec<Spring> {
    let domain = |at: At| clusters[cluster_of[at]].domain;
    let strength = |link: &Link| match (domain(link.from), domain(link.to)) {
        (Some(a), Some(b)) if a != b => SPRING * CROSS_DOMAIN_SPRING_SHARE,
        _ => SPRING,
    };
    links
        .iter()
        .map(|link| Spring {
            a: link.from,
            b: link.to,
            strength: strength(link),
        })
        .collect()
}

fn pull_along_links(springs: &[Spring], places: &[Point3], force: &mut [Point3]) {
    for spring in springs {
        let along = minus(places[spring.b], places[spring.a]);
        let off = length(along);
        let d = if off == 0.0 { 1e-6 } else { off };
        let pull = (d - REST_LENGTH) * spring.strength;
        let toward = along.map(|v| (v / d) * pull);
        add(&mut force[spring.a], toward, 1.0);
        add(&mut force[spring.b], toward, -1.0);
    }
}

/// Moves every concept along its force and returns the furthest move.
fn step(places: &mut [Point3], force: &mut [Point3], cool: f64) -> f64 {
    let mut furthest = 0.0_f64;
    for (place, force) in places.iter_mut().zip(force) {
        add(force, *place, -CENTERING);
        let wanted = length(*force);
        let capped = if wanted > MAX_STEP {
            MAX_STEP / wanted
        } else {
            1.0
        };
        let scale = capped * cool;
        let moved = force.map(|f| f * scale);
        add(place, moved, 1.0);
        furthest = furthest.max(length(moved));
    }
    furthest
}

/// The vector from `b` to `a` and its squared length; two in one place part by their order.
fn between(places: &[Point3], a: At, b: At) -> (Point3, f64) {
    let away = minus(places[a], places[b]);
    let d2 = squared(away);
    if d2 >= COINCIDENT_SQUARED {
        return (away, d2);
    }
    let apart = (a as f64 - b as f64) * 1e-3;
    let away = [apart, 1e-3, -apart];
    (away, squared(away))
}

/// Repulsion and collision in one pass over every pair: a pair that overlaps is parted at once, and
/// the pairs after it see where it went. O(V²).
fn repel_every_pair(places: &mut [Point3], groups: &Groups, radius: &[f64], force: &mut [Point3]) {
    for i in 0..places.len() {
        for j in i + 1..places.len() {
            let (away, d2) = between(places, i, j);
            let d = d2.sqrt();
            let affinity = if groups.of[i] == groups.of[j] {
                LOCAL_REPULSION
            } else {
                1.0
            };
            let push = REPULSION * affinity / d2 / d;
            add(&mut force[i], away, push);
            add(&mut force[j], away, -push);
            let want = radius[i] + radius[j];
            if d < want {
                let part = ((want - d) / d) * COLLIDE_RELAX * 0.5;
                add(&mut places[i], away, part);
                add(&mut places[j], away, -part);
            }
        }
    }
}

/// The coupling groups, each a run of `members`.
struct Groups {
    of: Vec<usize>,
    members: Vec<u32>,
    /// Where each group's run begins, and the end of the last.
    starts: Vec<usize>,
}

impl Groups {
    fn of(of: Vec<usize>) -> Self {
        let count = of.iter().max().map_or(0, |last| last + 1);
        let mut members: Vec<u32> = (0_u32..).take(of.len()).collect();
        members.sort_by_key(|&m| of[m as usize]);
        let mut starts = vec![0_usize; count + 1];
        for &group in &of {
            starts[group + 1] += 1;
        }
        for k in 0..count {
            starts[k + 1] += starts[k];
        }
        Self {
            of,
            members,
            starts,
        }
    }

    fn count(&self) -> usize {
        self.starts.len() - 1
    }

    fn run(&self, group: usize) -> Range<usize> {
        self.starts[group]..self.starts[group + 1]
    }

    /// Draws each concept toward the mean place of its group.
    fn draw_together(&self, places: &[Point3], force: &mut [Point3]) {
        let mut sums = vec![[0.0; 3]; self.count()];
        for (place, &group) in places.iter().zip(&self.of) {
            add(&mut sums[group], *place, 1.0);
        }
        for ((place, force), &group) in places.iter().zip(force).zip(&self.of) {
            let size = self.run(group).len() as f64;
            let mean = sums[group].map(|sum| sum / size);
            add(force, minus(mean, *place), COHESION);
        }
    }
}

/// Members one thread repels: whole groups, or a part of one that has a tree of its own.
struct Rows {
    run: Range<usize>,
    own_tree: Option<usize>,
}

/// What one thread takes at a time, with where its answer goes.
enum Work<'w> {
    Repel(&'w Rows, &'w mut [Point3]),
    /// Finds which pairs of these concepts may overlap.
    Pair(Range<u32>, &'w mut Held),
}

/// Repulsion and collision for more concepts than every pair can be measured of. Repulsion goes
/// through trees: one of everyone, then each large coupling group's own to give back the share its
/// members do not repel. All of it reads places nobody moves meanwhile, and a small group's pairs
/// stay on one thread in one order, so the sums are the same on any number of threads. Only then
/// are overlapping pairs parted, one after another.
struct Crowd<'g> {
    groups: &'g Groups,
    radius: &'g [f64],
    threads: usize,
    everyone: Octree,
    all: Vec<u32>,
    /// The trees of the groups larger than [`EXACT_MAX`], with the group each is of.
    large: Vec<(usize, Octree)>,
    rows: Vec<Rows>,
    /// Forces in the order of [`Groups::members`].
    pushed: Vec<Point3>,
    grid: CollisionGrid,
    /// The pairs of each [`ROWS_AT_ONCE`] concepts.
    pairs: Vec<Held>,
}

impl<'g> Crowd<'g> {
    fn over(groups: &'g Groups, radius: &'g [f64], threads: usize) -> Self {
        let count = radius.len();
        let mut large = Vec::new();
        let mut rows: Vec<Rows> = Vec::new();
        let small = |run| Rows {
            run,
            own_tree: None,
        };
        // Where the small groups no thread has been given yet begin.
        let mut waiting = 0;
        for group in 0..groups.count() {
            let run = groups.run(group);
            if run.len() > EXACT_MAX {
                rows.push(small(waiting..run.start));
                rows.extend(run.clone().step_by(ROWS_AT_ONCE).map(|start| Rows {
                    run: start..run.end.min(start + ROWS_AT_ONCE),
                    own_tree: Some(large.len()),
                }));
                large.push((group, Octree::default()));
                waiting = run.end;
            } else if run.end - waiting >= ROWS_AT_ONCE {
                rows.push(small(waiting..run.end));
                waiting = run.end;
            }
        }
        rows.push(small(waiting..count));
        Crowd {
            groups,
            radius,
            threads,
            everyone: Octree::default(),
            all: (0_u32..).take(count).collect(),
            large,
            rows,
            pushed: vec![[0.0; 3]; count],
            grid: CollisionGrid::default(),
            pairs: (0..count.div_ceil(ROWS_AT_ONCE))
                .map(|_| Held::default())
                .collect(),
        }
    }

    /// Adds every push to `force`, then parts the discs that overlap. O(V log V), the most of it
    /// over every thread. `None` when stopped, which is asked during an iteration too: a folder that
    /// starts crowded has most of its pairs in the first few.
    fn part(&mut self, places: &mut [Point3], force: &mut [Point3], stop: &Stop<'_>) -> Option<()> {
        self.everyone.build(places, &self.all);
        for (group, tree) in &mut self.large {
            tree.build(places, &self.groups.members[self.groups.run(*group)]);
        }
        self.grid.build(places, 2.0 * ELEMENT_DISC);
        self.pushed.fill([0.0; 3]);

        let mut pushed = std::mem::take(&mut self.pushed);
        let mut pairs = std::mem::take(&mut self.pairs);
        let mut work = Vec::with_capacity(self.rows.len() + pairs.len());
        let mut left = pushed.as_mut_slice();
        for rows in &self.rows {
            let (own, rest) = left.split_at_mut(rows.run.len());
            work.push(Work::Repel(rows, own));
            left = rest;
        }
        let ends = (0_u32..places.len() as u32).step_by(ROWS_AT_ONCE);
        for (start, found) in ends.zip(&mut pairs) {
            let end = (places.len() as u32).min(start + ROWS_AT_ONCE as u32);
            work.push(Work::Pair(start..end, found));
        }
        self.share_out(work, places, stop);
        if stop.seen() {
            return None;
        }

        for (push, &m) in pushed.iter().zip(&self.groups.members) {
            add(&mut force[m as usize], *push, 1.0);
        }
        for found in &mut pairs {
            found.separate(&self.grid, places, self.radius, COLLIDE_RELAX, stop)?;
        }
        self.pushed = pushed;
        self.pairs = pairs;
        Some(())
    }

    /// Every thread takes work until none is left or the layout is stopped. Only the caller's own
    /// asks whether it is, so an answer of yes is asked for once.
    fn share_out(&self, work: Vec<Work<'_>>, places: &[Point3], stop: &Stop<'_>) {
        let threads = self.threads.min(work.len()).max(1);
        let work = Mutex::new(work);
        let take = |stopped: &dyn Fn() -> bool| {
            while !stopped() {
                let next = work.lock().map_or(None, |mut work| work.pop());
                match next {
                    Some(Work::Repel(rows, pushed)) => self.repel(rows, places, pushed),
                    Some(Work::Pair(concepts, found)) => {
                        found.list(&self.grid, concepts, self.radius);
                    }
                    None => return,
                }
            }
        };
        std::thread::scope(|scope| {
            for _ in 1..threads {
                scope.spawn(|| take(&|| stop.seen()));
            }
            take(&|| stop.now());
        });
    }

    fn repel(&self, rows: &Rows, places: &[Point3], pushed: &mut [Point3]) {
        let given_back = REPULSION * (1.0 - LOCAL_REPULSION);
        let members = &self.groups.members[rows.run.clone()];
        let group = |m: u32| self.groups.of[m as usize];
        for (k, &m) in members.iter().enumerate() {
            let i = m as usize;
            let push = self.everyone.push_on(places, i, REPULSION);
            add(&mut pushed[k], push, 1.0);
            if let Some(own) = rows.own_tree {
                let push = self.large[own].1.push_on(places, i, given_back);
                add(&mut pushed[k], push, -1.0);
                continue;
            }
            let after = members.iter().enumerate().skip(k + 1);
            for (l, &other) in after.take_while(|&(_, &other)| group(other) == group(m)) {
                let (away, d2) = between(places, i, other as usize);
                let back = given_back / (d2 * d2.sqrt());
                add(&mut pushed[k], away, -back);
                add(&mut pushed[l], away, back);
            }
        }
    }
}

/// The places the page draws: each cluster rounded, the cloud centred on the spin axis and brought
/// to [`FIT_RADIUS`].
fn drawn(clusters: &[Cluster], cluster_of: &[usize], places: &[Point3]) -> Vec<Point3> {
    let mut drawn = rounded(clusters, cluster_of, places);
    let mut centre = [0.0; 3];
    // Two or more clusters are packed round the axis already.
    let packed = clusters.iter().filter(|c| c.domain.is_some()).count() >= 2;
    if !packed {
        let count = drawn.len() as f64;
        for place in &drawn {
            add(&mut centre, *place, 1.0);
        }
        centre = centre.map(|sum| sum / count);
    }
    let furthest = drawn
        .iter()
        .map(|place| length(minus(*place, centre)))
        .fold(0.0, f64::max);
    let scale = if furthest > 1e-6 {
        FIT_RADIUS / furthest
    } else {
        1.0
    };
    for place in &mut drawn {
        *place = minus(*place, centre).map(|v| v * scale);
    }
    drawn
}

/// Members pressed against their cluster's reach form a slab thin along one axis, so the cluster
/// reads narrow. This copy stretches each cluster's thinner axes (radial, tangential, height) until
/// their spread matches its widest, inside its reach. O(V).
fn rounded(clusters: &[Cluster], cluster_of: &[usize], places: &[Point3]) -> Vec<Point3> {
    // The way out from the spin axis through each anchor.
    let out: Vec<[f64; 2]> = clusters
        .iter()
        .map(|Cluster { anchor, .. }| {
            let off = hypot(anchor[0], anchor[2]);
            if off > 1e-6 {
                [anchor[0] / off, anchor[2] / off]
            } else {
                [1.0, 0.0]
            }
        })
        .collect();
    let along = |k: usize, place: Point3| {
        let [dx, dy, dz] = minus(place, clusters[k].anchor);
        let [ux, uz] = out[k];
        [dx * ux + dz * uz, -dx * uz + dz * ux, dy]
    };
    let mut spread = vec![[0.0_f64; 3]; clusters.len()];
    for (place, &k) in places.iter().zip(cluster_of) {
        for (sum, v) in spread[k].iter_mut().zip(along(k, *place)) {
            *sum += v * v;
        }
    }
    let stretch: Vec<Point3> = spread
        .iter()
        .map(|spread| {
            let widest = spread.iter().copied().fold(0.0, f64::max);
            spread.map(|own| {
                if own > 1e-9 {
                    libm::sqrt(widest / own).min(ROUND_MAX_STRETCH)
                } else {
                    1.0
                }
            })
        })
        .collect();
    let round = |(place, &k): (&Point3, &usize)| {
        let cluster = &clusters[k];
        let (Some(_), Some(reach)) = (cluster.domain, cluster.reach) else {
            return *place;
        };
        let own = along(k, *place);
        let mut wide: Point3 = std::array::from_fn(|axis| own[axis] * stretch[k][axis]);
        let off = length(wide);
        if off > reach {
            wide = wide.map(|v| v * (reach / off));
        }
        let [ux, uz] = out[k];
        [
            cluster.anchor[0] + wide[0] * ux - wide[1] * uz,
            cluster.anchor[1] + wide[2],
            cluster.anchor[2] + wide[0] * uz + wide[1] * ux,
        ]
    };
    places.iter().zip(cluster_of).map(round).collect()
}

#[cfg(test)]
mod tests {
    use super::super::grid::separate;
    use super::*;

    /// Concepts that all start in one place, the worst a folder can do: each is paired with every other.
    const COUNT: usize = 3_000;

    fn parted(threads: usize) -> (Vec<Point3>, usize) {
        let groups = Groups::of((0..COUNT).collect());
        let radius = vec![ELEMENT_DISC; COUNT];
        let mut crowd = Crowd::over(&groups, &radius, threads);
        let (mut places, mut force) = (vec![[1.0; 3]; COUNT], vec![[0.0; 3]; COUNT]);
        crowd.part(&mut places, &mut force, &Stop::never()).unwrap();
        (places, crowd.pairs.iter().map(Held::bytes).sum())
    }

    #[test]
    fn concepts_in_one_place_are_parted_as_one_list_of_every_pair_would_part_them() {
        let (places, held) = parted(3);
        // One list of every pair would take 36 MB.
        assert!(held < 8_000_000, "the lists took {held} bytes");
        let mut grid = CollisionGrid::default();
        let mut expected = vec![[1.0; 3]; COUNT];
        grid.build(&expected, 2.0 * ELEMENT_DISC);
        let radius = vec![ELEMENT_DISC; COUNT];
        let mut every = Vec::new();
        (0_u32..)
            .take(COUNT)
            .for_each(|i| grid.pairs_of(i, &radius, &mut every));
        assert_eq!(every.len(), COUNT * (COUNT - 1) / 2);
        separate(&every, &mut expected, &radius, COLLIDE_RELAX);
        assert_eq!(places, expected);
        assert_eq!(parted(1).0, places, "on one thread");
    }

    #[test]
    fn a_stop_is_seen_between_two_lists_of_one_iteration() {
        let groups = Groups::of((0..COUNT).collect());
        let radius = vec![ELEMENT_DISC; COUNT];
        let mut crowd = Crowd::over(&groups, &radius, 1);
        let work = crowd.rows.len() + crowd.pairs.len();
        let asked = std::sync::atomic::AtomicUsize::new(0);
        // Once for each share of the work and once when none is left, then within the first run.
        let stopped = || asked.fetch_add(1, std::sync::atomic::Ordering::Relaxed) > work;
        let (mut places, mut force) = (vec![[1.0; 3]; COUNT], vec![[0.0; 3]; COUNT]);
        assert_eq!(
            crowd.part(&mut places, &mut force, &Stop::new(&stopped)),
            None
        );
        assert_ne!(places, vec![[1.0; 3]; COUNT], "the first list was parted");
    }
}
