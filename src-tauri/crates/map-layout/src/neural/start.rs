//! Where the cloud starts before relations pull it into shape (`relax.rs`): height is a concept's
//! kind and bearing follows containment, each parent's children dealt round it.
#![expect(
    clippy::indexing_slicing,
    reason = "every place comes from the list of concepts these lists are as long as"
)]

use std::f64::consts::{PI, TAU};

use super::{At, Point3};
use crate::concept_graph::ConceptKind;
use crate::seed::by_id;

/// The ring two or more projects stand on.
const PROJECT_RING: f64 = 26.0;
/// A fan fills at most this share of the room between its parent and the next fan.
const ROOM_FILL: f64 = 0.82;
/// Above this many children a fan alternates between two radii, so neighbours stand apart.
const STAGGER_FROM: usize = 8;
const STAGGER_OUT: f64 = 1.12;
const STAGGER_IN: f64 = 0.9;

/// A kind's height and the radius of its ring, for a concept nothing places.
fn plane(kind: ConceptKind) -> (f64, f64) {
    const HEIGHT_SCALE: f64 = 0.8;
    match kind {
        ConceptKind::Project => (148.0 * HEIGHT_SCALE, 0.0),
        ConceptKind::Domain => (56.0 * HEIGHT_SCALE, 148.0),
        ConceptKind::Capability => (-48.0 * HEIGHT_SCALE, 192.0),
        ConceptKind::Element => (-150.0 * HEIGHT_SCALE, 224.0),
    }
}

/// How far apart the children of one fan stand along it, and its least and greatest radius.
struct Fan {
    spacing: f64,
    least: f64,
    greatest: f64,
}

const CAPABILITY_FAN: Fan = Fan {
    spacing: 24.0,
    least: 10.0,
    greatest: 96.0,
};
const ELEMENT_FAN: Fan = Fan {
    spacing: 15.0,
    least: 6.0,
    greatest: 40.0,
};

impl Fan {
    fn radius(&self, count: usize, room: f64) -> f64 {
        if count <= 1 {
            return 0.0;
        }
        let cap = self.greatest.min(room * ROOM_FILL);
        let wanted = self.least.max((count as f64 * self.spacing) / TAU);
        cap.min(wanted).max(0.0)
    }
}

/// How far from its domain, on a ring of radius `ring`, a concept may stand and stay in the domain's
/// sector. A sector of half the ring or more has no neighbour nearer than its own domain's width, and
/// the chord would shrink to nothing for a whole ring, standing every member in one place.
fn sector_room(ring: f64, sector: f64) -> f64 {
    if sector < PI {
        ring * libm::sin(sector / 2.0)
    } else {
        ring
    }
}

/// A stable bearing in [0, 1) per id: FNV-1a over its UTF-16 units, in steps of 1/100,000.
fn bearing_share(id: &str) -> f64 {
    let hash = id.encode_utf16().fold(0x811c_9dc5_u32, |hash, unit| {
        (hash ^ u32::from(unit)).wrapping_mul(0x0100_0193)
    });
    f64::from(hash % 100_000) / 100_000.0
}

/// The places of the concepts of `kind`, in id order.
pub(super) fn in_id_order(concepts: &[(&str, ConceptKind)], kind: ConceptKind) -> Vec<At> {
    let mut places: Vec<At> = (0..concepts.len())
        .filter(|&at| concepts[at].1 == kind)
        .collect();
    places.sort_by(|&a, &b| by_id(concepts[a].0, concepts[b].0));
    places
}

/// What each concept holds, and how much of the graph hangs under it.
struct Tree {
    held: Vec<Vec<At>>,
    weight: Vec<Option<f64>>,
}

impl Tree {
    /// O(V log V).
    fn of(concepts: &[(&str, ConceptKind)], parents: &[Option<At>]) -> Self {
        let mut held: Vec<Vec<At>> = vec![Vec::new(); concepts.len()];
        for (child, parent) in parents.iter().enumerate() {
            if let Some(parent) = parent {
                held[*parent].push(child);
            }
        }
        for list in &mut held {
            list.sort_by(|&a, &b| by_id(concepts[a].0, concepts[b].0));
        }
        Tree {
            held,
            weight: vec![None; concepts.len()],
        }
    }

    /// One and the weights of everything held, kept once known; a concept met again on its own way
    /// down counts as one. A folder may nest as deep as it has notes, so this walks without
    /// recursing. O(V) over all calls.
    fn weight(&mut self, root: At) -> f64 {
        if let Some(known) = self.weight[root] {
            return known;
        }
        let mut open = vec![(root, 0_usize, 1.0_f64)];
        let mut on_the_way = std::collections::HashSet::from([root]);
        loop {
            let Some(&mut (at, ref mut next, ref mut sum)) = open.last_mut() else {
                return 1.0;
            };
            if let Some(&child) = self.held[at].get(*next) {
                *next += 1;
                if let Some(known) = self.weight[child] {
                    *sum += known;
                } else if !on_the_way.insert(child) {
                    *sum += 1.0;
                } else {
                    open.push((child, 0, 1.0));
                }
                continue;
            }
            let whole = *sum;
            open.pop();
            on_the_way.remove(&at);
            self.weight[at] = Some(whole);
            match open.last_mut() {
                Some((_, _, sum)) => *sum += whole,
                None => return whole,
            }
        }
    }

    /// Deals what `parent` holds round `centre`, the heaviest first at `outward` and the rest to
    /// either side of it in turn.
    fn deal(
        &mut self,
        concepts: &[(&str, ConceptKind)],
        places: &mut [Option<Point3>],
        parent: At,
        centre: Point3,
        outward: f64,
        radius: f64,
    ) {
        let mut dealt: Vec<(f64, At)> = Vec::with_capacity(self.held[parent].len());
        for k in 0..self.held[parent].len() {
            let child = self.held[parent][k];
            dealt.push((self.weight(child), child));
        }
        dealt.sort_by(|a, b| {
            b.0.total_cmp(&a.0)
                .then_with(|| by_id(concepts[a.1].0, concepts[b.1].0))
        });
        let count = dealt.len();
        for (i, (_, child)) in dealt.into_iter().enumerate() {
            let out = i % 2 == 1;
            let slot = if out {
                i.div_ceil(2) as f64
            } else {
                -((i / 2) as f64)
            };
            let angle = outward + (slot / count as f64) * TAU;
            let radius = match count > STAGGER_FROM {
                true if out => radius * STAGGER_OUT,
                true => radius * STAGGER_IN,
                false => radius,
            };
            places[child] = Some([
                centre[0] + libm::cos(angle) * radius,
                plane(concepts[child].1).0,
                centre[2] + libm::sin(angle) * radius,
            ]);
        }
    }
}

/// Where each concept starts. O(V log V).
pub(super) fn starting_places(
    concepts: &[(&str, ConceptKind)],
    parents: &[Option<At>],
) -> Vec<Point3> {
    let mut places: Vec<Option<Point3>> = vec![None; concepts.len()];
    let mut tree = Tree::of(concepts, parents);
    let on_ring = |angle: f64, radius: f64, kind| {
        Some([
            libm::cos(angle) * radius,
            plane(kind).0,
            libm::sin(angle) * radius,
        ])
    };

    let projects = in_id_order(concepts, ConceptKind::Project);
    for (i, &project) in projects.iter().enumerate() {
        let ring = if projects.len() == 1 {
            0.0
        } else {
            PROJECT_RING
        };
        let angle = (i as f64 / projects.len() as f64) * TAU - PI / 2.0;
        places[project] = on_ring(angle, ring, ConceptKind::Project);
    }

    let domains = in_id_order(concepts, ConceptKind::Domain);
    let ring = plane(ConceptKind::Domain).1;
    let weights: Vec<f64> = domains.iter().map(|&d| tree.weight(d)).collect();
    let whole: f64 = weights.iter().sum();
    let mut cursor = -PI / 2.0;
    // Each domain's bearing and the share of the ring it stands in.
    let mut sectors = Vec::with_capacity(domains.len());
    for (&domain, weight) in domains.iter().zip(weights) {
        let sector = (weight / whole) * TAU;
        let bearing = cursor + sector / 2.0;
        cursor += sector;
        sectors.push((bearing, sector));
        places[domain] = on_ring(bearing, ring, ConceptKind::Domain);
    }

    let mut room_of: Vec<Option<f64>> = vec![None; concepts.len()];
    for (&domain, &(bearing, sector)) in domains.iter().zip(&sectors) {
        let count = tree.held[domain].len();
        let room = sector_room(ring, sector);
        let radius = CAPABILITY_FAN.radius(count, room);
        let centre = places[domain].unwrap_or_default();
        tree.deal(concepts, &mut places, domain, centre, bearing, radius);
        let child_room = if count <= 1 {
            room * ROOM_FILL
        } else {
            radius * libm::sin(PI / count as f64)
        };
        for &child in &tree.held[domain] {
            room_of[child] = Some(child_room);
        }
    }

    for capability in in_id_order(concepts, ConceptKind::Capability) {
        let count = tree.held[capability].len();
        let Some(centre) = places[capability].filter(|_| count > 0) else {
            continue;
        };
        let from = parents[capability]
            .and_then(|parent| places[parent])
            .unwrap_or_default();
        let outward = libm::atan2(centre[2] - from[2], centre[0] - from[0]);
        let room = room_of[capability].unwrap_or(ELEMENT_FAN.greatest);
        let radius = ELEMENT_FAN.radius(count, room);
        tree.deal(concepts, &mut places, capability, centre, outward, radius);
    }

    let unplaced = |(at, place): (At, Option<Point3>)| {
        let (id, kind) = concepts[at];
        let angle = bearing_share(id) * TAU;
        place.or_else(|| on_ring(angle, plane(kind).1, kind))
    };
    places
        .into_iter()
        .enumerate()
        .filter_map(unplaced)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn no_two_members_of_a_domain_that_holds_most_of_the_cloud_start_in_one_place() {
        for domains in [1_usize, 2] {
            let count = 4_000;
            let ids: Vec<String> = (0..count).map(|at| format!("concept-{at:04}")).collect();
            let capabilities = domains + 1..domains + 600;
            let mut concepts = vec![(ids[0].as_str(), ConceptKind::Project)];
            let mut parents = vec![None];
            for (at, id) in ids.iter().enumerate().skip(1) {
                let (kind, parent) = if at <= domains {
                    (ConceptKind::Domain, 0)
                } else if capabilities.contains(&at) {
                    // A second domain holds one capability, and the first all the others.
                    let last = at + 1 == capabilities.end;
                    (ConceptKind::Capability, if last { domains } else { 1 })
                } else {
                    (
                        ConceptKind::Element,
                        capabilities.start + at % capabilities.len(),
                    )
                };
                concepts.push((id.as_str(), kind));
                parents.push(Some(parent));
            }
            let places = starting_places(&concepts, &parents);
            let distinct: HashSet<[u64; 3]> =
                places.iter().map(|place| place.map(f64::to_bits)).collect();
            assert_eq!(distinct.len(), count, "{domains} domains");
        }
    }
}
