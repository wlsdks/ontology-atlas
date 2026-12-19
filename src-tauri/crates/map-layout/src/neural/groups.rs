//! Communities of the graph's own adjacency, for the layout alone and never for the page: concepts
//! that relate closely stand closer.
#![expect(
    clippy::indexing_slicing,
    reason = "a community is named by one of its concepts, and every list is as long as the concepts"
)]

use std::collections::HashMap;

use super::{At, Link};
use crate::concept_graph::ConceptKind;
use crate::seed::by_id;

const LOCAL_PASSES: usize = 24;
const MERGES: usize = 64;
/// The least gain that counts, so rounding alone never moves a concept.
const GAIN: f64 = 1e-9;

/// Each concept's community, numbered from 0 in id order of their first concepts.
///
/// At most 24 local modularity passes (Blondel et al., 2008), each O(V + E), then at most 64 merges
/// of the best pair, each O(links between communities). Concepts are visited in id order and only a
/// positive gain moves one, so one graph always gives one answer.
pub(super) fn coupling_groups(concepts: &[(&str, ConceptKind)], links: &[Link]) -> Vec<usize> {
    let count = concepts.len();
    let adjacent = neighbours(count, links);
    let mut visit: Vec<At> = (0..count).collect();
    visit.sort_by(|&a, &b| by_id(concepts[a].0, concepts[b].0));
    let mut rank = vec![0_usize; count];
    for (position, &at) in visit.iter().enumerate() {
        rank[at] = position;
    }
    let ends: usize = adjacent.iter().map(Vec::len).sum();
    let mut community: Vec<At> = (0..count).collect();
    let mut total: Vec<f64> = adjacent.iter().map(|near| near.len() as f64).collect();
    if ends > 0 {
        let ends = ends as f64;
        move_locally(&adjacent, &visit, &rank, ends, &mut community, &mut total);
        merge_best_pairs(&adjacent, &visit, &rank, ends, &mut community, &mut total);
    }
    connected(&adjacent, &visit, &community)
}

/// Each concept's neighbours, each once: a relation stated twice or both ways pulls no closer.
fn neighbours(count: usize, links: &[Link]) -> Vec<Vec<At>> {
    let mut adjacent: Vec<Vec<At>> = vec![Vec::new(); count];
    for link in links {
        adjacent[link.from].push(link.to);
        adjacent[link.to].push(link.from);
    }
    for near in &mut adjacent {
        near.sort_unstable();
        near.dedup();
    }
    adjacent
}

fn move_locally(
    adjacent: &[Vec<At>],
    visit: &[At],
    rank: &[usize],
    ends: f64,
    community: &mut [At],
    total: &mut [f64],
) {
    let mut weight = vec![0.0_f64; adjacent.len()];
    let mut touched: Vec<At> = Vec::new();
    for _ in 0..LOCAL_PASSES {
        let mut moved = false;
        for &at in visit {
            let degree = adjacent[at].len() as f64;
            if degree == 0.0 {
                continue;
            }
            let previous = community[at];
            touched.clear();
            for &near in &adjacent[at] {
                let group = community[near];
                if weight[group] == 0.0 {
                    touched.push(group);
                }
                weight[group] += 1.0;
            }
            total[previous] -= degree;
            let score = |group: At| weight[group] - degree * total[group] / ends;
            let mut best = previous;
            let mut best_score = score(previous);
            touched.sort_unstable_by_key(|&group| rank[group]);
            for &group in &touched {
                let candidate = score(group);
                if candidate > best_score + GAIN {
                    best = group;
                    best_score = candidate;
                }
            }
            for &group in &touched {
                weight[group] = 0.0;
            }
            community[at] = best;
            total[best] += degree;
            moved |= best != previous;
        }
        if !moved {
            return;
        }
    }
}

/// Joins whole communities by the same gain: single moves can strand a small triangle at the end of
/// a long branch.
fn merge_best_pairs(
    adjacent: &[Vec<At>],
    visit: &[At],
    rank: &[usize],
    ends: f64,
    community: &mut [At],
    total: &mut [f64],
) {
    let mut links: HashMap<At, HashMap<At, f64>> = HashMap::new();
    for &at in visit {
        for &near in &adjacent[at] {
            let (a, b) = (community[at], community[near]);
            if rank[a] < rank[b] {
                *links.entry(a).or_default().entry(b).or_default() += 1.0;
                *links.entry(b).or_default().entry(a).or_default() += 1.0;
            }
        }
    }
    for _ in 0..MERGES {
        let mut best: Option<(f64, At, At)> = None;
        for (&a, row) in &links {
            for (&b, &count) in row {
                if rank[a] >= rank[b] {
                    continue;
                }
                let gain = count - total[a] * total[b] / ends;
                // Of two equal gains the pair first by id wins, whatever order the maps are read in.
                let better = match best {
                    None => gain > GAIN,
                    Some((held, x, y)) => {
                        gain > held || (gain == held && (rank[a], rank[b]) < (rank[x], rank[y]))
                    }
                };
                if better {
                    best = Some((gain, a, b));
                }
            }
        }
        let Some((_, kept, merged)) = best else {
            return;
        };
        for (other, count) in links.remove(&merged).unwrap_or_default() {
            if other == kept {
                continue;
            }
            *links.entry(kept).or_default().entry(other).or_default() += count;
            let row = links.entry(other).or_default();
            row.remove(&merged);
            *row.entry(kept).or_default() += count;
        }
        links.entry(kept).or_default().remove(&merged);
        for group in community.iter_mut().filter(|group| **group == merged) {
            *group = kept;
        }
        total[kept] += total[merged];
        total[merged] = 0.0;
    }
}

/// Splits what a bridge left unconnected: standing together would claim a path that is not there.
fn connected(adjacent: &[Vec<At>], visit: &[At], community: &[At]) -> Vec<usize> {
    let mut group_of = vec![usize::MAX; community.len()];
    let mut groups = 0;
    for &start in visit {
        if group_of[start] != usize::MAX {
            continue;
        }
        group_of[start] = groups;
        let mut open = vec![start];
        while let Some(at) = open.pop() {
            for &near in &adjacent[at] {
                if group_of[near] == usize::MAX && community[near] == community[start] {
                    group_of[near] = groups;
                    open.push(near);
                }
            }
        }
        groups += 1;
    }
    group_of
}

#[cfg(test)]
mod tests;
