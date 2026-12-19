//! Which concept each one is drawn under, and the domain whose cluster that puts it in.
#![expect(
    clippy::indexing_slicing,
    reason = "every place comes from the list of concepts these lists are as long as"
)]

use super::{At, Link, LinkKind};
use crate::concept_graph::ConceptKind;

/// How far up a concept's parents its domain is looked for.
const MAX_PARENT_HOPS: usize = 8;

/// Each concept's parent: the one that holds it. O(V + E).
pub(super) fn drawn_parents(concepts: &[(&str, ConceptKind)], links: &[Link]) -> Vec<Option<At>> {
    let mut parents = vec![None; concepts.len()];
    for link in links.iter().filter(|l| l.kind == LinkKind::Contains) {
        parents[link.to].get_or_insert(link.from);
    }
    parents
}

/// The domain whose cluster holds each concept; a domain holds itself. O(V · parent depth).
pub(super) fn cluster_domains(
    concepts: &[(&str, ConceptKind)],
    parents: &[Option<At>],
) -> Vec<Option<At>> {
    let up = |at: At| std::iter::successors(Some(at), |&at| parents[at]).take(MAX_PARENT_HOPS);
    (0..concepts.len())
        .map(|at| up(at).find(|&above| concepts[above].1 == ConceptKind::Domain))
        .collect()
}
