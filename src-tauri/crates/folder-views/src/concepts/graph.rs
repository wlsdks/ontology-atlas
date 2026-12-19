//! The folder's concepts and relations as numbers: every list of this module walks them instead of
//! looking names up again.

use std::collections::HashMap;
use std::sync::Arc;

use super::kinds::{ConceptKind, RelationKind};
use super::slots::{BySlot, Slot};
use crate::splice::{self, Splice};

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
/// concept has counts in no list until that concept arrives.
#[derive(Debug, Clone, Copy)]
pub struct Relation<'a> {
    pub from: &'a str,
    pub to: &'a str,
    pub kind: RelationKind,
}

#[derive(Debug)]
pub(crate) struct HeldConcept {
    pub(crate) id: Arc<str>,
    pub(crate) name: Box<str>,
    pub(crate) kind: ConceptKind,
    pub(crate) projects: Box<[Box<str>]>,
    /// Its place in the folder's list; `None` for a name only relations use.
    pub(crate) position: Option<u32>,
    /// The concept itself and every relation end that names it; at zero the slot is free.
    uses: u32,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct HeldRelation {
    pub(crate) from: Slot,
    pub(crate) to: Slot,
    pub(crate) kind: RelationKind,
    /// Never given twice, so a relation that was replaced is told from one that only moved.
    pub(crate) serial: u64,
}

impl HeldRelation {
    /// The container and what it holds.
    fn containment(&self) -> Option<(Slot, Slot)> {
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
    /// The container, and the serial of the relation that says so.
    pub(crate) container: BySlot<Option<(Slot, u64)>>,
    /// Contained concepts in the order of the relations that place them.
    pub(crate) placed: Vec<Slot>,
}

/// What each concept contains, in the order of the relations that place it.
#[derive(Debug, Default)]
pub(crate) struct Contained {
    ends: BySlot<u32>,
    list: Vec<Slot>,
}

impl Contained {
    pub(crate) fn of(containment: &Containment) -> Self {
        let count = containment.container.len();
        let mut starts: BySlot<u32> = BySlot::filled(count, 0);
        for &child in &containment.placed {
            if let Some((parent, _)) = containment.container[child] {
                starts[parent] += 1;
            }
        }
        let mut total = 0;
        for index in 0..count {
            let start = &mut starts[Slot::from_index(index)];
            total += std::mem::replace(start, total);
        }
        let mut list = containment.placed.clone();
        for &child in &containment.placed {
            if let Some((parent, _)) = containment.container[child] {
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

    pub(crate) fn of_concept(&self, slot: Slot) -> &[Slot] {
        let start = match slot.index() {
            0 => 0,
            index => self.ends[Slot::from_index(index - 1)],
        };
        self.list
            .get(start as usize..self.ends[slot] as usize)
            .unwrap_or_default()
    }
}

/// The folder's concepts and relations, held between changes. A change costs O(changed) name
/// lookups and one pass over the folder's numbers.
#[derive(Debug, Default)]
pub struct ConceptGraph {
    slots: HashMap<Arc<str>, Slot>,
    held: BySlot<HeldConcept>,
    free: Vec<Slot>,
    concepts: Vec<Slot>,
    relations: Vec<HeldRelation>,
    next_serial: u64,
    /// Containment among all concepts, notes included: what censuses and the nearest domain read.
    containment: Containment,
    contained: Contained,
}

/// The concepts one change replaced, added or removed, for the lists that follow it.
#[derive(Debug, Default)]
pub struct ConceptsTouched(pub(crate) Vec<Slot>);

impl ConceptGraph {
    pub fn new<'a, Text: AsRef<str> + 'a>(
        concepts: impl IntoIterator<Item = Concept<'a, Text>>,
        relations: impl IntoIterator<Item = Relation<'a>>,
    ) -> Self {
        let mut graph = Self::default();
        graph.update(
            vec![Splice {
                position: 0,
                removed: 0,
                rows: concepts.into_iter().collect(),
            }],
            vec![Splice {
                position: 0,
                removed: 0,
                rows: relations.into_iter().collect(),
            }],
        );
        graph
    }

    /// Follows a change of the folder's two lists.
    pub fn update<Text: AsRef<str>>(
        &mut self,
        concepts: Vec<Splice<Concept<'_, Text>>>,
        relations: Vec<Splice<Relation<'_>>>,
    ) -> ConceptsTouched {
        let mut touched = Vec::new();
        let concepts = concepts
            .into_iter()
            .map(|splice| {
                splice.map(|concept| {
                    let slot = self.hold(concept.id);
                    let held = &mut self.held[slot];
                    held.kind = concept.kind;
                    held.name = concept.name.into();
                    held.projects = concept
                        .projects
                        .iter()
                        .map(|id| id.as_ref().into())
                        .collect();
                    touched.push(slot);
                    slot
                })
            })
            .collect();
        let relations = relations
            .into_iter()
            .map(|splice| {
                splice.map(|relation| {
                    self.next_serial += 1;
                    HeldRelation {
                        from: self.hold(relation.from),
                        to: self.hold(relation.to),
                        kind: relation.kind,
                        serial: self.next_serial,
                    }
                })
            })
            .collect();
        let gone = splice::apply(&mut self.concepts, concepts);
        for &slot in &gone {
            self.held[slot].position = None;
            touched.push(slot);
        }
        for (&slot, position) in self.concepts.iter().zip(0..) {
            self.held[slot].position = Some(position);
        }
        for relation in splice::apply(&mut self.relations, relations) {
            self.release(relation.from);
            self.release(relation.to);
        }
        for slot in gone {
            self.release(slot);
        }
        self.containment = self.first_containers(|_| true);
        self.contained = Contained::of(&self.containment);
        ConceptsTouched(touched)
    }

    fn hold(&mut self, id: &str) -> Slot {
        if let Some(&slot) = self.slots.get(id) {
            self.held[slot].uses += 1;
            return slot;
        }
        let id: Arc<str> = id.into();
        let concept = HeldConcept {
            id: Arc::clone(&id),
            name: "".into(),
            kind: ConceptKind::Other,
            projects: Box::default(),
            position: None,
            uses: 1,
        };
        let slot = match self.free.pop() {
            Some(slot) => {
                self.held[slot] = concept;
                slot
            }
            None => self.held.push(concept),
        };
        self.slots.insert(id, slot);
        slot
    }

    fn release(&mut self, slot: Slot) {
        let held = &mut self.held[slot];
        held.uses -= 1;
        if held.uses == 0 {
            self.slots.remove(&held.id);
            self.free.push(slot);
        }
    }

    /// The first container of each concept, among the kinds `takes_part` lets in. O(relations).
    pub(crate) fn first_containers(&self, takes_part: impl Fn(ConceptKind) -> bool) -> Containment {
        let listed = |slot: Slot| {
            let held = &self.held[slot];
            held.position.is_some() && takes_part(held.kind)
        };
        let mut container = BySlot::filled(self.held.len(), None);
        let mut placed = Vec::new();
        for relation in &self.relations {
            let Some((parent, child)) = relation.containment() else {
                continue;
            };
            if parent != child && container[child].is_none() && listed(parent) && listed(child) {
                container[child] = Some((parent, relation.serial));
                placed.push(child);
            }
        }
        Containment { container, placed }
    }

    pub fn len(&self) -> usize {
        self.concepts.len()
    }

    pub fn is_empty(&self) -> bool {
        self.concepts.is_empty()
    }

    /// Where the folder lists the concept `id`.
    pub fn position_of(&self, id: &str) -> Option<u32> {
        self.slots
            .get(id)
            .and_then(|&slot| self.held[slot].position)
    }

    /// The first container of each concept, by position.
    pub fn containers(&self) -> Vec<Option<u32>> {
        self.concepts
            .iter()
            .map(|&slot| {
                self.container(slot)
                    .and_then(|parent| self.position(parent))
            })
            .collect()
    }

    pub(crate) fn slot_at(&self, position: u32) -> Option<Slot> {
        self.concepts.get(position as usize).copied()
    }

    pub(crate) fn concept(&self, slot: Slot) -> &HeldConcept {
        &self.held[slot]
    }

    pub(crate) fn position(&self, slot: Slot) -> Option<u32> {
        self.held[slot].position
    }

    pub(crate) fn slot_count(&self) -> usize {
        self.held.len()
    }

    /// Every listed concept, in the folder's order.
    pub(crate) fn concepts(&self) -> &[Slot] {
        &self.concepts
    }

    pub(crate) fn relations(&self) -> &[HeldRelation] {
        &self.relations
    }

    pub(crate) fn container(&self, slot: Slot) -> Option<Slot> {
        self.containment.container[slot].map(|(parent, _)| parent)
    }

    pub(crate) fn contained(&self, slot: Slot) -> &[Slot] {
        self.contained.of_concept(slot)
    }
}
