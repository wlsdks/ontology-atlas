//! The map's index: concepts under their first container, siblings by kind and then by the name a
//! row shows. Notes about concepts are not rows, and what is contained in a circle is cut free at
//! the relation the folder lists first.

use std::cmp::Ordering;

use super::graph::{ConceptGraph, ConceptsTouched, Contained, Containment};
use super::kinds::ConceptKind;
use super::slots::{BySlot, Slot};
use crate::name_order::{NameOrder, place_all};

/// A row of the index as it is drawn from top to bottom.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IndexRow {
    pub concept: u32,
    pub depth: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Place {
    /// Not a row.
    Outside,
    Root,
    /// Under a concept, by the relation with this serial.
    Under(Slot, u64),
}

#[derive(Debug, Default)]
pub struct IndexTree {
    places: BySlot<Place>,
    roots: Vec<Slot>,
    children: BySlot<Vec<Slot>>,
}

/// A list of siblings, named by the concept above it.
type Siblings = Option<Slot>;

impl IndexTree {
    /// O(concepts + relations), and one sort of each list of siblings.
    pub fn new(graph: &ConceptGraph, names: NameOrder) -> Self {
        let mut tree = Self::default();
        tree.update(graph, names, &ConceptsTouched::default());
        tree
    }

    /// Follows the change `graph` was just given and answers the containers whose rows may differ,
    /// `None` for the top. One pass over the folder's numbers; only rows that moved, or whose
    /// concept was replaced, are put in order again.
    pub fn update(
        &mut self,
        graph: &ConceptGraph,
        names: NameOrder,
        touched: &ConceptsTouched,
    ) -> Vec<Option<u32>> {
        let containment = graph.first_containers(ConceptKind::is_in_index);
        let places = places(graph, &containment);
        self.places.grow_to(graph.slot_count(), Place::Outside);
        self.children.grow_to(graph.slot_count(), Vec::new());
        let mut moved = BySlot::filled(graph.slot_count(), false);
        for &slot in &touched.0 {
            moved[slot] = true;
        }
        let mut arrivals: Vec<(Siblings, Slot)> = Vec::new();
        let mut changed: Vec<Siblings> = Vec::new();
        for (slot, &place) in places.iter() {
            let held = self.places[slot];
            if held == place && !moved[slot] {
                continue;
            }
            moved[slot] = true;
            changed.extend(siblings_of(held));
            if let Some(siblings) = siblings_of(place) {
                changed.push(siblings);
                arrivals.push((siblings, slot));
            }
        }
        let by_list = |siblings: &Siblings| siblings.map_or(0, |slot| slot.index() + 1);
        changed.sort_unstable_by_key(by_list);
        changed.dedup();
        for &siblings in &changed {
            self.list_mut(siblings).retain(|&slot| !moved[slot]);
        }

        // Where two siblings' names are the same to the reader: the folder's order for the top, the
        // order of the relations that place them below it.
        let mut rank_of: BySlot<u32> = BySlot::filled(graph.slot_count(), 0);
        for (&slot, rank) in containment.placed.iter().zip(0..) {
            rank_of[slot] = rank;
        }
        arrivals.sort_by_key(|(siblings, _)| by_list(siblings));
        for arriving in arrivals.chunk_by(|(left, _), (right, _)| left == right) {
            let Some(&(siblings, _)) = arriving.first() else {
                continue;
            };
            let before = |slot: Slot| graph.concept(slot).kind;
            let name = |slot: Slot| &*graph.concept(slot).name;
            let after = |slot: Slot| match siblings {
                None => graph.position(slot).unwrap_or_default(),
                Some(_) => rank_of[slot],
            };
            let compare = |&left: &Slot, &right: &Slot| -> Ordering {
                before(left)
                    .cmp(&before(right))
                    .then_with(|| names.compare(name(left), name(right)))
                    .then_with(|| after(left).cmp(&after(right)))
            };
            let arriving = arriving.iter().map(|&(_, slot)| slot).collect();
            place_all(self.list_mut(siblings), arriving, compare, |list| {
                names.sort_between(list, before, name, after);
            });
        }
        self.places = places;
        changed
            .into_iter()
            .filter_map(|siblings| match siblings {
                None => Some(None),
                // A container that left the folder took its list with it.
                Some(slot) => graph.position(slot).map(Some),
            })
            .collect()
    }

    fn list_mut(&mut self, siblings: Siblings) -> &mut Vec<Slot> {
        match siblings {
            None => &mut self.roots,
            Some(slot) => &mut self.children[slot],
        }
    }

    /// Every row, each container before what it holds. O(rows).
    pub fn rows(&self, graph: &ConceptGraph) -> Vec<IndexRow> {
        let mut rows = Vec::with_capacity(graph.len());
        let mut pending: Vec<(Slot, u32)> =
            self.roots.iter().rev().map(|&slot| (slot, 0)).collect();
        while let Some((slot, depth)) = pending.pop() {
            rows.extend(
                graph
                    .position(slot)
                    .map(|concept| IndexRow { concept, depth }),
            );
            let children = self.children[slot].iter().rev();
            pending.extend(children.map(|&child| (child, depth + 1)));
        }
        rows
    }

    /// The rows under a container in their order, or the top ones: what a screen needs again of a
    /// list [`Self::update`] names.
    pub fn rows_under(&self, graph: &ConceptGraph, container: Option<u32>) -> Vec<u32> {
        let list = match container {
            None => Some(&self.roots),
            Some(concept) => graph.slot_at(concept).map(|slot| &self.children[slot]),
        };
        let list = list.into_iter().flatten();
        list.filter_map(|&slot| graph.position(slot)).collect()
    }

    pub(crate) fn lists(&self, slot: Slot) -> bool {
        self.places[slot] != Place::Outside
    }

    pub(crate) fn children(&self, slot: Slot) -> &[Slot] {
        &self.children[slot]
    }
}

fn siblings_of(place: Place) -> Option<Siblings> {
    match place {
        Place::Outside => None,
        Place::Root => Some(None),
        Place::Under(container, _) => Some(Some(container)),
    }
}

/// Where every concept goes. O(concepts).
fn places(graph: &ConceptGraph, containment: &Containment) -> BySlot<Place> {
    let mut places = BySlot::filled(graph.slot_count(), Place::Outside);
    for &slot in graph.concepts() {
        if graph.concept(slot).kind.is_in_index() {
            places[slot] = match containment.container[slot] {
                Some((container, serial)) => Place::Under(container, serial),
                None => Place::Root,
            };
        }
    }
    let mut reached = reaches_the_top(graph, &places);
    if graph
        .concepts()
        .iter()
        .all(|&slot| reached[slot] || places[slot] == Place::Outside)
    {
        return places;
    }
    let contained = Contained::of(containment);
    for &start in &containment.placed {
        if reached[start] {
            continue;
        }
        places[start] = Place::Root;
        let mut pending = vec![start];
        while let Some(slot) = pending.pop() {
            if !std::mem::replace(&mut reached[slot], true) {
                pending.extend(contained.of_concept(slot));
            }
        }
    }
    places
}

/// Whether going from container to container ends at a root, not in a circle.
fn reaches_the_top(graph: &ConceptGraph, places: &BySlot<Place>) -> BySlot<bool> {
    let mut reached = BySlot::filled(graph.slot_count(), false);
    let mut seen = BySlot::filled(graph.slot_count(), false);
    let mut path = Vec::new();
    for &start in graph.concepts() {
        let mut current = start;
        let top = loop {
            if std::mem::replace(&mut seen[current], true) {
                break reached[current];
            }
            path.push(current);
            match places[current] {
                Place::Under(container, _) => current = container,
                Place::Root => break true,
                Place::Outside => break false,
            }
        };
        for slot in path.drain(..) {
            reached[slot] = top;
        }
    }
    reached
}
