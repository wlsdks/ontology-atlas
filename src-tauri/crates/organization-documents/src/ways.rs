//! Every shortest way between two documents of the organization map
//! (`docs/specs/2026-12-05-organization-map-questions.md`, "The way"): reach is undirected over the
//! folder's standing links, and each hop reports its link's own direction, relation, basis and
//! whether its accounts differ.

use std::collections::{HashMap, HashSet, VecDeque};

use serde::Serialize;

use crate::organization_graph::{OrganizationGraph, OrganizationLink};
use crate::shape::{Basis, DocumentType};

/// The most hops a way may take; two documents farther apart have no way.
pub const WAY_HOPS_MAX: usize = 6;
/// The most ways an answer lists; `more` says when there are others.
pub const WAYS_MAX: usize = 8;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ways {
    /// Every shortest way, at most [`WAYS_MAX`]: the way whose weakest hop is best first, then by
    /// the documents' slugs in order.
    pub ways: Vec<Way>,
    /// More shortest ways exist than `ways` lists.
    pub more: bool,
    /// Why there is no way, when the two ends differ and none joins them within [`WAY_HOPS_MAX`].
    pub none: Option<NoWay>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Way {
    /// In order from the first end to the other; the documents are each hop's `from`, then the
    /// last hop's `to`.
    pub hops: Vec<WayHop>,
    /// The weakest basis among the hops; `None` when a hop's link has no basis left.
    pub weakest: Option<Basis>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WayHop {
    /// The document the hop leaves, in the way's order.
    pub from: String,
    /// The document the hop reaches, in the way's order.
    pub to: String,
    pub says: String,
    /// The link points the way's way: its `from` is this hop's `from`.
    pub forward: bool,
    /// The link's strongest basis, seen before written before said.
    pub basis: Option<Basis>,
    /// The link's accounts differ.
    pub differs: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoWay {
    /// The two are joined, but by more than [`WAY_HOPS_MAX`] hops.
    pub beyond: bool,
    /// When nothing joins them: the document nearest each end (or the end itself when it has no
    /// line), the pair a relation would join the two sides through. `None` when both ends have no
    /// line, or when they are joined beyond the limit.
    pub nearest: Option<(String, String)>,
}

/// An end that names no document of the folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnknownEnd(pub String);

/// The rank of a link's strongest basis: seen 0, written 1, said 2, none left 3.
fn rank(link: &OrganizationLink) -> u8 {
    link.bases
        .iter()
        .map(|basis| basis_rank(*basis))
        .min()
        .unwrap_or(NO_BASIS)
}

const NO_BASIS: u8 = 3;

fn basis_rank(basis: Basis) -> u8 {
    match basis {
        Basis::Seen => 0,
        Basis::Written => 1,
        Basis::Said => 2,
    }
}

fn basis_of_rank(rank: u8) -> Option<Basis> {
    match rank {
        0 => Some(Basis::Seen),
        1 => Some(Basis::Written),
        2 => Some(Basis::Said),
        _ => None,
    }
}

const UNREACHED: usize = usize::MAX;

/// Hops to `at` in a distance list; unreached when `at` is out of it.
fn hops_to(distance: &[usize], at: usize) -> usize {
    distance.get(at).copied().unwrap_or(UNREACHED)
}

/// One neighbour of a document: where it leads, the link that joins the pair and that link's rank.
struct Step<'a> {
    to: usize,
    link: &'a OrganizationLink,
    rank: u8,
}

/// The folder's documents joined undirected: per document its neighbours in slug order, each with
/// the link that joins the pair (the strongest basis among parallel links, then the folder's order).
struct Reach<'a> {
    graph: &'a OrganizationGraph,
    next: Vec<Vec<Step<'a>>>,
}

impl<'a> Reach<'a> {
    fn new(
        graph: &'a OrganizationGraph,
        index: &HashMap<&str, usize>,
        keeps: impl Fn(&OrganizationLink) -> bool,
    ) -> Self {
        let mut best: HashMap<(usize, usize), &'a OrganizationLink> = HashMap::new();
        for link in graph.links.iter().filter(|link| keeps(link)) {
            let (Some(&a), Some(&b)) = (index.get(link.from.as_str()), index.get(link.to.as_str()))
            else {
                continue;
            };
            if a == b {
                continue;
            }
            let pair = (a.min(b), a.max(b));
            match best.get(&pair) {
                Some(held) if rank(held) <= rank(link) => {}
                _ => {
                    best.insert(pair, link);
                }
            }
        }
        let mut next: Vec<Vec<Step<'a>>> = (0..graph.nodes.len()).map(|_| Vec::new()).collect();
        for ((a, b), link) in best {
            let link_rank = rank(link);
            for (here, there) in [(a, b), (b, a)] {
                if let Some(steps) = next.get_mut(here) {
                    steps.push(Step {
                        to: there,
                        link,
                        rank: link_rank,
                    });
                }
            }
        }
        for steps in &mut next {
            steps.sort_by(|left, right| slug_in(graph, left.to).cmp(slug_in(graph, right.to)));
        }
        Self { graph, next }
    }

    fn slug(&self, at: usize) -> &'a str {
        slug_in(self.graph, at)
    }

    fn steps(&self, at: usize) -> &[Step<'a>] {
        self.next.get(at).map_or(&[], Vec::as_slice)
    }

    /// The step from `a` to its neighbour `b`.
    fn step(&self, a: usize, b: usize) -> &Step<'a> {
        self.steps(a)
            .iter()
            .find(|step| step.to == b)
            .expect("a way's hop joins neighbours")
    }

    /// Hops from `start` to every document over links no weaker than `weakest`, up to `limit`.
    fn distances(&self, start: usize, weakest: u8, limit: usize) -> Vec<usize> {
        let mut distance = vec![UNREACHED; self.next.len()];
        if let Some(slot) = distance.get_mut(start) {
            *slot = 0;
        }
        let mut queue = VecDeque::from([start]);
        while let Some(at) = queue.pop_front() {
            let here = hops_to(&distance, at);
            if here >= limit {
                continue;
            }
            for step in self.steps(at) {
                if step.rank > weakest {
                    continue;
                }
                if let Some(slot) = distance.get_mut(step.to)
                    && *slot == UNREACHED
                {
                    *slot = here + 1;
                    queue.push_back(step.to);
                }
            }
        }
        distance
    }

    /// The document nearest `end` other than itself: fewest hops, then a unit before a role before
    /// any other type, then slug order; the end itself when no line meets it.
    fn nearest(&self, end: usize) -> usize {
        let distance = self.distances(end, NO_BASIS, usize::MAX);
        let type_rank = |at: usize| {
            self.graph.nodes.get(at).map_or(2, |node| match node.kind {
                DocumentType::Unit => 0,
                DocumentType::Role => 1,
                _ => 2,
            })
        };
        (0..self.next.len())
            .filter(|&at| at != end && hops_to(&distance, at) != UNREACHED)
            .min_by_key(|&at| (hops_to(&distance, at), type_rank(at), self.slug(at)))
            .unwrap_or(end)
    }
}

fn slug_in(graph: &OrganizationGraph, at: usize) -> &str {
    graph.nodes.get(at).map_or("", |node| node.slug.as_str())
}

/// As [`ways_between`], but a way that does not run along the organization chart is answered before
/// one that does, however much shorter: where a unit stands already says what it is part of. Only
/// where no other way is short enough are the chart's own links walked too.
pub fn ways_apart_from_chart(
    graph: &OrganizationGraph,
    from: &str,
    to: &str,
) -> Result<Ways, UnknownEnd> {
    let units: HashSet<&str> = graph
        .nodes
        .iter()
        .filter(|node| node.kind == DocumentType::Unit)
        .map(|node| node.slug.as_str())
        .collect();
    let is_of_chart = |link: &OrganizationLink| {
        units.contains(link.from.as_str()) && units.contains(link.to.as_str())
    };
    let apart = ways_over(graph, from, to, |link| !is_of_chart(link))?;
    if apart.none.is_none() {
        return Ok(apart);
    }
    ways_between(graph, from, to)
}

/// Every shortest way from `from` to `to` in `graph`, at most [`WAY_HOPS_MAX`] hops and
/// [`WAYS_MAX`] ways. The same document twice answers no way and no reason; an end that names no
/// document is refused. Linear in the folder's links per basis tier, plus the ways listed.
pub fn ways_between(graph: &OrganizationGraph, from: &str, to: &str) -> Result<Ways, UnknownEnd> {
    ways_over(graph, from, to, |_| true)
}

/// [`ways_between`] over the links `keeps` answers true for.
fn ways_over(
    graph: &OrganizationGraph,
    from: &str,
    to: &str,
    keeps: impl Fn(&OrganizationLink) -> bool,
) -> Result<Ways, UnknownEnd> {
    let index: HashMap<&str, usize> = graph
        .nodes
        .iter()
        .enumerate()
        .map(|(at, node)| (node.slug.as_str(), at))
        .collect();
    let start = *index
        .get(from)
        .ok_or_else(|| UnknownEnd(from.to_string()))?;
    let end = *index.get(to).ok_or_else(|| UnknownEnd(to.to_string()))?;
    let nothing = Ways {
        ways: Vec::new(),
        more: false,
        none: None,
    };
    if start == end {
        return Ok(nothing);
    }
    let reach = Reach::new(graph, &index, keeps);
    let hops = hops_to(&reach.distances(start, NO_BASIS, WAY_HOPS_MAX), end);
    if hops == UNREACHED {
        let beyond = hops_to(&reach.distances(start, NO_BASIS, usize::MAX), end) != UNREACHED;
        let nearest = if beyond {
            None
        } else {
            let pair = (reach.nearest(start), reach.nearest(end));
            (pair != (start, end)).then(|| {
                (
                    reach.slug(pair.0).to_string(),
                    reach.slug(pair.1).to_string(),
                )
            })
        };
        return Ok(Ways {
            none: Some(NoWay { beyond, nearest }),
            ..nothing
        });
    }
    // Tier by tier, from ways on seen links alone to ways with a hop that has no basis: each tier's
    // ways of the shortest length, in slug order, skipping those an earlier tier already listed.
    let mut found: Vec<Vec<usize>> = Vec::new();
    for weakest in 0..=NO_BASIS {
        if found.len() > WAYS_MAX {
            break;
        }
        let ahead = reach.distances(start, weakest, hops);
        let behind = reach.distances(end, weakest, hops);
        if hops_to(&ahead, end) != hops {
            continue;
        }
        let mut path = vec![start];
        walk(
            &reach, &ahead, &behind, hops, weakest, &mut path, &mut found,
        );
    }
    let more = found.len() > WAYS_MAX;
    found.truncate(WAYS_MAX);
    let ways = found.iter().map(|path| way_of(&reach, path)).collect();
    Ok(Ways {
        ways,
        more,
        none: None,
    })
}

/// Extends `path` along links no weaker than `weakest` that stay on a shortest way, neighbours in
/// slug order, adding each complete way whose weakest hop is exactly `weakest` until one more than
/// [`WAYS_MAX`] are found. Every partial way here completes, so no branch is a dead end.
fn walk(
    reach: &Reach<'_>,
    ahead: &[usize],
    behind: &[usize],
    hops: usize,
    weakest: u8,
    path: &mut Vec<usize>,
    found: &mut Vec<Vec<usize>>,
) {
    if found.len() > WAYS_MAX {
        return;
    }
    let at = *path.last().expect("a way starts at its first end");
    let depth = path.len() - 1;
    if depth == hops {
        if path_rank(reach, path) == weakest {
            found.push(path.clone());
        }
        return;
    }
    for step in reach.steps(at) {
        if step.rank <= weakest
            && hops_to(ahead, step.to) == depth + 1
            && hops_to(behind, step.to) == hops - depth - 1
        {
            path.push(step.to);
            walk(reach, ahead, behind, hops, weakest, path, found);
            path.pop();
        }
    }
}

/// Each hop of `path` as `(from, to)`, in order.
fn pairs(path: &[usize]) -> impl Iterator<Item = (usize, usize)> + '_ {
    path.iter().copied().zip(path.iter().copied().skip(1))
}

fn path_rank(reach: &Reach<'_>, path: &[usize]) -> u8 {
    pairs(path)
        .map(|(a, b)| reach.step(a, b).rank)
        .max()
        .unwrap_or(0)
}

fn way_of(reach: &Reach<'_>, path: &[usize]) -> Way {
    let hops: Vec<WayHop> = pairs(path)
        .map(|(a, b)| {
            let link = reach.step(a, b).link;
            WayHop {
                from: reach.slug(a).to_string(),
                to: reach.slug(b).to_string(),
                says: link.says.clone(),
                forward: link.from == reach.slug(a),
                basis: basis_of_rank(rank(link)),
                differs: link.differs,
            }
        })
        .collect();
    Way {
        weakest: basis_of_rank(path_rank(reach, path)),
        hops,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::organization_graph::OrganizationNode;

    fn node(slug: &str, kind: DocumentType) -> OrganizationNode {
        OrganizationNode {
            slug: slug.to_string(),
            kind,
            title: slug.to_string(),
            home: None,
            not_known: Vec::new(),
            past_due: false,
        }
    }

    fn link(from: &str, says: &str, to: &str, bases: &[Basis]) -> OrganizationLink {
        OrganizationLink {
            from: from.to_string(),
            says: says.to_string(),
            to: to.to_string(),
            bases: bases.to_vec(),
            differs: false,
        }
    }

    fn graph(slugs: &[&str], links: Vec<OrganizationLink>) -> OrganizationGraph {
        OrganizationGraph {
            nodes: slugs
                .iter()
                .map(|slug| {
                    let kind = if slug.starts_with('u') {
                        DocumentType::Unit
                    } else if slug.starts_with('r') {
                        DocumentType::Role
                    } else {
                        DocumentType::Work
                    };
                    node(slug, kind)
                })
                .collect(),
            links,
        }
    }

    /// Each way as its documents in order.
    fn documents(ways: &Ways) -> Vec<Vec<&str>> {
        ways.ways
            .iter()
            .map(|way| {
                std::iter::once(way.hops[0].from.as_str())
                    .chain(way.hops.iter().map(|hop| hop.to.as_str()))
                    .collect()
            })
            .collect()
    }

    use Basis::{Said, Seen, Written};

    #[test]
    fn a_way_apart_from_the_chart_comes_before_a_shorter_one_along_it() {
        let links = vec![
            link("u1", "part_of", "u0", &[Seen]),
            link("u2", "part_of", "u0", &[Seen]),
            link("u3", "part_of", "u0", &[Seen]),
            link("r1", "in", "u1", &[Seen]),
            link("r2", "in", "u2", &[Seen]),
            link("w", "done_by", "r1", &[Said]),
            link("w", "approved_by", "r2", &[Said]),
        ];
        let graph = graph(&["r1", "r2", "u0", "u1", "u2", "u3", "w"], links);
        let apart = ways_apart_from_chart(&graph, "u1", "u2").unwrap();
        assert_eq!(documents(&apart), [["u1", "r1", "w", "r2", "u2"]]);
        let along = ways_apart_from_chart(&graph, "u1", "u3").unwrap();
        assert_eq!(documents(&along), [["u1", "u0", "u3"]]);
        assert_eq!(
            documents(&ways_between(&graph, "u1", "u2").unwrap()),
            [["u1", "u0", "u2"]]
        );
    }

    #[test]
    fn two_equal_ways_answer_both_and_a_longer_way_is_not_answered() {
        // a - b - d and a - c - d are two hops; a - e - f - d is three.
        let folder = graph(
            &["a", "b", "c", "d", "e", "f"],
            vec![
                link("a", "in", "b", &[Seen]),
                link("b", "in", "d", &[Seen]),
                link("c", "in", "a", &[Seen]),
                link("c", "in", "d", &[Seen]),
                link("a", "in", "e", &[Seen]),
                link("e", "in", "f", &[Seen]),
                link("f", "in", "d", &[Seen]),
            ],
        );
        let ways = ways_between(&folder, "a", "d").expect("both ends are documents");
        assert_eq!(documents(&ways), [["a", "b", "d"], ["a", "c", "d"]]);
        assert!(!ways.more && ways.none.is_none());
        // Without the two short ways, the long one is the answer.
        let long_only = graph(
            &["a", "d", "e", "f"],
            vec![
                link("a", "in", "e", &[Seen]),
                link("e", "in", "f", &[Seen]),
                link("f", "in", "d", &[Seen]),
            ],
        );
        assert_eq!(
            documents(&ways_between(&long_only, "a", "d").expect("answered")),
            [["a", "e", "f", "d"]]
        );
    }

    #[test]
    fn each_hop_keeps_its_links_own_direction_relation_and_strongest_basis() {
        let folder = graph(
            &["a", "b", "c"],
            vec![
                link("a", "reports_to", "b", &[Written, Said]),
                link("c", "owned_by", "b", &[Said]),
            ],
        );
        let ways = ways_between(&folder, "a", "c").expect("answered");
        let hops = &ways.ways[0].hops;
        assert_eq!(
            (hops[0].says.as_str(), hops[0].forward, hops[0].basis),
            ("reports_to", true, Some(Written))
        );
        assert_eq!(
            (hops[1].says.as_str(), hops[1].forward, hops[1].basis),
            ("owned_by", false, Some(Said))
        );
        assert_eq!(ways.ways[0].weakest, Some(Said));
    }

    #[test]
    fn a_way_whose_weakest_hop_is_seen_comes_before_one_whose_weakest_is_said_then_slug_order() {
        // Through b the second hop is said; through c and d every hop is seen or written.
        let folder = graph(
            &["a", "b", "c", "d", "z"],
            vec![
                link("a", "in", "b", &[Seen]),
                link("b", "in", "z", &[Said]),
                link("a", "in", "c", &[Written]),
                link("c", "in", "z", &[Seen]),
                link("a", "in", "d", &[Seen]),
                link("d", "in", "z", &[Seen]),
            ],
        );
        let ways = ways_between(&folder, "a", "z").expect("answered");
        assert_eq!(
            documents(&ways),
            [["a", "d", "z"], ["a", "c", "z"], ["a", "b", "z"]]
        );
        let weakest: Vec<_> = ways.ways.iter().map(|way| way.weakest).collect();
        assert_eq!(weakest, [Some(Seen), Some(Written), Some(Said)]);
    }

    #[test]
    fn a_relation_whose_accounts_differ_is_a_hop_and_is_marked() {
        let mut differing = link("a", "decided_by", "b", &[Written]);
        differing.differs = true;
        let folder = graph(
            &["a", "b", "c"],
            vec![differing, link("c", "in", "b", &[Seen])],
        );
        let ways = ways_between(&folder, "a", "c").expect("answered");
        let marks: Vec<bool> = ways.ways[0].hops.iter().map(|hop| hop.differs).collect();
        assert_eq!(marks, [true, false]);
    }

    #[test]
    fn the_same_document_twice_answers_nothing_and_an_unknown_end_is_refused() {
        let folder = graph(&["a", "b"], vec![link("a", "in", "b", &[Seen])]);
        let same = ways_between(&folder, "a", "a").expect("a document of the folder");
        assert!(same.ways.is_empty() && !same.more && same.none.is_none());
        assert_eq!(
            ways_between(&folder, "a", "gone"),
            Err(UnknownEnd("gone".to_string()))
        );
        assert_eq!(
            ways_between(&folder, "gone", "a"),
            Err(UnknownEnd("gone".to_string()))
        );
    }

    /// A chain `w0 - w1 - ... - w<length>`.
    fn chain(length: usize) -> OrganizationGraph {
        let slugs: Vec<String> = (0..=length).map(|at| format!("w{at}")).collect();
        let names: Vec<&str> = slugs.iter().map(String::as_str).collect();
        let links = names
            .windows(2)
            .map(|pair| link(pair[0], "needs", pair[1], &[Seen]))
            .collect();
        graph(&names, links)
    }

    #[test]
    fn six_hops_apart_answers_a_way_and_seven_answers_no_way_beyond_the_limit() {
        let six = ways_between(&chain(6), "w0", "w6").expect("answered");
        assert_eq!(six.ways.len(), 1);
        assert_eq!(six.ways[0].hops.len(), WAY_HOPS_MAX);
        let seven = ways_between(&chain(7), "w0", "w7").expect("answered");
        assert!(seven.ways.is_empty());
        assert_eq!(
            seven.none,
            Some(NoWay {
                beyond: true,
                nearest: None
            })
        );
    }

    #[test]
    fn two_sides_nothing_joins_name_the_document_nearest_each_end() {
        // a's side: a - w1 and a - u1 (a unit, chosen over the work at the same distance).
        // z's side: z - r1 - u2; r1 is nearest.
        let folder = graph(
            &["a", "u1", "w1", "z", "r1", "u2", "lone"],
            vec![
                link("a", "in", "u1", &[Seen]),
                link("w1", "done_by", "a", &[Seen]),
                link("z", "in", "r1", &[Said]),
                link("r1", "in", "u2", &[Said]),
            ],
        );
        let ways = ways_between(&folder, "a", "z").expect("answered");
        assert!(ways.ways.is_empty());
        assert_eq!(
            ways.none,
            Some(NoWay {
                beyond: false,
                nearest: Some(("u1".to_string(), "r1".to_string()))
            })
        );
        // A document no line meets stands for its own side; two such have no pair to name.
        let lone = ways_between(&folder, "lone", "z").expect("answered");
        assert_eq!(
            lone.none.and_then(|none| none.nearest),
            Some(("lone".to_string(), "r1".to_string()))
        );
        let empty = graph(&["a", "b"], Vec::new());
        let none = ways_between(&empty, "a", "b").expect("answered").none;
        assert_eq!(
            none,
            Some(NoWay {
                beyond: false,
                nearest: None
            })
        );
    }

    #[test]
    fn more_than_eight_equal_ways_answer_eight_and_say_there_are_more() {
        // a joins z through each of m0 .. m9: ten equal ways.
        let middles: Vec<String> = (0..10).map(|at| format!("m{at}")).collect();
        let mut slugs = vec!["a", "z"];
        slugs.extend(middles.iter().map(String::as_str));
        let links = middles
            .iter()
            .flat_map(|middle| {
                [
                    link("a", "in", middle, &[Seen]),
                    link(middle, "in", "z", &[Seen]),
                ]
            })
            .collect();
        let ways = ways_between(&graph(&slugs, links), "a", "z").expect("answered");
        assert_eq!(ways.ways.len(), WAYS_MAX);
        assert!(ways.more);
        assert_eq!(documents(&ways)[0], ["a", "m0", "z"]);
        // Exactly eight say nothing more.
        let eight: Vec<String> = (0..8).map(|at| format!("m{at}")).collect();
        let mut slugs = vec!["a", "z"];
        slugs.extend(eight.iter().map(String::as_str));
        let links = eight
            .iter()
            .flat_map(|middle| {
                [
                    link("a", "in", middle, &[Seen]),
                    link(middle, "in", "z", &[Seen]),
                ]
            })
            .collect();
        let ways = ways_between(&graph(&slugs, links), "a", "z").expect("answered");
        assert_eq!((ways.ways.len(), ways.more), (WAYS_MAX, false));
    }

    #[test]
    fn two_links_between_the_same_pair_are_one_hop_on_the_stronger() {
        let folder = graph(
            &["a", "b"],
            vec![
                link("a", "owned_by", "b", &[Said]),
                link("a", "access_granted_by", "b", &[Written]),
            ],
        );
        let ways = ways_between(&folder, "a", "b").expect("answered");
        assert_eq!(ways.ways.len(), 1);
        assert_eq!(ways.ways[0].hops[0].says, "access_granted_by");
    }
}
