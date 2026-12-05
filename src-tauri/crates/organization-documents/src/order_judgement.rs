//! The judge's rules on the order of work that need more than one document
//! (`docs/specs/2026-12-05-organization-flow.md`, "Rules the judge and the readers apply"): a
//! work's `part_of` that closes a ring, a `then` whose two ends are not of one process, and a
//! `then` between a process and one of its own steps. Each
//! finding is a problem on its claim, which is then left out like any claim with a problem.
//!
//! Only claims no person ruled out count, and every kept `part_of` counts whatever its dates: the
//! judge has no `today`. A ring is judged first, so a `part_of` on a ring makes no process for the
//! `then` rule.

use std::collections::{HashMap, HashSet};

use crate::document_judgement::{Claim, Problem};
use crate::shape::{PART_OF, THEN};

/// One work document's kept claims, as the judge left them.
pub(crate) struct WorkClaims<'a> {
    pub(crate) slug: &'a str,
    pub(crate) claims: &'a [Claim],
}

/// A problem on one claim: the document's place in the list given, the claim's `index` in its
/// file, and the problem.
pub(crate) struct OrderProblem {
    pub(crate) document: usize,
    pub(crate) claim: usize,
    pub(crate) problem: Problem,
}

fn location(slug: &str, claim: &Claim) -> String {
    format!("{slug} claim {}", claim.index + 1)
}

/// The problems of the order of `works`, every work document of the folder. Two passes over the
/// claims and one strongly connected components pass over the `part_of` links: linear in the
/// documents and claims, with one hash look per link; a `then` compares two sets of processes,
/// which are one answer each unless accounts differ.
pub(crate) fn order_problems(works: &[WorkClaims<'_>]) -> Vec<OrderProblem> {
    let at: HashMap<&str, usize> = works
        .iter()
        .enumerate()
        .map(|(position, work)| (work.slug, position))
        .collect();
    let counted = |claim: &&Claim, says: &str| claim.says == says && claim.ruled_out.is_none();
    let place = &at;
    // (from, claim, to) for every counted part_of between two work documents.
    let part_of: Vec<(usize, &Claim, usize)> = works
        .iter()
        .enumerate()
        .flat_map(|(from, work)| {
            work.claims
                .iter()
                .filter(|claim| counted(claim, PART_OF))
                .filter_map(move |claim| Some((from, claim, *place.get(claim.answer.as_str())?)))
                .collect::<Vec<_>>()
        })
        .collect();
    let mut edges: Vec<Vec<usize>> = vec![Vec::new(); works.len()];
    for (from, _, to) in &part_of {
        if let Some(out) = edges.get_mut(*from) {
            out.push(*to);
        }
    }
    let component = components(&edges);
    let mut problems = Vec::new();
    let mut processes: Vec<HashSet<usize>> = vec![HashSet::new(); works.len()];
    for (from, claim, to) in part_of {
        let (Some(slug), Some(target)) = (works.get(from), works.get(to)) else {
            continue;
        };
        if component.get(from) == component.get(to) {
            problems.push(OrderProblem {
                document: from,
                claim: claim.index,
                problem: Problem::new(
                    location(slug.slug, claim),
                    "part-of-ring",
                    format!(
                        "{} is already inside {}, so this part_of closes a ring",
                        target.slug, slug.slug
                    ),
                ),
            });
        } else if let Some(held) = processes.get_mut(from) {
            held.insert(to);
        }
    }
    let empty = HashSet::new();
    let processes_of = |work: usize| processes.get(work).unwrap_or(&empty);
    for (from, work) in works.iter().enumerate() {
        for claim in work.claims.iter().filter(|claim| counted(claim, THEN)) {
            let Some(&to) = at.get(claim.answer.as_str()) else {
                continue;
            };
            // A process is not a step of its own flow: a `then` between it and one of its steps
            // says nothing about the order of the steps.
            if processes_of(from).contains(&to) || processes_of(to).contains(&from) {
                problems.push(OrderProblem {
                    document: from,
                    claim: claim.index,
                    problem: Problem::new(
                        location(work.slug, claim),
                        "then-with-own-process",
                        format!(
                            "{} and {} are a process and one of its steps: a then joins two steps",
                            work.slug, claim.answer
                        ),
                    ),
                });
                continue;
            }
            let one_process = processes_of(from)
                .intersection(processes_of(to))
                .next()
                .is_some();
            if !one_process {
                problems.push(OrderProblem {
                    document: from,
                    claim: claim.index,
                    problem: Problem::new(
                        location(work.slug, claim),
                        "then-across-processes",
                        format!(
                            "{} and {} are not steps of one process: both are part_of the same work",
                            work.slug, claim.answer
                        ),
                    ),
                });
            }
        }
    }
    problems
}

/// Each node's strongly connected component, numbered from 0, by Kosaraju's two passes with
/// explicit stacks, so a long chain cannot overflow the call stack. Linear in nodes and edges.
fn components(edges: &[Vec<usize>]) -> Vec<usize> {
    let count = edges.len();
    let mut visited = vec![false; count];
    let mut finished = Vec::with_capacity(count);
    for start in 0..count {
        if visited.get(start) != Some(&false) {
            continue;
        }
        if let Some(seen) = visited.get_mut(start) {
            *seen = true;
        }
        let mut stack: Vec<(usize, usize)> = vec![(start, 0)];
        while let Some(&(node, next)) = stack.last() {
            match edges.get(node).and_then(|out| out.get(next)).copied() {
                Some(to) => {
                    if let Some(top) = stack.last_mut() {
                        top.1 += 1;
                    }
                    if let Some(seen) = visited.get_mut(to).filter(|seen| !**seen) {
                        *seen = true;
                        stack.push((to, 0));
                    }
                }
                None => {
                    finished.push(node);
                    stack.pop();
                }
            }
        }
    }
    let mut reverse: Vec<Vec<usize>> = vec![Vec::new(); count];
    for (from, out) in edges.iter().enumerate() {
        for to in out {
            if let Some(back) = reverse.get_mut(*to) {
                back.push(from);
            }
        }
    }
    let unset = usize::MAX;
    let mut component = vec![unset; count];
    let mut next_component = 0;
    for start in finished.into_iter().rev() {
        if component.get(start) != Some(&unset) {
            continue;
        }
        if let Some(slot) = component.get_mut(start) {
            *slot = next_component;
        }
        let mut stack = vec![start];
        while let Some(node) = stack.pop() {
            for from in reverse.get(node).into_iter().flatten() {
                if let Some(slot) = component.get_mut(*from).filter(|slot| **slot == unset) {
                    *slot = next_component;
                    stack.push(*from);
                }
            }
        }
        next_component += 1;
    }
    component
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::collections::BTreeSet;

    use crate::folder_read::{judge_folder, FolderRead};
    use crate::organization_document::OrganizationDocument;
    use crate::source_text::SourceText;

    fn link(says: &str, to: &str) -> String {
        format!(
            "  - says: {says}\n    to: organization/work/{to}\n    basis: written\n    when: 2025-06-01\n    source: sources/manual.md\n    quote: \"{says} {to}\"\n"
        )
    }

    /// The folder of work documents given as (name, claims), every source unreadable here.
    fn folder(works: &[(&str, Vec<String>)]) -> FolderRead {
        let read = works
            .iter()
            .map(|(name, claims)| {
                let listed = if claims.is_empty() {
                    "claims: []\n".to_string()
                } else {
                    format!("claims:\n{}", claims.concat())
                };
                let text = format!(
                    "---\ntype: work\ntitle: {name}\nsummary: S.\n{listed}---\n\n## Summary\n\n## Open questions\n\n## My reading\n"
                );
                (
                    format!("organization/work/{name}"),
                    OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
                )
            })
            .collect();
        judge_folder(
            read,
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            BTreeSet::new(),
        )
    }

    /// Each problem as `<document name> <code>`, and each document's kept `says`, in order.
    fn found(folder: &FolderRead) -> (Vec<String>, Vec<(String, Vec<String>)>) {
        let problems = folder
            .documents
            .iter()
            .flat_map(|read| {
                let name = read.slug.rsplit('/').next().unwrap_or_default().to_string();
                read.judgement
                    .problems
                    .iter()
                    .map(move |problem| format!("{name} {}", problem.code))
            })
            .collect();
        let kept = folder
            .documents
            .iter()
            .map(|read| {
                (
                    read.slug.rsplit('/').next().unwrap_or_default().to_string(),
                    read.judgement
                        .claims
                        .iter()
                        .map(|claim| {
                            format!(
                                "{} {}",
                                claim.says,
                                claim.answer.rsplit('/').next().unwrap_or_default()
                            )
                        })
                        .collect(),
                )
            })
            .collect();
        (problems, kept)
    }

    #[test]
    fn a_then_across_two_processes_is_left_out_and_its_document_keeps_the_rest() {
        let (problems, kept) = found(&folder(&[
            ("claims", vec![]),
            ("sales", vec![]),
            (
                "check",
                vec![link("part_of", "claims"), link("then", "offer")],
            ),
            ("offer", vec![link("part_of", "sales")]),
            ("loose", vec![link("then", "check")]),
        ]));
        assert_eq!(
            problems,
            ["check then-across-processes", "loose then-across-processes"]
        );
        let check = kept.iter().find(|(name, _)| name == "check").unwrap();
        assert_eq!(check.1, ["part_of claims"]);
    }

    #[test]
    fn a_part_of_ring_is_left_out_on_every_claim_of_it_and_a_chain_beside_it_is_kept() {
        let (problems, kept) = found(&folder(&[
            ("a", vec![link("part_of", "b")]),
            ("b", vec![link("part_of", "c")]),
            ("c", vec![link("part_of", "a")]),
            ("d", vec![link("part_of", "a")]),
            ("e", vec![link("part_of", "d"), link("then", "d")]),
        ]));
        assert_eq!(
            problems,
            [
                "a part-of-ring",
                "b part-of-ring",
                "c part-of-ring",
                "e then-with-own-process"
            ]
        );
        assert_eq!(kept[3].1, ["part_of a"]);
        assert_eq!(kept[4].1, ["part_of d"]);
    }

    #[test]
    fn a_then_between_a_process_and_its_own_step_is_set_aside_either_way() {
        let (problems, kept) = found(&folder(&[
            ("claims", vec![link("then", "check")]),
            (
                "check",
                vec![link("part_of", "claims"), link("then", "pay")],
            ),
            (
                "pay",
                vec![link("part_of", "claims"), link("then", "claims")],
            ),
        ]));
        assert_eq!(
            problems,
            ["claims then-with-own-process", "pay then-with-own-process"]
        );
        // In slug order: the neighbour between two steps of the process is kept.
        assert_eq!(kept[0].1, ["part_of claims", "then pay"]);
        assert_eq!(kept[1].1, Vec::<String>::new());
        assert_eq!(kept[2].1, ["part_of claims"]);
    }

    #[test]
    fn a_ruled_out_part_of_makes_no_process_for_a_then() {
        let ruled = link("part_of", "claims")
            .replace("    source:", "    ruled_out: 2026-11-21\n    source:");
        let (problems, _) = found(&folder(&[
            ("claims", vec![]),
            (
                "check",
                vec![link("part_of", "claims"), link("then", "pay")],
            ),
            ("pay", vec![ruled]),
        ]));
        assert_eq!(problems, ["check then-across-processes"]);
    }

    #[test]
    fn a_ring_of_any_length_is_one_component_and_a_chain_is_one_each() {
        let ring = components(&[vec![1], vec![2], vec![0], vec![0]]);
        assert_eq!(ring[0], ring[1]);
        assert_eq!(ring[1], ring[2]);
        assert_ne!(ring[3], ring[0]);
        let chain_length = 100_000;
        let chain: Vec<Vec<usize>> = (0..chain_length)
            .map(|at| {
                if at + 1 < chain_length {
                    vec![at + 1]
                } else {
                    vec![]
                }
            })
            .collect();
        let found: HashSet<usize> = components(&chain).into_iter().collect();
        assert_eq!(found.len(), chain_length);
    }
}
