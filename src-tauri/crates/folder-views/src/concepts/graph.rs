//! The folder's concepts and relations as numbers: every list of this module walks them instead of
//! looking names up again.

use std::collections::HashMap;

use super::kinds::{ConceptKind, RelationKind};
use super::positions::{ByPosition, Position};

/// A concept as the folder lists it. Ids are distinct within a folder.
#[derive(Debug, Clone, Copy)]
pub struct Concept<'a, Text> {
    pub id: &'a str,
    pub kind: ConceptKind,
    /// The name shown in the reader's language, which is the one lists are ordered by.
    pub name: &'a str,
    /// The projects that contain it.
    pub projects: &'a [Text],
}

/// A relation between two ids. No two of a folder have the same ends and kind; one whose end no
/// concept has counts only among the relations that touch its other end.
#[derive(Debug, Clone, Copy)]
pub struct Relation<'a> {
    pub from: &'a str,
    pub to: &'a str,
    pub kind: RelationKind,
}

/// A project as the graph numbers it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ProjectNumber(u32);

#[derive(Debug)]
pub(crate) struct HeldConcept<'a> {
    pub(crate) id: &'a str,
    pub(crate) name: &'a str,
    pub(crate) kind: ConceptKind,
    /// The projects that contain it.
    pub(crate) projects: Box<[ProjectNumber]>,
}

/// A relation both of whose ends the folder lists.
#[derive(Debug, Clone, Copy)]
pub(crate) struct HeldRelation {
    pub(crate) from: Position,
    pub(crate) to: Position,
    pub(crate) kind: RelationKind,
    /// Its place in the folder's own list, which also names the relations left out here.
    pub(crate) listed_at: u32,
}

impl HeldRelation {
    /// The container and what it holds.
    fn containment(&self) -> Option<(Position, Position)> {
        match self.kind {
            RelationKind::Contains => Some((self.from, self.to)),
            RelationKind::BelongsTo => Some((self.to, self.from)),
            _ => None,
        }
    }
}

/// The container that holds each concept, among the concepts of one rule: the folder marks every
/// other file that lists it ([`RelationKind::Lists`]).
#[derive(Debug, Default)]
pub(crate) struct Containment {
    pub(crate) container: ByPosition<Option<Position>>,
    /// Contained concepts in the order of the relations that place them.
    pub(crate) placed: Vec<Position>,
}

/// What each concept contains, in the order of the relations that place it.
#[derive(Debug, Default)]
pub(crate) struct Contained {
    ends: ByPosition<u32>,
    list: Vec<Position>,
}

impl Contained {
    pub(crate) fn of(containment: &Containment) -> Self {
        let mut starts: ByPosition<u32> = ByPosition::filled(containment.container.len(), 0);
        for &child in &containment.placed {
            if let Some(parent) = containment.container[child] {
                starts[parent] += 1;
            }
        }
        let mut total = 0;
        for start in starts.values_mut() {
            total += std::mem::replace(start, total);
        }
        let mut list = containment.placed.clone();
        for &child in &containment.placed {
            if let Some(parent) = containment.container[child] {
                let next = &mut starts[parent];
                if let Some(place) = list.get_mut(*next as usize) {
                    *place = child;
                }
                *next += 1;
            }
        }
        // Each start has moved to its end, which is the start of the next.
        Self { ends: starts, list }
    }

    pub(crate) fn of_concept(&self, concept: Position) -> &[Position] {
        let start = match concept.index() {
            0 => 0,
            index => self.ends[Position::from_index(index - 1)],
        };
        self.list
            .get(start as usize..self.ends[concept] as usize)
            .unwrap_or_default()
    }
}

/// The folder's concepts and relations, each name looked up once.
#[derive(Debug, Default)]
pub struct ConceptGraph<'a> {
    position_of: HashMap<&'a str, Position>,
    concepts: ByPosition<HeldConcept<'a>>,
    relations: Vec<HeldRelation>,
    degrees: ByPosition<u32>,
    projects: HashMap<&'a str, ProjectNumber>,
    /// Containment among all concepts, notes included: what censuses and the nearest domain read.
    containment: Containment,
    contained: Contained,
}

impl<'a> ConceptGraph<'a> {
    /// O(concepts + relations).
    pub fn new<Text: AsRef<str> + 'a>(
        concepts: impl IntoIterator<Item = Concept<'a, Text>>,
        relations: impl IntoIterator<Item = Relation<'a>>,
    ) -> Self {
        let mut projects = HashMap::new();
        let concepts: ByPosition<HeldConcept<'a>> = concepts
            .into_iter()
            .map(|concept| HeldConcept {
                id: concept.id,
                name: concept.name,
                kind: concept.kind,
                projects: concept
                    .projects
                    .iter()
                    .map(|project| numbered(&mut projects, project.as_ref()))
                    .collect(),
            })
            .collect();
        let position_of: HashMap<&str, Position> = concepts
            .iter()
            .map(|(position, concept)| (concept.id, position))
            .collect();
        let mut degrees = ByPosition::filled(concepts.len(), 0);
        let mut held = Vec::new();
        for (relation, listed_at) in relations.into_iter().zip(0..) {
            let from = position_of.get(relation.from).copied();
            let to = position_of.get(relation.to).copied();
            for end in from.into_iter().chain(to.filter(|_| to != from)) {
                degrees[end] += 1;
            }
            if let (Some(from), Some(to)) = (from, to) {
                held.push(HeldRelation {
                    from,
                    to,
                    kind: relation.kind,
                    listed_at,
                });
            }
        }
        let mut graph = Self {
            position_of,
            concepts,
            relations: held,
            degrees,
            projects,
            ..Self::default()
        };
        graph.containment = graph.first_containers(|_| true);
        graph.contained = Contained::of(&graph.containment);
        graph
    }

    /// The first container of each concept, among the kinds `takes_part` lets in. O(relations).
    pub(crate) fn first_containers(&self, takes_part: impl Fn(ConceptKind) -> bool) -> Containment {
        let takes_part = |concept: Position| takes_part(self.concepts[concept].kind);
        let mut container = ByPosition::filled(self.len(), None);
        let mut placed = Vec::new();
        for relation in &self.relations {
            let Some((parent, child)) = relation.containment() else {
                continue;
            };
            if parent != child
                && container[child].is_none()
                && takes_part(parent)
                && takes_part(child)
            {
                container[child] = Some(parent);
                placed.push(child);
            }
        }
        Containment { container, placed }
    }

    pub fn len(&self) -> usize {
        self.concepts.len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Where the folder lists the concept `id`.
    pub fn position_of(&self, id: &str) -> Option<u32> {
        self.position_of.get(id).map(|position| position.number())
    }

    /// The first container of each concept, by position.
    pub fn containers(&self) -> Vec<Option<u32>> {
        self.containment
            .container
            .iter()
            .map(|(_, container)| container.map(Position::number))
            .collect()
    }

    /// How many relations touch each concept, by position; one from a concept to itself counts once.
    pub fn degrees(&self) -> Vec<u32> {
        self.degrees.iter().map(|(_, &degree)| degree).collect()
    }

    /// The concept the folder lists at `number`.
    pub(crate) fn position_at(&self, number: u32) -> Option<Position> {
        let position = Position::from_index(number as usize);
        (position.index() < self.len()).then_some(position)
    }

    pub(crate) fn concept(&self, position: Position) -> &HeldConcept<'a> {
        &self.concepts[position]
    }

    /// Every concept, in the folder's order.
    pub(crate) fn concepts(&self) -> impl Iterator<Item = (Position, &HeldConcept<'a>)> {
        self.concepts.iter()
    }

    pub(crate) fn relations(&self) -> &[HeldRelation] {
        &self.relations
    }

    /// The number of a project some concept belongs to.
    pub(crate) fn project(&self, name: &str) -> Option<ProjectNumber> {
        self.projects.get(name).copied()
    }

    pub(crate) fn container(&self, concept: Position) -> Option<Position> {
        self.containment.container[concept]
    }

    pub(crate) fn contained(&self, concept: Position) -> &[Position] {
        self.contained.of_concept(concept)
    }
}

fn numbered<'a>(projects: &mut HashMap<&'a str, ProjectNumber>, name: &'a str) -> ProjectNumber {
    let next = u32::try_from(projects.len()).unwrap_or(u32::MAX);
    *projects.entry(name).or_insert(ProjectNumber(next))
}
