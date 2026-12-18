//! The graph the hex board is laid out from, and the containment rule it reads. Concepts are held
//! in id order, so "by id" is index order everywhere in the layout.

use std::cmp::Ordering;
use std::collections::HashMap;

use crate::seed::by_id;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum ConceptKind {
    Capability,
    Domain,
    Element,
    Project,
}

/// The relations a view lays out from. The map's other relations never reach it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Relation {
    /// The first concept holds the second.
    Contains,
    /// The first concept sits in the second.
    BelongsTo,
    DependsOn,
}

#[derive(Clone, Copy, Debug)]
pub struct Concept<'a> {
    pub id: &'a str,
    pub kind: ConceptKind,
    /// Its place in the list it came from, which is how a reply names it.
    pub source: u32,
}

#[derive(Clone, Debug, Default)]
pub struct ConceptGraph<'a> {
    concepts: Vec<Concept<'a>>,
    /// Holder and held.
    contains: Vec<(usize, usize)>,
    /// Dependent and provider, as stated.
    depends_on: Vec<(usize, usize)>,
}

impl<'a> ConceptGraph<'a> {
    /// One concept per id: the first by kind name, then by place in the list. A relation naming an
    /// id no concept has is dropped. O((V + E) log V).
    pub fn new(
        concepts: impl IntoIterator<Item = (&'a str, ConceptKind)>,
        relations: impl IntoIterator<Item = (&'a str, &'a str, Relation)>,
    ) -> Self {
        let placed = concepts.into_iter().zip(0_u32..);
        Self::placed(
            placed.map(|((id, kind), place)| (id, kind, place)),
            relations,
        )
    }

    /// [`Self::new`] for concepts that state their place in the list a reply names them by.
    pub fn placed(
        concepts: impl IntoIterator<Item = (&'a str, ConceptKind, u32)>,
        relations: impl IntoIterator<Item = (&'a str, &'a str, Relation)>,
    ) -> Self {
        let mut concepts: Vec<Concept<'a>> = concepts
            .into_iter()
            .map(|(id, kind, source)| Concept { id, kind, source })
            .collect();
        concepts.sort_by(|a, b| {
            by_id(a.id, b.id)
                .then(a.kind.cmp(&b.kind))
                .then(a.source.cmp(&b.source))
        });
        concepts.dedup_by(|next, kept| next.id == kept.id);
        let at: HashMap<&str, usize> = concepts
            .iter()
            .enumerate()
            .map(|(k, c)| (c.id, k))
            .collect();
        let (mut contains, mut depends_on) = (Vec::new(), Vec::new());
        for (from, to, relation) in relations {
            let (Some(&from), Some(&to)) = (at.get(from), at.get(to)) else {
                continue;
            };
            match relation {
                Relation::Contains => contains.push((from, to)),
                Relation::BelongsTo => contains.push((to, from)),
                Relation::DependsOn => depends_on.push((from, to)),
            }
        }
        ConceptGraph {
            concepts,
            contains,
            depends_on,
        }
    }

    pub fn concepts(&self) -> &[Concept<'a>] {
        &self.concepts
    }

    pub fn depends_on(&self) -> &[(usize, usize)] {
        &self.depends_on
    }

    pub fn concept(&self, at: usize) -> Option<&Concept<'a>> {
        self.concepts.get(at)
    }

    fn kind(&self, at: usize) -> Option<ConceptKind> {
        self.concept(at).map(|c| c.kind)
    }

    fn of_kind(&self, kind: ConceptKind) -> impl Iterator<Item = usize> + '_ {
        self.concepts
            .iter()
            .enumerate()
            .filter(move |(_, c)| c.kind == kind)
            .map(|(k, _)| k)
    }

    /// The order of two pairs by their ids written one after the other, which is the pairs' own
    /// order unless one first id begins the other.
    pub fn by_joined_ids(&self, a: (usize, usize), b: (usize, usize)) -> Ordering {
        let id = |at: usize| self.concept(at).map_or("", |c| c.id);
        let (a0, b0) = (id(a.0), id(b.0));
        if a.0 == b.0 || !(a0.starts_with(b0) || b0.starts_with(a0)) {
            return a.cmp(&b);
        }
        let units =
            |first: &'a str, second: &'a str| first.encode_utf16().chain(second.encode_utf16());
        units(a0, id(a.1)).cmp(units(b0, id(b.1))).then(a.cmp(&b))
    }
}

/// Where each concept sits: a capability in the first domain holding it, an element in the first
/// capability holding it, else the first domain. Every list is in id order.
#[derive(Clone, Debug, Default)]
pub struct Containment {
    /// The first project; a view has one centre.
    pub project: Option<usize>,
    pub domains: Vec<usize>,
    pub capabilities: Vec<usize>,
    /// A capability's domain, an element's capability or domain; `None` for every other concept.
    pub owner: Vec<Option<usize>>,
    /// The elements a capability or a domain owns itself.
    pub own_elements: Vec<Vec<usize>>,
}

impl Containment {
    /// O(V + E).
    pub fn read(graph: &ConceptGraph<'_>) -> Self {
        let count = graph.concepts.len();
        let mut first_capability: Vec<Option<usize>> = vec![None; count];
        let mut first_domain: Vec<Option<usize>> = vec![None; count];
        for &(holder, held) in &graph.contains {
            let first = match graph.kind(holder) {
                Some(ConceptKind::Capability) => first_capability.get_mut(held),
                Some(ConceptKind::Domain) => first_domain.get_mut(held),
                _ => None,
            };
            if let Some(first) = first {
                *first = Some(first.map_or(holder, |known| known.min(holder)));
            }
        }
        let owner: Vec<Option<usize>> = graph
            .concepts
            .iter()
            .zip(first_capability.iter().zip(&first_domain))
            .map(|(concept, (&capability, &domain))| match concept.kind {
                ConceptKind::Capability => domain,
                ConceptKind::Element => capability.or(domain),
                ConceptKind::Domain | ConceptKind::Project => None,
            })
            .collect();
        let mut own_elements = vec![Vec::new(); count];
        for element in graph.of_kind(ConceptKind::Element) {
            let owned = owner
                .get(element)
                .copied()
                .flatten()
                .and_then(|o| own_elements.get_mut(o));
            if let Some(owned) = owned {
                owned.push(element);
            }
        }
        Containment {
            project: graph.of_kind(ConceptKind::Project).next(),
            domains: graph.of_kind(ConceptKind::Domain).collect(),
            capabilities: graph.of_kind(ConceptKind::Capability).collect(),
            owner,
            own_elements,
        }
    }

    pub fn owner_of(&self, concept: usize) -> Option<usize> {
        self.owner.get(concept).copied().flatten()
    }

    pub fn elements_of(&self, concept: usize) -> &[usize] {
        self.own_elements.get(concept).map_or(&[], Vec::as_slice)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ConceptKind::{Capability, Domain, Element, Project};

    #[test]
    fn concepts_are_held_by_id_and_a_repeated_id_once_whatever_the_input_order() {
        let twins = [
            ("x", Element),
            ("a", Domain),
            ("x", Capability),
            ("x", Element),
        ];
        for list in [twins.to_vec(), twins.iter().rev().copied().collect()] {
            let graph = ConceptGraph::new(list, []);
            let held: Vec<_> = graph.concepts().iter().map(|c| (c.id, c.kind)).collect();
            assert_eq!(held, [("a", Domain), ("x", Capability)]);
        }
    }

    #[test]
    fn an_element_sits_in_its_first_capability_before_any_domain() {
        let graph = ConceptGraph::new(
            [
                ("c2", Capability),
                ("c1", Capability),
                ("d", Domain),
                ("e", Element),
                ("p", Project),
                ("loose", Capability),
            ],
            [
                ("d", "e", Relation::Contains),
                ("c2", "e", Relation::Contains),
                ("e", "c1", Relation::BelongsTo),
                ("c1", "d", Relation::BelongsTo),
                ("p", "loose", Relation::Contains),
                ("d", "missing", Relation::Contains),
            ],
        );
        let at = |id: &str| graph.concepts().iter().position(|c| c.id == id).unwrap();
        let containment = Containment::read(&graph);
        assert_eq!(containment.owner_of(at("e")), Some(at("c1")));
        assert_eq!(containment.owner_of(at("c1")), Some(at("d")));
        assert_eq!(containment.owner_of(at("loose")), None);
        assert_eq!(containment.elements_of(at("c1")), [at("e")]);
        assert!(containment.elements_of(at("c2")).is_empty());
    }

    #[test]
    fn pairs_order_by_their_joined_ids() {
        let graph = ConceptGraph::new([("a", Domain), ("a-", Domain), ("z", Domain)], []);
        // "a" + "z" comes after "a-" + "z", though "a" comes before "a-".
        assert_eq!(graph.by_joined_ids((0, 2), (1, 2)), Ordering::Greater);
        assert_eq!(graph.by_joined_ids((0, 1), (0, 2)), Ordering::Less);
        assert_eq!(graph.by_joined_ids((1, 0), (2, 0)), Ordering::Less);
    }
}
