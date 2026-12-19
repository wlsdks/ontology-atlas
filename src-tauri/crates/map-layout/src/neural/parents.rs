//! Which concept each one is drawn under, and the domain whose cluster that puts it in.
#![expect(
    clippy::indexing_slicing,
    reason = "every place comes from the list of concepts these lists are as long as"
)]

use super::{At, Link, LinkKind};
use crate::concept_graph::ConceptKind;

/// How far up a concept's parents its domain is looked for.
const MAX_PARENT_HOPS: usize = 8;

/// The domain the chain of first parents reaches from each concept, itself included; `None` above
/// or outside every domain, and on a chain that only circles. O(V).
fn spine_domains(concepts: &[(&str, ConceptKind)], first: &[Option<At>]) -> Vec<Option<At>> {
    #[derive(Clone, Copy, PartialEq)]
    enum Read {
        No,
        OnTheWay,
        Known(Option<At>),
    }
    let mut read = vec![Read::No; concepts.len()];
    let mut way = Vec::new();
    for start in 0..concepts.len() {
        let mut at = start;
        let found = loop {
            match read[at] {
                Read::Known(domain) => break domain,
                Read::OnTheWay => break None,
                Read::No if concepts[at].1 == ConceptKind::Domain => break Some(at),
                Read::No => {}
            }
            read[at] = Read::OnTheWay;
            way.push(at);
            match first[at] {
                Some(parent) => at = parent,
                None => break None,
            }
        };
        read[at] = match read[at] {
            Read::No => Read::Known(found),
            known => known,
        };
        for passed in way.drain(..) {
            read[passed] = Read::Known(found);
        }
    }
    let known = |read| match read {
        Read::Known(domain) => domain,
        _ => None,
    };
    read.into_iter().map(known).collect()
}

/// Each concept's parent: the last one stated that keeps it in the domain its first parent puts it
/// in, else the first. The page resolves the same parents for the map it draws
/// (`ui/world/assembly/contains-parents.ts`). O(V + E).
pub(super) fn drawn_parents(concepts: &[(&str, ConceptKind)], links: &[Link]) -> Vec<Option<At>> {
    let mut first = vec![None; concepts.len()];
    let mut last = vec![None; concepts.len()];
    for link in links.iter().filter(|l| l.kind == LinkKind::Contains) {
        first[link.to].get_or_insert(link.from);
        last[link.to] = Some(link.from);
    }
    let spine = spine_domains(concepts, &first);
    let parent = |(held, (&first, &last)): (At, (&Option<At>, &Option<At>))| match last {
        Some(last) if spine[last] == spine[held] => Some(last),
        _ => first,
    };
    first.iter().zip(&last).enumerate().map(parent).collect()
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
