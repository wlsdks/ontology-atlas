//! Ontology node search, the palette's ranking. Scores: 7 exact name, 6 name prefix, 5 name
//! substring, 4 Hangul-aware prefix, 3 Hangul-aware substring, 2 summary, 1 id slug. Equal scores
//! keep the input order; an empty query returns the first nodes in input order; filters apply
//! before scoring.

use std::collections::{BTreeMap, HashSet};
use std::sync::Arc;

use crate::Stopped;
use crate::narrowing::Seen;
use crate::node_name::{NameQuery, NodeNames, id_search_text};
use crate::splice::{Splice, spliced};
use crate::text::normalize_for_match;

const SUMMARY_SCORE: u8 = 2;
/// How many nodes a search reads between two questions to its caller whether it is still wanted.
pub const NODES_PER_CANCELLATION_CHECK: usize = 1024;
const ID_SCORE: u8 = 1;

/// One node as the search reads it.
#[derive(Debug, Clone, Default)]
pub struct SearchNode {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub display: Option<String>,
    /// Every `display_<locale>` value, in the order the node lists them.
    pub display_locales: Vec<String>,
    pub summary: Option<String>,
    /// Each project's id is held once and shared by its members: a long id costs its length once,
    /// however many concepts belong to the project.
    pub project_ids: Vec<Arc<str>>,
}

/// Which field carried a match, so a row can say why it is listed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MatchField {
    Name,
    Summary,
    Id,
}

impl MatchField {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Name => "name",
            Self::Summary => "summary",
            Self::Id => "id",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MatchEvidence {
    pub field: MatchField,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchHit {
    /// The node's position in the index's input.
    pub node: usize,
    pub score: u8,
    /// Absent for an empty query, where nothing was matched.
    pub matched: Option<MatchEvidence>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchPage {
    pub hits: Vec<SearchHit>,
    pub total: usize,
    /// `total` split by node kind.
    pub total_by_kind: BTreeMap<String, usize>,
}

/// Kinds and projects a hit must belong to; an empty set allows every one, including nodes
/// attached to no project.
#[derive(Debug, Clone, Default)]
pub struct SearchFilter {
    pub kinds: HashSet<String>,
    pub project_ids: HashSet<String>,
}

#[derive(Debug, Clone)]
struct IndexedNode {
    names: NodeNames,
    kind: usize,
    project_ids: Vec<Arc<str>>,
    summary: Option<String>,
    summary_normalized: String,
    id: String,
    id_normalized: String,
    /// What a query without a colon may match of the id, raw and normalised.
    id_slug: Option<(String, String)>,
}

impl IndexedNode {
    /// `kinds` is the index's table of kinds, which a kind not seen before joins.
    fn new(node: SearchNode, kinds: &mut Vec<String>) -> Self {
        let kind = match kinds.iter().position(|kind| *kind == node.kind) {
            Some(position) => position,
            None => {
                kinds.push(node.kind);
                kinds.len() - 1
            }
        };
        let summary = node.summary.filter(|summary| !summary.is_empty());
        Self {
            names: NodeNames::new(
                &node.title,
                node.display.as_deref(),
                node.display_locales.iter().map(String::as_str),
            ),
            kind,
            project_ids: node.project_ids,
            summary_normalized: summary
                .as_deref()
                .map(normalize_for_match)
                .unwrap_or_default(),
            summary,
            id_normalized: normalize_for_match(&node.id),
            id_slug: id_search_text(&node.id, "")
                .map(|slug| (slug.to_string(), normalize_for_match(slug))),
            id: node.id,
        }
    }
}

/// The nodes with every name, summary and id prepared once, so a keystroke prepares only the query.
#[derive(Debug, Clone)]
pub struct OntologyIndex {
    kinds: Vec<String>,
    nodes: Vec<Arc<IndexedNode>>,
}

#[derive(Clone, Copy)]
enum Carrier {
    Unmatched,
    Name(usize),
    Summary,
    Id,
}

impl OntologyIndex {
    /// Reads the nodes one at a time, so a caller that makes them as it goes never holds two copies.
    pub fn new(nodes: impl IntoIterator<Item = SearchNode>) -> Self {
        let mut kinds = Vec::new();
        let nodes = nodes
            .into_iter()
            .map(|node| Arc::new(IndexedNode::new(node, &mut kinds)))
            .collect();
        Self { kinds, nodes }
    }

    /// This index with the runs of `splices` replaced by `added`: only those are prepared, every
    /// other node is shared with this one.
    pub(crate) fn spliced(&self, splices: &[Splice], added: Vec<SearchNode>) -> Self {
        let mut kinds = self.kinds.clone();
        let added = added
            .into_iter()
            .map(|node| Arc::new(IndexedNode::new(node, &mut kinds)))
            .collect();
        Self {
            kinds,
            nodes: spliced(&self.nodes, splices, added),
        }
    }

    /// How many nodes this index prepared itself, rather than sharing them with `base`.
    #[cfg(test)]
    pub(crate) fn prepared_since(&self, base: &Self) -> usize {
        let held: HashSet<_> = base.nodes.iter().map(Arc::as_ptr).collect();
        let is_new = |node: &&Arc<IndexedNode>| !held.contains(&Arc::as_ptr(node));
        self.nodes.iter().filter(is_new).count()
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    /// Each node's kind and its names as written, in input order.
    pub(crate) fn kinds_and_names(
        &self,
    ) -> impl Iterator<Item = (&str, impl Iterator<Item = &str>)> {
        self.nodes.iter().map(|node| {
            let kind = self.kinds.get(node.kind).map_or("", String::as_str);
            (kind, node.names.written())
        })
    }

    /// Per kind index, whether the filter lets the kind through; `None` lets every kind through.
    fn allowed_kinds(&self, filter: &SearchFilter) -> Option<Vec<bool>> {
        (!filter.kinds.is_empty()).then(|| {
            self.kinds
                .iter()
                .map(|kind| filter.kinds.contains(kind))
                .collect()
        })
    }

    fn passes(node: &IndexedNode, allowed_kinds: Option<&[bool]>, filter: &SearchFilter) -> bool {
        if allowed_kinds.is_some_and(|allowed| !allowed.get(node.kind).copied().unwrap_or(false)) {
            return false;
        }
        filter.project_ids.is_empty()
            || node
                .project_ids
                .iter()
                .any(|project| filter.project_ids.contains(project.as_ref()))
    }

    fn carrier(node: &IndexedNode, query: &NameQuery) -> Option<(u8, Carrier)> {
        let normalized = query.normalized();
        if let Some(found) = node.names.find(query) {
            return Some((found.tier.score(), Carrier::Name(found.slot)));
        }
        if node.summary.is_some() && query.is_in(&node.summary_normalized) {
            return Some((SUMMARY_SCORE, Carrier::Summary));
        }
        let id_matches = if normalized.contains(':') {
            query.is_in(&node.id_normalized)
        } else {
            node.id_slug
                .as_ref()
                .is_some_and(|(_, slug)| query.is_in(slug))
        };
        id_matches.then_some((ID_SCORE, Carrier::Id))
    }

    /// `colon`: whether the query held a colon, so the id matched whole.
    fn evidence(node: &IndexedNode, carrier: Carrier, colon: bool) -> Option<MatchEvidence> {
        let (field, text) = match carrier {
            Carrier::Unmatched => return None,
            Carrier::Name(slot) => (MatchField::Name, node.names.raw(slot).to_string()),
            Carrier::Summary => (
                MatchField::Summary,
                node.summary.clone().unwrap_or_default(),
            ),
            Carrier::Id => (
                MatchField::Id,
                match (&node.id_slug, colon) {
                    (Some((slug, _)), false) => slug.clone(),
                    _ => node.id.clone(),
                },
            ),
        };
        Some(MatchEvidence { field, text })
    }

    /// One pass over the filtered nodes: per node up to k prepared names, each an
    /// O(|name| * |query|) check, then the summary and the id; then a stable O(m log m) sort of
    /// the m matches.
    pub fn search(&self, query: &str, limit: usize, filter: &SearchFilter) -> SearchPage {
        let never = || false;
        match self.search_until(query, limit, filter, never) {
            Some(page) => page,
            None => SearchPage {
                hits: Vec::new(),
                total: 0,
                total_by_kind: BTreeMap::new(),
            },
        }
    }

    /// [`Self::search`], asking `is_cancelled` before every [`NODES_PER_CANCELLATION_CHECK`]
    /// nodes; `None` once it answers true.
    pub fn search_until(
        &self,
        query: &str,
        limit: usize,
        filter: &SearchFilter,
        mut is_cancelled: impl FnMut() -> bool,
    ) -> Option<SearchPage> {
        let query = NameQuery::new(query);
        let empty = query.normalized().is_empty();
        let allowed_kinds = self.allowed_kinds(filter);
        let mut matches: Vec<(usize, u8, Carrier)> = Vec::new();
        let mut per_kind = vec![0usize; self.kinds.len()];
        for (position, node) in self.nodes.iter().enumerate() {
            if position % NODES_PER_CANCELLATION_CHECK == 0 && is_cancelled() {
                return None;
            }
            if !Self::passes(node, allowed_kinds.as_deref(), filter) {
                continue;
            }
            let found = if empty {
                Some((0, Carrier::Unmatched))
            } else {
                Self::carrier(node, &query)
            };
            if let Some((score, carrier)) = found {
                matches.push((position, score, carrier));
                if let Some(count) = per_kind.get_mut(node.kind) {
                    *count += 1;
                }
            }
        }
        let colon = query.normalized().contains(':');
        matches.sort_by_key(|&(_, score, _)| std::cmp::Reverse(score));
        let hits = matches
            .iter()
            .take(limit)
            .filter_map(|&(position, score, carrier)| {
                let node = self.nodes.get(position)?;
                Some(SearchHit {
                    node: position,
                    score,
                    matched: Self::evidence(node, carrier, colon),
                })
            })
            .collect();
        let total_by_kind = self
            .kinds
            .iter()
            .zip(per_kind)
            .filter(|(_, count)| *count > 0)
            .map(|(kind, count)| (kind.clone(), count))
            .collect();
        Some(SearchPage {
            hits,
            total: matches.len(),
            total_by_kind,
        })
    }
}

/// What a filtered pass does with one concept that matches the query.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct Visit {
    /// It is a row of the page.
    pub listed: bool,
    /// It is handed to the pass's tally.
    pub counted: bool,
}

impl OntologyIndex {
    /// The names of node `position`, as prepared.
    pub(crate) fn names_at(&self, position: usize) -> Option<&NodeNames> {
        self.nodes.get(position).map(|node| &node.names)
    }

    /// The id of node `position`, as written.
    pub(crate) fn id_at(&self, position: usize) -> Option<&str> {
        self.nodes.get(position).map(|node| node.id.as_str())
    }

    /// The position of the node `id` names. O(n).
    pub(crate) fn position_of(&self, id: &str) -> Option<usize> {
        self.nodes.iter().position(|node| node.id == id)
    }

    /// Every kind the nodes have, in the order they first appear.
    pub(crate) fn kinds(&self) -> &[String] {
        &self.kinds
    }

    /// [`Self::search_until`] where `visit` decides, per node `filter` lets through, whether it
    /// is listed and whether it is counted: a counted node that matches the query is handed to
    /// `tally`. One pass, the cost of a search plus `visit` per node.
    pub(crate) fn scan_until(
        &self,
        query: &str,
        limit: usize,
        filter: &SearchFilter,
        mut visit: impl FnMut(Seen<'_>) -> Visit,
        mut tally: impl FnMut(Seen<'_>),
        mut is_cancelled: impl FnMut() -> bool,
    ) -> Option<SearchPage> {
        let query = NameQuery::new(query);
        let empty = query.normalized().is_empty();
        let allowed_kinds = self.allowed_kinds(filter);
        let mut matches: Vec<(usize, u8, Carrier)> = Vec::new();
        let mut per_kind = vec![0usize; self.kinds.len()];
        for (position, node) in self.nodes.iter().enumerate() {
            if position % NODES_PER_CANCELLATION_CHECK == 0 && is_cancelled() {
                return None;
            }
            if !Self::passes(node, allowed_kinds.as_deref(), filter) {
                continue;
            }
            let kind = self.kinds.get(node.kind).map_or("", String::as_str);
            let seen = || Seen {
                position,
                kind,
                project_ids: &node.project_ids,
            };
            let decided = visit(seen());
            if !decided.listed && !decided.counted {
                continue;
            }
            let found = if empty {
                Some((0, Carrier::Unmatched))
            } else {
                Self::carrier(node, &query)
            };
            let Some((score, carrier)) = found else {
                continue;
            };
            if decided.counted {
                tally(seen());
            }
            if decided.listed {
                matches.push((position, score, carrier));
                if let Some(count) = per_kind.get_mut(node.kind) {
                    *count += 1;
                }
            }
        }
        let colon = query.normalized().contains(':');
        matches.sort_by_key(|&(_, score, _)| std::cmp::Reverse(score));
        let hits = matches
            .iter()
            .take(limit)
            .filter_map(|&(position, score, carrier)| {
                let node = self.nodes.get(position)?;
                Some(SearchHit {
                    node: position,
                    score,
                    matched: Self::evidence(node, carrier, colon),
                })
            })
            .collect();
        let total_by_kind = self
            .kinds
            .iter()
            .zip(per_kind)
            .filter(|(_, count)| *count > 0)
            .map(|(kind, count)| (kind.clone(), count))
            .collect();
        Some(SearchPage {
            hits,
            total: matches.len(),
            total_by_kind,
        })
    }
}

impl OntologyIndex {
    /// The map INDEX rule: whether node `position` answers the query by a name or its id slug
    /// (the whole id when the query has a colon); the summary never counts. O(k * |name| * |query|)
    /// for the node's k names.
    fn matches_name_or_id(node: &IndexedNode, query: &NameQuery) -> bool {
        if node.names.find(query).is_some() {
            return true;
        }
        if query.normalized().contains(':') {
            query.is_in(&node.id_normalized)
        } else {
            node.id_slug
                .as_ref()
                .is_some_and(|(_, slug)| query.is_in(slug))
        }
    }

    /// Per node, in input order, whether it answers `query` by the INDEX rule; an empty query
    /// matches nothing. One pass, O(n * k * |name| * |query|), asking `is_cancelled` before every
    /// [`NODES_PER_CANCELLATION_CHECK`] nodes; [`Stopped`] once it answers true.
    pub fn name_or_id_matches_until(
        &self,
        query: &str,
        mut is_cancelled: impl FnMut() -> bool,
    ) -> Result<Vec<bool>, Stopped> {
        let query = NameQuery::new(query);
        let empty = query.normalized().is_empty();
        let mut matches = Vec::with_capacity(self.nodes.len());
        for (position, node) in self.nodes.iter().enumerate() {
            if position % NODES_PER_CANCELLATION_CHECK == 0 && is_cancelled() {
                return Err(Stopped);
            }
            matches.push(!empty && Self::matches_name_or_id(node, &query));
        }
        Ok(matches)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(id: &str, kind: &str, title: &str, summary: Option<&str>) -> SearchNode {
        SearchNode {
            id: id.into(),
            kind: kind.into(),
            title: title.into(),
            summary: summary.map(Into::into),
            ..SearchNode::default()
        }
    }

    #[test]
    fn names_outrank_summaries_which_outrank_ids_and_ties_keep_input_order() {
        let index = OntologyIndex::new([
            node(
                "capability:billing",
                "capability",
                "Billing",
                Some("Charges an order"),
            ),
            node("domain:order", "domain", "Commerce", None),
            node("capability:order-flow", "capability", "Order Flow", None),
            node("element:checkout", "element", "Order", None),
        ]);
        let page = index.search("order", 10, &SearchFilter::default());
        let ranked: Vec<(usize, u8)> = page.hits.iter().map(|hit| (hit.node, hit.score)).collect();
        assert_eq!(ranked, [(3, 7), (2, 6), (0, 2), (1, 1)]);
        assert_eq!(page.total_by_kind.get("capability"), Some(&2));
        assert_eq!(
            page.hits.last().and_then(|hit| hit.matched.clone()),
            Some(MatchEvidence {
                field: MatchField::Id,
                text: "order".into()
            })
        );
    }

    #[test]
    fn a_kind_filter_applies_before_scoring_and_an_empty_query_lists_in_order() {
        let index = OntologyIndex::new([
            node("a", "capability", "Alpha", None),
            node("b", "domain", "Beta", None),
        ]);
        let filter = SearchFilter {
            kinds: HashSet::from(["domain".to_string()]),
            ..SearchFilter::default()
        };
        let page = index.search("  ", 10, &filter);
        assert_eq!(page.total, 1);
        assert_eq!(page.hits.first().map(|hit| hit.node), Some(1));
        assert_eq!(page.hits.first().and_then(|hit| hit.matched.clone()), None);
    }

    #[test]
    fn a_search_asks_whether_it_is_wanted_every_1024_nodes_and_stops_when_not() {
        let nodes: Vec<SearchNode> = (0..3000)
            .map(|position| node(&format!("n:{position}"), "element", "Order", None))
            .collect();
        let index = OntologyIndex::new(nodes);
        let mut asked = 0;
        let page = index.search_until("order", 5, &SearchFilter::default(), || {
            asked += 1;
            false
        });
        assert_eq!(asked, 3);
        assert_eq!(page.map(|page| page.total), Some(3000));
        let mut asked = 0;
        let stopped = index.search_until("order", 5, &SearchFilter::default(), || {
            asked += 1;
            asked == 2
        });
        assert_eq!(stopped, None);
    }
}
