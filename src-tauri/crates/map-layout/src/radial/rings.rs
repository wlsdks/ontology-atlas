//! Concepts on rings round one that stands at the origin: the domains on the first ring, each
//! concept's children fanned outward of it, and what nothing holds on a spiral beyond them. A
//! radius is the same on both axes.
#![expect(
    clippy::indexing_slicing,
    reason = "every place and child index is below the concept count this module was handed; the caller runs a layout inside catch_unwind"
)]

use std::f64::consts::{PI, TAU};

use libm::{cos, sin, sqrt};

use super::expand::{crowd, ExpandStructure};
use super::number;
use super::unpile::{unpile, Disc, GAP, ROUNDS};
use crate::seed::{by_id, golden_angle};
use crate::separate::{separate_unless_stopped, Body};
use crate::stop::{Stop, Stopped};
use crate::Point;

/// What a concept is on the rings. In a map it is the concept's kind; in a branch its depth.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tier {
    Project,
    Domain,
    Capability,
    Element,
}

impl Tier {
    /// Deeper than an element's depth shares its ring: a fan forms round each parent, so a deep
    /// branch still stands apart.
    fn at_depth(depth: u32) -> Self {
        match depth {
            0 => Tier::Project,
            1 => Tier::Domain,
            2 => Tier::Capability,
            _ => Tier::Element,
        }
    }

    /// Of a crowd's children, a higher one stands nearer its middle.
    fn interest(self) -> u8 {
        match self {
            Tier::Domain => 3,
            Tier::Capability => 2,
            Tier::Project | Tier::Element => 1,
        }
    }
}

/// How far each ring stands from what it surrounds.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rings {
    pub domain: f64,
    pub capability: f64,
    pub element: f64,
}

/// How large each tier is drawn.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Radii {
    pub project: f64,
    pub domain: f64,
    pub capability: f64,
    pub element: f64,
}

impl Radii {
    fn of(&self, tier: Tier) -> f64 {
        match tier {
            Tier::Project => self.project,
            Tier::Domain => self.domain,
            Tier::Capability => self.capability,
            Tier::Element => self.element,
        }
    }

    fn largest(&self) -> f64 {
        let Radii {
            project,
            domain,
            capability,
            element,
        } = *self;
        project.max(domain).max(capability).max(element)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RingSettings {
    pub rings: Rings,
    pub radii: Radii,
    /// The most children a fan holds; a parent of more sets them out as `structure` says. The map
    /// folds the same parents behind a chip.
    pub fan_most: usize,
    pub structure: ExpandStructure,
}

/// One concept of a map laid out on rings, in the folder's order.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RingConcept<'a> {
    pub id: &'a str,
    pub tier: Tier,
    /// The place in the list of the concept it is drawn under.
    pub parent: Option<usize>,
    /// Behind a chip until its parent is opened.
    pub folded: bool,
}

/// One concept of an open branch, the branch's own first.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BranchConcept<'a> {
    pub id: &'a str,
    pub parent: Option<usize>,
    /// Steps of containment below the branch's own.
    pub depth: u32,
}

/// A place and the direction its children face.
#[derive(Clone, Copy, Debug)]
pub(super) struct Placed {
    pub x: f64,
    pub y: f64,
    pub angle: f64,
}

impl Placed {
    /// The place `r` away in the direction `angle`, its children facing on the same way.
    pub fn toward(self, angle: f64, r: f64) -> Self {
        Placed {
            x: self.x + cos(angle) * r,
            y: self.y + sin(angle) * r,
            angle,
        }
    }
}

const ORIGIN: Placed = Placed {
    x: 0.0,
    y: 0.0,
    angle: 0.0,
};

/// A fan of more than this many grows its radius with its count, so a full one starts spread. A
/// smaller one keeps the ring itself.
const FAN_AT_REST: f64 = 4.0;
/// How wide a fan opens, in radians: from `least`, `each` more a child, up to `most`, which keeps
/// a wide fan off itself.
struct Spread {
    least: f64,
    each: f64,
    most: f64,
}
const CAPABILITY_SPREAD: Spread = Spread {
    least: 0.32,
    each: 0.22,
    most: 1.5,
};
const ELEMENT_SPREAD: Spread = Spread {
    least: 0.26,
    each: 0.26,
    most: 1.6,
};

struct Seeding<'s> {
    tiers: &'s [Tier],
    ids: &'s [&'s str],
    children: Vec<Vec<usize>>,
    settings: &'s RingSettings,
    placed: Vec<Option<Placed>>,
}

impl Seeding<'_> {
    /// Sets `children` round `parent`, each on the ring `ring_of` gives it. O(k log k) for k of them.
    fn place_children(
        &mut self,
        parent: Placed,
        mut children: Vec<usize>,
        spread: &Spread,
        crowd_ring: f64,
        ring_of: impl Fn(Tier) -> f64,
    ) {
        let count = children.len();
        if count > self.settings.fan_most {
            children.sort_by(|&a, &b| {
                (self.tiers[b].interest().cmp(&self.tiers[a].interest()))
                    .then_with(|| self.children[b].len().cmp(&self.children[a].len()))
                    .then_with(|| by_id(self.ids[a], self.ids[b]))
            });
            let places = crowd(self.settings.structure, parent, count, crowd_ring);
            for (child, at) in children.into_iter().zip(places) {
                self.placed[child] = Some(at);
            }
            return;
        }
        let grown = (number(count) / FAN_AT_REST).max(1.0);
        let spread = (spread.least + number(count) * spread.each).min(spread.most);
        for (i, child) in children.into_iter().enumerate() {
            let t = if count == 1 {
                0.0
            } else {
                number(i) / number(count - 1) - 0.5
            };
            let at = parent.toward(
                parent.angle + t * spread,
                ring_of(self.tiers[child]) * grown,
            );
            self.placed[child] = Some(at);
        }
    }

    fn children_of(&self, parent: usize, tier: Tier) -> impl Iterator<Item = usize> + '_ {
        let of = self.children[parent].iter().copied();
        of.filter(move |&child| self.tiers[child] == tier)
    }

    fn of_tier(&self, tier: Tier) -> Vec<usize> {
        let all = 0..self.tiers.len();
        all.filter(|&at| self.tiers[at] == tier).collect()
    }

    /// The domains on their ring, what each holds beyond it, and what each capability holds. An
    /// element a domain holds itself joins its capabilities' fan.
    fn place_spine(&mut self) {
        let Rings {
            domain,
            capability,
            element,
        } = self.settings.rings;
        let domains = self.of_tier(Tier::Domain);
        for (i, &at) in domains.iter().enumerate() {
            let angle = (number(i) / number(domains.len())) * TAU - PI / 2.0;
            self.placed[at] = Some(ORIGIN.toward(angle, domain));
        }
        for &at in &domains {
            let Some(parent) = self.placed[at] else {
                continue;
            };
            let mut held: Vec<usize> = self.children_of(at, Tier::Capability).collect();
            held.extend(self.children_of(at, Tier::Element));
            self.place_children(parent, held, &CAPABILITY_SPREAD, capability, |tier| {
                if tier == Tier::Capability {
                    capability
                } else {
                    element
                }
            });
        }
        for at in self.of_tier(Tier::Capability) {
            let Some(parent) = self.placed[at] else {
                continue;
            };
            let held = self.children_of(at, Tier::Element).collect();
            self.place_children(parent, held, &ELEMENT_SPREAD, element, |_| element);
        }
    }

    /// Every other concept a placed one holds, fanned from it: an element in an element, what a
    /// project holds itself. O(N log N).
    fn place_by_parent(&mut self) {
        let element = self.settings.rings.element;
        let mut holders: Vec<usize> = (0..self.placed.len())
            .filter(|&at| self.placed[at].is_some())
            .collect();
        while !holders.is_empty() {
            let mut next = Vec::new();
            for holder in holders {
                let Some(parent) = self.placed[holder] else {
                    continue;
                };
                let held: Vec<usize> = (self.children[holder].iter().copied())
                    .filter(|&child| self.placed[child].is_none())
                    .collect();
                next.extend(&held);
                self.place_children(parent, held, &ELEMENT_SPREAD, element, |_| element);
            }
            holders = next;
        }
    }

    /// What no placed concept holds, on a spiral beyond the domains' ring.
    fn place_rest(&mut self) {
        let Rings {
            domain,
            capability,
            element,
        } = self.settings.rings;
        let golden = golden_angle();
        let rest = self.placed.iter_mut().filter(|at| at.is_none());
        for (i, at) in rest.enumerate() {
            let r = domain + capability + element * 0.35 * sqrt(number(i));
            *at = Some(ORIGIN.toward(number(i) * golden, r));
        }
    }
}

/// Where each concept starts. O(N log N).
fn seeds(
    ids: &[&str],
    tiers: &[Tier],
    parents: impl Iterator<Item = Option<usize>>,
    settings: &RingSettings,
) -> Vec<Point> {
    let mut children = vec![Vec::new(); tiers.len()];
    for (at, parent) in parents.enumerate() {
        if let Some(parent) = parent {
            children[parent].push(at);
        }
    }
    let mut seeding = Seeding {
        tiers,
        ids,
        children,
        settings,
        placed: vec![None; tiers.len()],
    };
    if let Some(project) = tiers.iter().position(|&tier| tier == Tier::Project) {
        seeding.placed[project] = Some(ORIGIN);
    }
    seeding.place_spine();
    seeding.place_by_parent();
    seeding.place_rest();
    let places = seeding.placed.into_iter();
    places
        .map(|at| at.map_or(Point { x: 0.0, y: 0.0 }, |at| Point { x: at.x, y: at.y }))
        .collect()
}

/// Parts the concepts of `places` that overlap, but for those `apart` leaves out. A project stays
/// where it stands.
fn part_shown(
    places: &mut [Point],
    ids: &[&str],
    tiers: &[Tier],
    radii: &Radii,
    shown: impl Fn(usize) -> bool,
    stop: &Stop<'_>,
) {
    let of: Vec<usize> = (0..places.len()).filter(|&at| shown(at)).collect();
    let disc = |&at: &usize| Disc {
        id: ids[at],
        x: places[at].x,
        y: places[at].y,
        r: radii.of(tiers[at]),
        held: tiers[at] == Tier::Project,
    };
    let mut discs: Vec<Disc<'_>> = of.iter().map(disc).collect();
    unpile(&mut discs, radii.largest(), stop);
    for (at, disc) in of.into_iter().zip(discs) {
        places[at] = Point {
            x: disc.x,
            y: disc.y,
        };
    }
}

/// Parts what is folded, round what is shown.
fn part_folded(places: &mut [Point], concepts: &[RingConcept<'_>], radii: &Radii, stop: &Stop<'_>) {
    let body = |(concept, place): (&RingConcept<'_>, &Point)| Body {
        id: concept.id.to_string(),
        x: place.x,
        y: place.y,
        r: radii.of(concept.tier),
        fixed: !concept.folded || concept.tier == Tier::Project,
    };
    let mut bodies: Vec<Body> = concepts.iter().zip(places.iter()).map(body).collect();
    separate_unless_stopped(&mut bodies, GAP, ROUNDS, stop);
    for (place, body) in places.iter_mut().zip(bodies) {
        *place = Point {
            x: body.x,
            y: body.y,
        };
    }
}

/// The places of a map's concepts. Where `folds_open`, what is folded is parted too, round what is
/// shown, which never moves for it: opening a chip then shows its children where they already
/// stand. `None` once stopped.
pub fn lay_out_rings(
    concepts: &[RingConcept<'_>],
    folds_open: bool,
    settings: &RingSettings,
    stopped: Stopped<'_>,
) -> Option<Vec<Point>> {
    let stop = Stop::new(stopped);
    let ids: Vec<&str> = concepts.iter().map(|c| c.id).collect();
    let tiers: Vec<Tier> = concepts.iter().map(|c| c.tier).collect();
    let mut places = seeds(&ids, &tiers, concepts.iter().map(|c| c.parent), settings);
    let radii = &settings.radii;
    let shown = |at: usize| !concepts[at].folded;
    part_shown(&mut places, &ids, &tiers, radii, shown, &stop);
    if folds_open && concepts.iter().any(|c| c.folded) {
        part_folded(&mut places, concepts, radii, &stop);
    }
    (!stop.now()).then_some(places)
}

/// From this depth a branch fills the map's own rings; a shallower one pulls them in, so no empty
/// band is left round it.
const FULL_DEPTH: usize = 3;
/// Up to this many concepts right below the branch's own stand left and right of it: above and
/// below, they read as stray points whose names cross.
const LEVEL_MOST: usize = 2;

/// The places of an open branch's concepts on rings by depth. `fill` is how far the first ring
/// stands in a branch one, two, and three or more deep. `None` once stopped.
pub fn lay_out_branch_rings(
    concepts: &[BranchConcept<'_>],
    fill: [f64; FULL_DEPTH],
    settings: &RingSettings,
    stopped: Stopped<'_>,
) -> Option<Vec<Point>> {
    let stop = Stop::new(stopped);
    let deepest = concepts.iter().map(|c| c.depth).max().unwrap_or(0);
    let deepest = usize::try_from(deepest).map_or(FULL_DEPTH, |depth| depth.clamp(1, FULL_DEPTH));
    let Rings {
        domain,
        capability,
        element,
    } = settings.rings;
    let share = if domain > 0.0 {
        fill[deepest - 1] / domain
    } else {
        1.0
    };
    let settings = RingSettings {
        rings: Rings {
            domain: domain * share,
            capability: capability * share,
            element: element * share,
        },
        ..*settings
    };
    let ids: Vec<&str> = concepts.iter().map(|c| c.id).collect();
    let tiers: Vec<Tier> = concepts.iter().map(|c| Tier::at_depth(c.depth)).collect();
    let mut places = seeds(&ids, &tiers, concepts.iter().map(|c| c.parent), &settings);
    part_shown(&mut places, &ids, &tiers, &settings.radii, |_| true, &stop);
    let first_ring = tiers.iter().filter(|&&tier| tier == Tier::Domain).count();
    if (1..=LEVEL_MOST).contains(&first_ring) {
        for (place, tier) in places.iter_mut().zip(&tiers) {
            if *tier != Tier::Project {
                *place = Point {
                    x: place.y,
                    y: -place.x,
                };
            }
        }
    }
    (!stop.now()).then_some(places)
}
