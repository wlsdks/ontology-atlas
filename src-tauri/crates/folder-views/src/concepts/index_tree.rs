//! The map's index: concepts under their first container, siblings by kind and then by the name a
//! row shows. Notes about concepts are not rows, and what is contained in a circle is cut free at
//! the relation the folder lists first.

use super::graph::{ConceptGraph, Contained, Containment};
use super::kinds::ConceptKind;
use super::positions::{ByPosition, Position};
use crate::name_order::NameOrder;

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
    Under(Position),
}

#[derive(Debug, Default)]
pub struct IndexTree {
    places: ByPosition<Place>,
    roots: Vec<Position>,
    children: ByPosition<Vec<Position>>,
}

impl IndexTree {
    /// O(concepts + relations), and one sort of each list of siblings.
    pub fn new(graph: &ConceptGraph<'_>, names: NameOrder) -> Self {
        let containment = graph.first_containers(ConceptKind::is_in_index);
        let places = places(graph, &containment);
        let mut roots: Vec<Position> = places
            .iter()
            .filter(|(_, place)| **place == Place::Root)
            .map(|(concept, _)| concept)
            .collect();
        let mut children = ByPosition::filled(graph.len(), Vec::new());
        for &child in &containment.placed {
            if let Place::Under(container) = places[child] {
                children[container].push(child);
            }
        }
        // Siblings whose names are the same to the reader keep the order they are in: the folder's
        // for the top, and below it that of the relations that place them.
        for siblings in std::iter::once(&mut roots).chain(children.values_mut()) {
            names.sort_between(
                siblings,
                |concept| graph.concept(concept).kind,
                |concept| graph.concept(concept).name,
                |_| (),
            );
        }
        Self {
            places,
            roots,
            children,
        }
    }

    /// Every row, each container before what it holds. O(rows).
    pub fn rows(&self) -> Vec<IndexRow> {
        let mut rows = Vec::with_capacity(self.places.len());
        let mut pending: Vec<(Position, u32)> = self
            .roots
            .iter()
            .rev()
            .map(|&concept| (concept, 0))
            .collect();
        while let Some((concept, depth)) = pending.pop() {
            rows.push(IndexRow {
                concept: concept.number(),
                depth,
            });
            let children = self.children[concept].iter().rev();
            pending.extend(children.map(|&child| (child, depth + 1)));
        }
        rows
    }

    pub(crate) fn lists(&self, concept: Position) -> bool {
        self.places[concept] != Place::Outside
    }

    pub(crate) fn children(&self, concept: Position) -> &[Position] {
        &self.children[concept]
    }
}

/// Where every concept goes. O(concepts).
fn places(graph: &ConceptGraph<'_>, containment: &Containment) -> ByPosition<Place> {
    let mut places: ByPosition<Place> = graph
        .concepts()
        .map(|(position, concept)| {
            if !concept.kind.is_in_index() {
                return Place::Outside;
            }
            containment.container[position].map_or(Place::Root, Place::Under)
        })
        .collect();
    let mut reached = reaches_the_top(&places);
    if places
        .iter()
        .all(|(concept, place)| reached[concept] || *place == Place::Outside)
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
        while let Some(concept) = pending.pop() {
            if !std::mem::replace(&mut reached[concept], true) {
                pending.extend(contained.of_concept(concept));
            }
        }
    }
    places
}

/// Whether going from container to container ends at a root, not in a circle.
fn reaches_the_top(places: &ByPosition<Place>) -> ByPosition<bool> {
    let mut reached = ByPosition::filled(places.len(), false);
    let mut seen = ByPosition::filled(places.len(), false);
    let mut path = Vec::new();
    for (start, _) in places.iter() {
        let mut current = start;
        let top = loop {
            if std::mem::replace(&mut seen[current], true) {
                break reached[current];
            }
            path.push(current);
            match places[current] {
                Place::Under(container) => current = container,
                Place::Root => break true,
                Place::Outside => break false,
            }
        };
        for concept in path.drain(..) {
            reached[concept] = top;
        }
    }
    reached
}
