//! What every view of the map is laid out and drawn from: the project, its domains with their
//! capabilities and elements, the flows between domains and the relations between concepts. A
//! [`MapModel`] borrows its names from the [`MapGraph`] it reads.

use std::collections::{HashMap, HashSet};

use answer_format::utf16;
use serde::Serialize;

use crate::graph::{MapGraph, ProjectGround, RelationType, Slot};

/// Whether the first of several projects holds at least two thirds of what they hold together.
fn first_leads(grounds: &[ProjectGround]) -> bool {
    let all: usize = grounds.iter().map(|ground| ground.concepts).sum();
    grounds
        .first()
        .is_some_and(|first| first.concepts * 3 >= all * 2)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct MapProject<'a> {
    pub id: &'a str,
    pub name: &'a str,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapDomain<'a> {
    pub id: &'a str,
    pub name: &'a str,
    /// The domain that holds it, when one does.
    #[serde(skip)]
    pub around: Option<&'a str>,
    pub capabilities: Vec<&'a str>,
    /// The elements it holds outside any capability.
    pub elements: Vec<&'a str>,
    /// Every capability it holds, through any number of steps: the number each screen states.
    pub capability_count: usize,
    /// Every element it holds, likewise.
    pub element_count: usize,
    /// The domains that depend on it.
    pub dependents: usize,
    /// The lines it draws when opened: each joined pair of capabilities once, a capability of
    /// another domain counted as that domain.
    pub own_links: usize,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapCapability<'a> {
    pub id: &'a str,
    pub name: &'a str,
    pub domain: &'a str,
    pub elements: Vec<&'a str>,
    /// The `depends_on` relations it and its elements have to other domains, and from them.
    pub needs_across: u32,
    pub used_across: u32,
}

/// The relations between two domains, `a` before `b` by id. Both counts are 0 when only
/// `related_to` joins them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct DomainFlow<'a> {
    pub a: &'a str,
    pub b: &'a str,
    /// `depends_on` relations from `a`'s concepts to `b`'s, and back.
    pub ab: u32,
    pub ba: u32,
}

/// One `depends_on` relation between two capabilities, an element's counted as its capability's.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct CapabilityDependency<'a> {
    pub from: &'a str,
    pub to: &'a str,
}

/// Two capabilities `related_to` joins, `a` before `b` by id.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct CapabilityPair<'a> {
    pub a: &'a str,
    pub b: &'a str,
}

/// How a concept's own relation reads on the map.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum StatedKind {
    /// `from` needs `to`.
    Depends,
    /// `from` is a kind of `to`.
    Broader,
    /// Neither end comes first.
    Relates,
}

/// One relation a concept states itself, not its capability's or its domain's.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct StatedRelation<'a> {
    pub from: &'a str,
    pub to: &'a str,
    pub kind: StatedKind,
}

/// One of a folder's several projects, and the ground its domains stand on.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct MapGround<'a> {
    pub project: &'a str,
    /// The domains it holds, in their order round it.
    pub domains: Vec<&'a str>,
    /// The domains it lists and another project holds.
    pub listed: Vec<&'a str>,
}

/// The map of a folder. Every list is in id order except `capabilities`, which follow their
/// domains, `flows`, the fullest first, `dependencies` and `relations`, in the folder's order of
/// relations, `order`, the domains' order round the circle, and `grounds`, the fullest first.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapModel<'a> {
    /// The folder's project; of several, the one holding the most concepts, then the first by id.
    pub project: Option<MapProject<'a>>,
    pub domains: Vec<MapDomain<'a>>,
    /// The capabilities in a domain, each in the nearest one that holds it.
    pub capabilities: Vec<MapCapability<'a>>,
    pub flows: Vec<DomainFlow<'a>>,
    pub dependencies: Vec<CapabilityDependency<'a>>,
    pub related: Vec<CapabilityPair<'a>>,
    /// Capabilities in no domain, and elements in no domain.
    pub loose: Vec<&'a str>,
    pub relations: Vec<StatedRelation<'a>>,
    /// With several projects, each one's domains together and then the domains in none.
    pub order: Vec<&'a str>,
    /// Every project of a folder that holds several; empty for one or none.
    pub grounds: Vec<MapGround<'a>>,
    /// Of several projects, the first holds at least two thirds of what they hold together, so the
    /// map draws it as it stands alone and leaves the lines from project to domain out at rest.
    pub first_leads: bool,
}

/// A partner domain and the `depends_on` relations in one direction.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct DomainPartner<'a> {
    pub domain: &'a str,
    pub links: u32,
}

/// The domains one domain needs and the ones that need it, in flow order. A pair that only
/// `related_to` joins is in neither.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainPartners<'a> {
    pub needs: Vec<DomainPartner<'a>>,
    pub used_by: Vec<DomainPartner<'a>>,
}

/// What a model counts per capability while it reads the relations once.
#[derive(Default)]
struct Read<'a> {
    across: HashMap<Slot, (u32, u32)>,
    dependencies: Vec<CapabilityDependency<'a>>,
    /// A domain and the two ends of a line it draws when opened.
    own_lines: HashSet<(Slot, Slot, Slot)>,
    related: HashSet<(Slot, Slot)>,
    relations: Vec<StatedRelation<'a>>,
}

impl MapGraph {
    fn id(&self, slot: Slot) -> &str {
        &self.concept(slot).id
    }

    fn ids<'a>(&'a self, slots: &[Slot]) -> Vec<&'a str> {
        slots.iter().map(|&slot| self.id(slot)).collect()
    }

    fn read_relations(&self) -> Read<'_> {
        let mut read = Read::default();
        // Two relation types can read alike (`describes` and `depends_on`): the first is the one.
        let mut stated: HashSet<(Slot, Slot)> = HashSet::new();
        for relation in self.drawn_relations() {
            let kind = match relation.relation_type {
                RelationType::Contains | RelationType::Lists => continue,
                RelationType::RelatedTo => StatedKind::Relates,
                RelationType::IsA => StatedKind::Broader,
                RelationType::DependsOn | RelationType::Describes => StatedKind::Depends,
            };
            if kind != StatedKind::Depends || stated.insert((relation.from, relation.to)) {
                read.relations.push(StatedRelation {
                    from: self.id(relation.from),
                    to: self.id(relation.to),
                    kind,
                });
            }
            let (from, to) = (
                self.capability_of(relation.from),
                self.capability_of(relation.to),
            );
            match relation.relation_type {
                RelationType::DependsOn => self.read_dependency(&mut read, &relation, from, to),
                RelationType::RelatedTo => {
                    if let (Some(from), Some(to)) = (from, to)
                        && from != to
                    {
                        read.related.insert((from.min(to), from.max(to)));
                    }
                }
                _ => {}
            }
        }
        read
    }

    fn read_dependency<'a>(
        &'a self,
        read: &mut Read<'a>,
        relation: &crate::graph::HeldRelation,
        from: Option<Slot>,
        to: Option<Slot>,
    ) {
        let (Some(from_domain), Some(to_domain)) =
            (self.domain_of(relation.from), self.domain_of(relation.to))
        else {
            return;
        };
        if let (Some(from), Some(to)) = (from, to)
            && from != to
        {
            read.dependencies.push(CapabilityDependency {
                from: self.id(from),
                to: self.id(to),
            });
            let mut line = |domain, one: Slot, other: Slot| {
                read.own_lines
                    .insert((domain, one.min(other), one.max(other)));
            };
            if from_domain == to_domain {
                line(from_domain, from, to);
            } else {
                line(from_domain, from, to_domain);
                line(to_domain, from_domain, to);
            }
        }
        if from_domain == to_domain {
            return;
        }
        if let Some(from) = from {
            read.across.entry(from).or_default().0 += 1;
        }
        if let Some(to) = to {
            read.across.entry(to).or_default().1 += 1;
        }
    }

    /// Adds to each domain what the domains it holds hold. O(domains, and the ones around each).
    fn count_inner_domains(&self, domains: &mut [MapDomain<'_>]) {
        let place: HashMap<Slot, usize> = self.domains().iter().copied().zip(0..).collect();
        let own: Vec<(usize, usize)> = domains
            .iter()
            .map(|domain| (domain.capability_count, domain.element_count))
            .collect();
        for (&slot, (capabilities, elements)) in self.domains().iter().zip(own) {
            let mut around = self.domain_around(slot);
            // No folder states a circle of domains; a request that does still ends.
            for _ in 0..place.len() {
                let Some(outer) = around else { break };
                if let Some(domain) = place.get(&outer).and_then(|&at| domains.get_mut(at)) {
                    domain.capability_count += capabilities;
                    domain.element_count += elements;
                }
                around = self.domain_around(outer);
            }
        }
    }

    /// The map of the folder as it is now. O(N + E + R log R) for R pairs `related_to` joins.
    pub fn model(&self) -> MapModel<'_> {
        let read = self.read_relations();
        let mut dependents: HashMap<Slot, usize> = HashMap::with_capacity(self.domains().len());
        for flow in self.flows() {
            if flow.ab > 0 {
                *dependents.entry(flow.b).or_default() += 1;
            }
            if flow.ba > 0 {
                *dependents.entry(flow.a).or_default() += 1;
            }
        }
        let mut own_links: HashMap<Slot, usize> = HashMap::with_capacity(self.domains().len());
        for &(domain, _, _) in &read.own_lines {
            *own_links.entry(domain).or_default() += 1;
        }
        let mut capabilities = Vec::new();
        let mut domains = Vec::with_capacity(self.domains().len());
        for &slot in self.domains() {
            let held = self.concept(slot);
            let mut element_count = held.elements.len();
            for &capability in &held.capabilities {
                let inside = self.concept(capability);
                let (needs_across, used_across) =
                    read.across.get(&capability).copied().unwrap_or_default();
                element_count += inside.elements.len();
                capabilities.push(MapCapability {
                    id: &inside.id,
                    name: &inside.name,
                    domain: &held.id,
                    elements: self.ids(&inside.elements),
                    needs_across,
                    used_across,
                });
            }
            domains.push(MapDomain {
                id: &held.id,
                name: &held.name,
                around: self.domain_around(slot).map(|outer| self.id(outer)),
                capabilities: self.ids(&held.capabilities),
                elements: self.ids(&held.elements),
                capability_count: held.capabilities.len(),
                element_count,
                dependents: dependents.get(&slot).copied().unwrap_or(0),
                own_links: own_links.get(&slot).copied().unwrap_or(0),
            });
        }
        self.count_inner_domains(&mut domains);
        let mut related: Vec<CapabilityPair<'_>> = read
            .related
            .into_iter()
            .map(|(one, other)| {
                let (one, other) = (self.id(one), self.id(other));
                if utf16::compare(one, other).is_lt() {
                    CapabilityPair { a: one, b: other }
                } else {
                    CapabilityPair { a: other, b: one }
                }
            })
            .collect();
        related.sort_by(|one, other| {
            utf16::compare(one.a, other.a).then_with(|| utf16::compare(one.b, other.b))
        });
        let grounds = self.project_grounds();
        let several = grounds.len() > 1;
        MapModel {
            project: grounds.first().map(|ground| {
                let project = self.concept(ground.project);
                MapProject {
                    id: &project.id,
                    name: &project.name,
                }
            }),
            domains,
            capabilities,
            flows: self
                .flows()
                .iter()
                .map(|flow| DomainFlow {
                    a: self.id(flow.a),
                    b: self.id(flow.b),
                    ab: flow.ab,
                    ba: flow.ba,
                })
                .collect(),
            dependencies: read.dependencies,
            related,
            loose: self.ids(self.loose()),
            relations: read.relations,
            order: self.order_of(&grounds),
            grounds: (grounds.iter().filter(|_| several))
                .map(|ground| MapGround {
                    project: self.id(ground.project),
                    domains: self.ids(&ground.domains),
                    listed: self.ids(&self.listed_domains(ground.project)),
                })
                .collect(),
            first_leads: several && first_leads(&grounds),
        }
    }

    /// The domains' order: each project's together, then those in none; with one project or none,
    /// the order the graph keeps while the folder is open. O(domains + flows).
    fn order_of(&self, grounds: &[ProjectGround]) -> Vec<&str> {
        if grounds.len() < 2 {
            return self.ids(self.domain_order());
        }
        let held = grounds.iter().flat_map(|ground| &ground.domains);
        let mut order: Vec<Slot> = held.copied().collect();
        let known: HashSet<Slot> = order.iter().copied().collect();
        let in_none: Vec<Slot> = (self.domains().iter().copied())
            .filter(|domain| !known.contains(domain))
            .collect();
        order.extend(self.order_among(&in_none));
        self.ids(&order)
    }
}

impl<'a> MapModel<'a> {
    /// The domains `domain` needs and the ones that need it. O(flows).
    pub fn partners(&self, domain: &str) -> DomainPartners<'a> {
        let mut partners = DomainPartners::default();
        for flow in &self.flows {
            let (partner, out, back) = if flow.a == domain {
                (flow.b, flow.ab, flow.ba)
            } else if flow.b == domain {
                (flow.a, flow.ba, flow.ab)
            } else {
                continue;
            };
            let one_way = |links| DomainPartner {
                domain: partner,
                links,
            };
            partners.needs.extend((out > 0).then(|| one_way(out)));
            partners.used_by.extend((back > 0).then(|| one_way(back)));
        }
        partners
    }
}
