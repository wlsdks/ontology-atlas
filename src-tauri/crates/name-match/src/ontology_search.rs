//! Ontology node search, the palette's ranking. Scores: 7 exact name, 6 name prefix, 5 name
//! substring, 4 Hangul-aware prefix, 3 Hangul-aware substring, 2 summary, 1 id slug. Equal scores
//! keep the input order; an empty query returns the first nodes in input order; filters apply
//! before scoring.

use std::collections::{BTreeMap, HashSet};

use crate::node_name::{id_search_text, NameQuery, NodeNames};
use crate::text::{js_trim, normalize_for_match};

const SUMMARY_SCORE: u8 = 2;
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
    pub project_ids: Vec<String>,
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
    project_ids: Vec<String>,
    summary: Option<String>,
    summary_normalized: String,
    id: String,
    id_normalized: String,
    /// What a query without a colon may match of the id, raw and normalised.
    id_slug: Option<(String, String)>,
}

/// The nodes with every name, summary and id prepared once, so a keystroke prepares only the query.
#[derive(Debug, Clone)]
pub struct OntologyIndex {
    kinds: Vec<String>,
    nodes: Vec<IndexedNode>,
}

#[derive(Clone, Copy)]
enum Carrier {
    Unmatched,
    Name(usize),
    Summary,
    Id,
}

impl OntologyIndex {
    pub fn new(nodes: &[SearchNode]) -> Self {
        let mut kinds: Vec<String> = Vec::new();
        let indexed = nodes
            .iter()
            .map(|node| {
                let kind = match kinds.iter().position(|kind| *kind == node.kind) {
                    Some(position) => position,
                    None => {
                        kinds.push(node.kind.clone());
                        kinds.len() - 1
                    }
                };
                let summary = node.summary.clone().filter(|summary| !summary.is_empty());
                IndexedNode {
                    names: NodeNames::new(
                        &node.title,
                        node.display.as_deref(),
                        node.display_locales.iter().map(String::as_str),
                    ),
                    kind,
                    project_ids: node.project_ids.clone(),
                    summary_normalized: summary
                        .as_deref()
                        .map(normalize_for_match)
                        .unwrap_or_default(),
                    summary,
                    id_normalized: normalize_for_match(&node.id),
                    id_slug: id_search_text(&node.id, "")
                        .map(|slug| (slug.to_string(), normalize_for_match(slug))),
                    id: node.id.clone(),
                }
            })
            .collect();
        Self {
            kinds,
            nodes: indexed,
        }
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    fn passes(&self, node: &IndexedNode, filter: &SearchFilter) -> bool {
        if !filter.kinds.is_empty()
            && !self
                .kinds
                .get(node.kind)
                .is_some_and(|kind| filter.kinds.contains(kind))
        {
            return false;
        }
        filter.project_ids.is_empty()
            || node
                .project_ids
                .iter()
                .any(|project| filter.project_ids.contains(project))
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
        let query = NameQuery::new(query);
        let empty = query.normalized().is_empty();
        let mut matches: Vec<(usize, u8, Carrier)> = Vec::new();
        let mut per_kind = vec![0usize; self.kinds.len()];
        for (position, node) in self.nodes.iter().enumerate() {
            if !self.passes(node, filter) {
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
        SearchPage {
            hits,
            total: matches.len(),
            total_by_kind,
        }
    }
}

/// A file-path-shaped title: a slash, then a final segment ending in a short extension of ASCII
/// letters and digits. The row demotes its weight but never hides the path, its only label.
pub fn is_path_like_title(title: &str) -> bool {
    let title = js_trim(title);
    let bytes = title.as_bytes();
    (1..=5).any(|extension| {
        let Some(dot) = bytes.len().checked_sub(extension + 1) else {
            return false;
        };
        if bytes.get(dot) != Some(&b'.')
            || !bytes
                .get(dot + 1..)
                .is_some_and(|tail| tail.iter().all(u8::is_ascii_alphanumeric))
        {
            return false;
        }
        let Some(before) = title.get(..dot) else {
            return false;
        };
        let line = before
            .rsplit(answer_format::whitespace::is_line_terminator)
            .next()
            .unwrap_or("");
        line.contains('/')
    })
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
        let index = OntologyIndex::new(&[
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
        let index = OntologyIndex::new(&[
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
    fn a_path_title_ends_in_a_short_extension_after_a_slash() {
        assert!(is_path_like_title("src/app/main.tsx"));
        assert!(is_path_like_title(" docs/README.MD "));
        assert!(!is_path_like_title("main.tsx"));
        assert!(!is_path_like_title("src/app/main.typescript"));
        assert!(!is_path_like_title("src/\nmain.ts"));
    }
}
