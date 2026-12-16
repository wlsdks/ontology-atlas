//! What the open folder's name commands answer, written once for the app and every program that
//! stands in for it: a snapshot's bytes in ([`snapshot`]), a question asked of it, the answer
//! out. The app keeps one [`PreparedSnapshot`] per revision and calls [`answer`]; a caller that
//! holds only the bytes calls [`answer_snapshot`], which prepares them first. Project ranking
//! needs no snapshot: its cards travel with the question ([`crate::rank_project_matches_until`]).

mod snapshot;

pub use snapshot::{
    GraphSnapshot, NodeKind, SNAPSHOT_BYTES_MAX, SNAPSHOT_ENTRIES_MAX, SNAPSHOT_FORMAT_VERSION,
    SNAPSHOT_STRINGS_MAX, SnapshotMalformed, SnapshotMessage, decode_snapshot,
};

use crate::Stopped;
use crate::document_filter::{DocumentIndex, SearchDocument};
use crate::ontology_search::{OntologyIndex, SearchFilter, SearchNode, SearchPage};
use crate::similar_title::{
    DEFAULT_MIN_SCORE, SimilarNodeCandidate, SimilarNodeMatch, find_similar_node_by_title_until,
};

/// One revision's names, every name normalised once: O(total name bytes) to build.
#[derive(Debug, Clone)]
pub struct PreparedSnapshot {
    concepts: OntologyIndex,
    /// Title and kind per concept, what the near-title check compares.
    titles: Vec<SimilarNodeCandidate>,
    documents: DocumentIndex,
}

/// Which list a name filter reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NameList {
    Concepts,
    Documents,
}

/// A question asked of one revision.
#[derive(Debug, Clone)]
pub enum Ask {
    /// The palette's ranked rows: at most `limit`, with totals of every match.
    Search {
        query: String,
        filter: SearchFilter,
        limit: usize,
    },
    /// Every entry of a list a tree filter keeps. Concepts answer by a name or the id slug (an
    /// empty query keeps none); documents by a name, the slug or the path (an empty query keeps
    /// all).
    NameFilter { list: NameList, query: String },
    /// The one concept of `kind` whose title is equal or close to `title`; kind `Other` holds
    /// kinds the snapshot cannot tell apart, so it answers nothing.
    SimilarTitle { title: String, kind: NodeKind },
}

#[derive(Debug, Clone, PartialEq)]
pub enum Answer {
    Search(SearchPage),
    /// One flag per entry of the list, in snapshot order.
    NameFilter(Vec<bool>),
    /// `candidate` is the concept's position.
    SimilarTitle(Option<SimilarNodeMatch>),
}

impl PreparedSnapshot {
    pub fn new(snapshot: &GraphSnapshot) -> Self {
        let concepts: Vec<SearchNode> = (0..snapshot.node_count())
            .map(|position| concept(snapshot, position))
            .collect();
        let titles = concepts
            .iter()
            .map(|concept| SimilarNodeCandidate {
                slug: String::new(),
                title: concept.title.clone(),
                kind: concept.kind.clone(),
            })
            .collect();
        let documents: Vec<SearchDocument> = (0..snapshot.document_count())
            .map(|position| SearchDocument {
                slug: text_at(&snapshot.document_slugs, position),
                path: text_at(&snapshot.document_paths, position),
                names: snapshot
                    .document_names
                    .get(position)
                    .cloned()
                    .unwrap_or_default(),
            })
            .collect();
        Self {
            concepts: OntologyIndex::new(&concepts),
            titles,
            documents: DocumentIndex::new(&documents),
        }
    }

    pub fn concept_count(&self) -> usize {
        self.concepts.len()
    }

    pub fn document_count(&self) -> usize {
        self.documents.len()
    }
}

fn text_at(texts: &[String], position: usize) -> String {
    texts.get(position).cloned().unwrap_or_default()
}

/// A concept as the search reads it: the first name is the title, the others its display names
/// in the order the WebView listed them.
fn concept(snapshot: &GraphSnapshot, position: usize) -> SearchNode {
    let names = snapshot
        .node_names
        .get(position)
        .map(Vec::as_slice)
        .unwrap_or_default();
    let (title, display_locales) = match names.split_first() {
        Some((title, others)) => (title.clone(), others.to_vec()),
        None => (String::new(), Vec::new()),
    };
    let project_ids = snapshot
        .node_projects
        .get(position)
        .into_iter()
        .flatten()
        .filter_map(|&project| snapshot.project_ids.get(project as usize).cloned())
        .collect();
    SearchNode {
        id: text_at(&snapshot.node_ids, position),
        kind: snapshot
            .node_kinds
            .get(position)
            .map_or(NodeKind::Other, |&kind| kind)
            .as_str()
            .to_string(),
        title,
        display: None,
        display_locales,
        summary: snapshot
            .node_summaries
            .get(position)
            .filter(|summary| !summary.is_empty())
            .cloned(),
        project_ids,
    }
}

/// Answers `ask` from a prepared revision, asking `is_cancelled` before every
/// [`crate::NODES_PER_CANCELLATION_CHECK`] entries. Search: O(n * k * |name| * |query|), then
/// O(m log m) over m matches; name filter: one pass of the same cost per entry, no sort; near
/// title: O(n * w) over n concepts of w words.
pub fn answer(
    prepared: &PreparedSnapshot,
    ask: &Ask,
    mut is_cancelled: impl FnMut() -> bool,
) -> Result<Answer, Stopped> {
    match ask {
        Ask::Search {
            query,
            filter,
            limit,
        } => prepared
            .concepts
            .search_until(query, *limit, filter, is_cancelled)
            .map(Answer::Search)
            .ok_or(Stopped),
        Ask::NameFilter { list, query } => match list {
            NameList::Concepts => prepared
                .concepts
                .name_or_id_matches_until(query, is_cancelled),
            NameList::Documents => prepared.documents.matches_until(query, is_cancelled),
        }
        .map(Answer::NameFilter),
        Ask::SimilarTitle { title, kind } => {
            if *kind == NodeKind::Other {
                return if is_cancelled() {
                    Err(Stopped)
                } else {
                    Ok(Answer::SimilarTitle(None))
                };
            }
            find_similar_node_by_title_until(
                title,
                kind.as_str(),
                &prepared.titles,
                None,
                DEFAULT_MIN_SCORE,
                is_cancelled,
            )
            .map(Answer::SimilarTitle)
        }
    }
}

/// Why [`answer_snapshot`] gave no answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WireError {
    /// The body is not a snapshot of this format ([`SnapshotMalformed`]).
    Malformed,
    /// The caller's cancellation answered yes.
    Stopped,
}

/// Decodes a snapshot body, prepares it and answers `ask`: what a program that holds only the
/// bytes calls. O(body) plus the cost of [`answer`].
pub fn answer_snapshot(
    body: &[u8],
    ask: &Ask,
    is_cancelled: impl FnMut() -> bool,
) -> Result<Answer, WireError> {
    let message = decode_snapshot(body).map_err(|SnapshotMalformed| WireError::Malformed)?;
    let prepared = PreparedSnapshot::new(&message.snapshot);
    answer(&prepared, ask, is_cancelled).map_err(|Stopped| WireError::Stopped)
}

/// Bytes 0 to 11 of a name filter reply: the open id, revision and request number it answers.
pub const NAME_FILTER_REPLY_HEAD: usize = 12;

/// A name filter's reply: the stamp as three `u32` LE, a `u32` entry count, then one bit per
/// entry, lowest bit first, in `ceil(count / 8)` bytes. Its size follows the list, not the
/// question. O(n).
pub fn encode_name_filter_reply(stamp: [u32; 3], matches: &[bool]) -> Vec<u8> {
    let mut reply = Vec::with_capacity(NAME_FILTER_REPLY_HEAD + 4 + matches.len().div_ceil(8));
    for part in stamp {
        reply.extend(part.to_le_bytes());
    }
    reply.extend(
        u32::try_from(matches.len())
            .unwrap_or(u32::MAX)
            .to_le_bytes(),
    );
    for chunk in matches.chunks(8) {
        let byte = chunk
            .iter()
            .enumerate()
            .fold(0u8, |byte, (bit, &kept)| byte | (u8::from(kept) << bit));
        reply.push(byte);
    }
    reply
}

#[cfg(test)]
mod tests;
