//! The map of a folder drawn small, beside those of other folders: the project in the middle, its
//! domains round it in the order the map has them, each as large as what it holds, with a few of its
//! capabilities outside it and the lines between domains. No name fits, so none is told.
#![expect(
    clippy::cast_possible_truncation,
    clippy::cast_precision_loss,
    clippy::cast_sign_loss,
    reason = "places are whole numbers within a small square, and every count is far below 2^52"
)]

use std::collections::HashMap;
use std::f64::consts::{FRAC_PI_2, TAU};

use atlas_contract::wire;

use crate::model::{MapDomain, MapModel};

/// More round one middle would touch; the fullest are drawn then.
const MOST_DOMAINS: usize = 14;
const MOST_CAPABILITIES_EACH: usize = 5;
const HUB_RADIUS: f64 = 130.0;
const ORBIT: f64 = 600.0;
const DOMAIN_RADIUS: std::ops::RangeInclusive<f64> = 60.0..=170.0;
/// Of the way from one domain to the next, so two of the largest keep air between them.
const DOMAIN_SHARE: f64 = 0.4;
const CAPABILITY_RADIUS: f64 = 30.0;
const CAPABILITY_AIR: f64 = 75.0;
const CAPABILITY_PITCH: f64 = 80.0;

/// A disc round `x`, `y`.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SmallMark {
    pub x: i32,
    pub y: i32,
    pub radius: i32,
}

/// Between the middles of two marks.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SmallLine {
    pub x1: i32,
    pub y1: i32,
    pub x2: i32,
    pub y2: i32,
}

/// Bounded, however large the folder is. Without a mark, the folder holds no map.
#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SmallMap {
    pub project: Option<SmallMark>,
    pub domains: Vec<SmallMark>,
    pub capabilities: Vec<SmallMark>,
    /// From what holds to what is held.
    pub holds: Vec<SmallLine>,
    /// One of the two domains needs the other.
    pub needs: Vec<SmallLine>,
}

fn mark(x: f64, y: f64, radius: f64) -> SmallMark {
    let whole = |value: f64| value.round() as i32;
    SmallMark {
        x: whole(x),
        y: whole(y),
        radius: whole(radius),
    }
}

const fn line(from: SmallMark, to: SmallMark) -> SmallLine {
    SmallLine {
        x1: from.x,
        y1: from.y,
        x2: to.x,
        y2: to.y,
    }
}

const fn held_by(domain: &MapDomain<'_>) -> usize {
    domain.capability_count + domain.element_count
}

impl MapModel<'_> {
    /// O(domains · log domains + flows).
    pub fn small(&self) -> SmallMap {
        let mut small = SmallMap::default();
        let by_id: HashMap<&str, &MapDomain<'_>> =
            self.domains.iter().map(|one| (one.id, one)).collect();
        let mut drawn: Vec<(usize, &MapDomain<'_>)> = (self.order.iter())
            .filter_map(|id| by_id.get(id).copied())
            .enumerate()
            .collect();
        drawn.sort_by_key(|(at, domain)| (std::cmp::Reverse(held_by(domain)), *at));
        let fullest = drawn
            .first()
            .map_or(1, |(_, domain)| held_by(domain).max(1));
        drawn.truncate(MOST_DOMAINS);
        drawn.sort_by_key(|(at, _)| *at);

        let hub = (self.project.is_some()).then(|| mark(0.0, 0.0, HUB_RADIUS));
        small.project = hub;
        let step = TAU / drawn.len().max(1) as f64;
        let (least, most) = (*DOMAIN_RADIUS.start(), *DOMAIN_RADIUS.end());
        let most = most.min(ORBIT * step * DOMAIN_SHARE).max(least);
        // Side by side on the far side of a domain, and never over the next one's.
        let room = (step * ORBIT / CAPABILITY_PITCH) as usize;
        let room = room.clamp(1, MOST_CAPABILITIES_EACH);
        let mut places: HashMap<&str, SmallMark> = HashMap::with_capacity(drawn.len());
        for (at, (_, domain)) in drawn.iter().enumerate() {
            // As the map has it, the first stands at the top and the next follow the clock.
            let angle = step.mul_add(at as f64, -FRAC_PI_2);
            // Alone with nothing in the middle, it is the middle.
            let orbit = if hub.is_none() && drawn.len() == 1 {
                0.0
            } else {
                ORBIT
            };
            let share = (held_by(domain) as f64 / fullest as f64).sqrt();
            let radius = (most - least).mul_add(share, least);
            let (x, y) = (orbit * libm::cos(angle), orbit * libm::sin(angle));
            let place = mark(x, y, radius);
            small.domains.push(place);
            places.insert(domain.id, place);
            small.holds.extend(hub.map(|hub| line(hub, place)));
            let shown = domain.capabilities.len().min(room);
            let reach = radius + CAPABILITY_AIR + CAPABILITY_RADIUS;
            let apart = CAPABILITY_PITCH / reach;
            for one in 0..shown {
                let turned = angle + (one as f64 - (shown as f64 - 1.0) / 2.0) * apart;
                let (x, y) = (
                    reach.mul_add(libm::cos(turned), x),
                    reach.mul_add(libm::sin(turned), y),
                );
                let held = mark(x, y, CAPABILITY_RADIUS);
                small.capabilities.push(held);
                small.holds.push(line(place, held));
            }
        }
        for flow in &self.flows {
            if flow.ab + flow.ba > 0
                && let (Some(&a), Some(&b)) = (places.get(flow.a), places.get(flow.b))
            {
                small.needs.push(line(a, b));
            }
        }
        small
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;
    use crate::{Concept, ConceptKind, MapGraph, Relation, RelationType};

    /// Marks stand between minus this and this on both axes, wholly inside.
    const SMALL_MAP_REACH: i32 = 1000;

    fn concept(id: &str, kind: ConceptKind) -> Concept {
        Concept {
            id: Arc::from(id),
            name: Arc::from(id),
            kind,
        }
    }

    fn holds(from: &str, to: &str) -> Relation {
        Relation {
            from: Arc::from(from),
            to: Arc::from(to),
            relation_type: RelationType::Contains,
        }
    }

    /// A project of `domains`, the first holding one capability, the next two, and so on.
    fn project(domains: usize) -> MapGraph {
        let mut concepts = vec![concept("shop", ConceptKind::Project)];
        let mut relations = Vec::new();
        for at in 0..domains {
            let domain = format!("d{at:02}");
            concepts.push(concept(&domain, ConceptKind::Domain));
            relations.push(holds("shop", &domain));
            for one in 0..=at {
                let capability = format!("c{at:02}-{one:02}");
                concepts.push(concept(&capability, ConceptKind::Capability));
                relations.push(holds(&domain, &capability));
            }
        }
        if domains > 1 {
            relations.push(Relation {
                relation_type: RelationType::DependsOn,
                ..holds("c01-00", "c00-00")
            });
        }
        MapGraph::new(concepts, relations)
    }

    fn marks(small: &SmallMap) -> Vec<SmallMark> {
        let around = small.domains.iter().chain(&small.capabilities);
        small.project.iter().chain(around).copied().collect()
    }

    #[test]
    fn a_folder_without_concepts_has_no_small_map() {
        let graph = MapGraph::new(Vec::new(), Vec::new());
        assert_eq!(graph.model().small(), SmallMap::default());
    }

    #[test]
    fn the_project_stands_in_the_middle_and_a_fuller_domain_is_larger() {
        let small = project(3).model().small();
        assert_eq!(small.project.map(|hub| (hub.x, hub.y)), Some((0, 0)));
        let mut sizes: Vec<i32> = small.domains.iter().map(|mark| mark.radius).collect();
        sizes.sort_unstable();
        assert!(sizes[0] < sizes[1] && sizes[1] < sizes[2], "{sizes:?}");
        assert_eq!(small.capabilities.len(), 1 + 2 + 3);
        assert_eq!((small.holds.len(), small.needs.len()), (3 + 6, 1));
    }

    #[test]
    fn however_much_a_folder_holds_every_mark_stays_inside_and_no_two_touch() {
        for domains in [1, 2, 3, 5, 8, 14, 40] {
            let small = project(domains).model().small();
            assert_eq!(small.domains.len(), domains.min(MOST_DOMAINS));
            let marks = marks(&small);
            for (at, one) in marks.iter().enumerate() {
                let reach = one.x.abs().max(one.y.abs()) + one.radius;
                assert!(reach <= SMALL_MAP_REACH, "{domains}: {one:?}");
                for other in &marks[at + 1..] {
                    let (x, y) = (f64::from(one.x - other.x), f64::from(one.y - other.y));
                    let apart = x.hypot(y) - f64::from(one.radius + other.radius);
                    assert!(apart > 0.0, "{domains}: {one:?} on {other:?}");
                }
            }
        }
    }

    #[test]
    fn one_folder_gives_one_picture() {
        assert_eq!(project(7).model().small(), project(7).model().small());
    }
}
