//! The held concepts by place, with the relations a walk follows as runs of places: one walk
//! compares numbers and writes an id only into its answer.

use std::collections::HashMap;
use std::sync::Arc;

use open_folder::{ConceptRow, RelationRow};

/// The place of each concept id. O(concepts).
pub(super) fn places_of(concepts: &[Arc<ConceptRow>]) -> HashMap<&str, u32> {
    concepts
        .iter()
        .zip(0..)
        .map(|(concept, place)| (&*concept.id, place))
        .collect()
}

/// One step of a walk: the concept it leads to and the relation it takes, by place.
#[derive(Debug, Clone, Copy)]
pub(super) struct Step {
    pub to: u32,
    pub relation: u32,
}

/// The steps out of each concept, every concept's run in one list.
pub(super) struct Steps {
    ends: Vec<u32>,
    list: Vec<Step>,
}

impl Steps {
    /// From `(from, step)` pairs, each run in the order of the pairs.
    pub(super) fn of(concepts: usize, pairs: &[(u32, Step)]) -> Self {
        let mut starts = vec![0_u32; concepts];
        for (from, _) in pairs {
            if let Some(count) = starts.get_mut(*from as usize) {
                *count += 1;
            }
        }
        let mut total = 0;
        for start in &mut starts {
            total += std::mem::replace(start, total);
        }
        let mut list = vec![Step { to: 0, relation: 0 }; pairs.len()];
        for (from, step) in pairs {
            if let Some(next) = starts.get_mut(*from as usize) {
                if let Some(slot) = list.get_mut(*next as usize) {
                    *slot = *step;
                }
                *next += 1;
            }
        }
        // Each start has moved to its end, which is the start of the next.
        Self { ends: starts, list }
    }

    pub(super) fn from(&self, place: u32) -> &[Step] {
        let at = place as usize;
        let start = match at.checked_sub(1) {
            Some(before) => self.ends.get(before).copied().unwrap_or(0),
            None => 0,
        };
        let end = self.ends.get(at).copied().unwrap_or(start);
        self.list
            .get(start as usize..end as usize)
            .unwrap_or_default()
    }

    /// Every concept a walk along these steps meets, with the fewest steps to each: breadth first
    /// from `start`, which is not listed, and no further than `depth`. O(what it meets).
    pub(super) fn reached(&self, concepts: usize, start: u32, depth: usize) -> Vec<Vec<u32>> {
        let mut seen = vec![false; concepts];
        if let Some(slot) = seen.get_mut(start as usize) {
            *slot = true;
        }
        let mut layers: Vec<Vec<u32>> = Vec::new();
        let mut frontier = vec![start];
        while layers.len() < depth {
            let mut next = Vec::new();
            for place in frontier {
                for step in self.from(place) {
                    if let Some(slot) = seen.get_mut(step.to as usize)
                        && !*slot
                    {
                        *slot = true;
                        next.push(step.to);
                    }
                }
            }
            if next.is_empty() {
                break;
            }
            layers.push(next.clone());
            frontier = next;
        }
        layers
    }
}

/// Which way a walk follows a relation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Way {
    Along,
    Against,
    Both,
}

/// The steps the relations `follows` allows give, a relation of a concept to itself left out.
/// O(relations).
pub(super) fn steps(
    concepts: usize,
    places: &HashMap<&str, u32>,
    relations: &[Arc<RelationRow>],
    way: Way,
    follows: impl Fn(&RelationRow, u32, u32) -> bool,
) -> Steps {
    let mut pairs = Vec::new();
    for (relation, number) in relations.iter().zip(0..) {
        let (Some(&from), Some(&to)) = (places.get(&*relation.from), places.get(&*relation.to))
        else {
            continue;
        };
        if from == to || !follows(relation, from, to) {
            continue;
        }
        if way != Way::Against {
            pairs.push((
                from,
                Step {
                    to,
                    relation: number,
                },
            ));
        }
        if way != Way::Along {
            pairs.push((
                to,
                Step {
                    to: from,
                    relation: number,
                },
            ));
        }
    }
    Steps::of(concepts, &pairs)
}
