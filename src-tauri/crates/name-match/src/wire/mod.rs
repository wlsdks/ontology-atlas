//! What the open folder's name commands answer, written once for the app and every program that
//! stands in for it: a snapshot's bytes in ([`snapshot`]), a question asked of it, the answer
//! out. The app keeps one [`PreparedSnapshot`] per revision and calls [`answer`]. A
//! revision that differs little from the one before it comes as a change of it ([`change`]).

mod change;
mod size;
mod snapshot;

pub use change::{ChangeHead, SNAPSHOT_CHANGE_VERSION, change_head};
use snapshot::ConceptRow;
pub use snapshot::{
    GraphSnapshot, NodeKind, SNAPSHOT_BYTES_MAX, SNAPSHOT_ENTRIES_MAX, SNAPSHOT_FORMAT_VERSION,
    SNAPSHOT_STRINGS_MAX, SnapshotMalformed, SnapshotMessage, decode_snapshot,
};

use std::collections::BTreeMap;
use std::sync::Arc;

use crate::Stopped;
use crate::document_filter::{DocumentIndex, SearchDocument};
use crate::document_rank::{DocumentBody, DocumentMatch};
use crate::narrowing::{NarrowedAsk, NarrowedPage, SearchFacts, narrowed_until};
use crate::ontology_search::{OntologyIndex, SearchFilter, SearchNode, SearchPage};
use crate::project_search::{ProjectIndex, ProjectPage};
use crate::similar_title::{DEFAULT_MIN_SCORE, SimilarNodeMatch, closest_name_until};
use size::{SnapshotSize, document_size, size_with};

/// One revision's names, every name normalised once: O(total name bytes) to build, in memory
/// within a fixed multiple of the body (`tests/prepared_memory.rs`). A change makes the next
/// revision beside this one, sharing every row that did not change, so a job that still reads this
/// one keeps it whole.
#[derive(Debug, Clone)]
pub struct PreparedSnapshot {
    concepts: OntologyIndex,
    documents: DocumentIndex,
    document_kinds: Vec<NodeKind>,
    projects: ProjectIndex,
    /// What the concept rows name their projects by, as positions.
    project_ids: Vec<Arc<str>>,
    /// What a whole body of this revision takes, which the caps of a body also hold a change to.
    size: SnapshotSize,
    /// What the filters read of each concept; none for a snapshot that came as bytes.
    facts: Arc<SearchFacts>,
}

/// Which list a name filter or near-title check reads.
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
    /// The one entry of `kind` with a name equal or close to `title`: a concept by its title or any
    /// display name, or a document by its title, which leaves out a concept no document defines. Kind `Other` holds kinds the snapshot cannot
    /// tell apart, so it answers nothing.
    SimilarTitle {
        list: NameList,
        title: String,
        kind: NodeKind,
    },
    /// The projects' ranked rows: at most `limit`, of the hubs or the others alone when `is_hub`
    /// says so, with the total of every match. An empty query answers no rows.
    Projects {
        query: String,
        is_hub: Option<bool>,
        limit: usize,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub enum Answer {
    Search(SearchPage),
    /// One flag per entry of the list, in snapshot order.
    NameFilter(Vec<bool>),
    /// `candidate` is the entry's position in the list asked.
    SimilarTitle(Option<SimilarNodeMatch>),
    /// `project` is the project's position in the snapshot's projects.
    Projects(ProjectPage),
}

impl PreparedSnapshot {
    pub fn new(snapshot: &GraphSnapshot) -> Self {
        let documents = (0..snapshot.document_count()).map(|position| {
            let kind = snapshot.document_kinds.get(position).copied();
            let document = SearchDocument {
                slug: text_at(&snapshot.document_slugs, position),
                path: text_at(&snapshot.document_paths, position),
                names: snapshot
                    .document_names
                    .get(position)
                    .cloned()
                    .unwrap_or_default(),
                summary: text_at(&snapshot.document_summaries, position),
                tags: snapshot
                    .document_tags
                    .get(position)
                    .cloned()
                    .unwrap_or_default(),
            };
            (kind.unwrap_or(NodeKind::Other), document)
        });
        Self::with_documents(snapshot, documents)
    }

    /// [`Self::new`] of `snapshot` with `documents` in place of its document lists, which it does
    /// not read: each document is prepared as it comes, so a caller that makes them from rows it
    /// holds never holds a copy of every one.
    pub fn with_documents(
        snapshot: &GraphSnapshot,
        documents: impl IntoIterator<Item = (NodeKind, SearchDocument)>,
    ) -> Self {
        let project_ids: Vec<Arc<str>> = snapshot
            .project_ids
            .iter()
            .map(|id| Arc::from(id.as_str()))
            .collect();
        let concepts =
            (0..snapshot.node_count()).map(|position| concept(snapshot, &project_ids, position));
        let mut document_kinds = Vec::new();
        let mut document_sizes = Vec::new();
        let documents = DocumentIndex::new(documents.into_iter().map(|(kind, document)| {
            document_kinds.push(kind);
            document_sizes.push(document_size(&document));
            document
        }));
        Self {
            concepts: OntologyIndex::new(concepts),
            documents,
            document_kinds,
            projects: ProjectIndex::new(snapshot.projects.iter().cloned()),
            project_ids,
            size: size_with(snapshot, document_sizes),
            facts: Arc::default(),
        }
    }

    /// This revision with `facts` for its concepts, which the held folder works out beside the
    /// names (`open-folder`'s `search_facts.rs`).
    #[must_use]
    pub fn with_facts(mut self, facts: SearchFacts) -> Self {
        self.facts = Arc::new(facts);
        self
    }

    pub fn facts(&self) -> &SearchFacts {
        &self.facts
    }

    /// The position of the concept `id` names. O(concepts).
    pub fn concept_position(&self, id: &str) -> Option<usize> {
        self.concepts.position_of(id)
    }

    /// The id of the concept at `position`, as written.
    pub fn concept_id(&self, position: usize) -> Option<&str> {
        self.concepts.id_at(position)
    }

    /// The ids concepts name their projects by, in the order the Project filter lists them.
    pub fn project_ids(&self) -> &[Arc<str>] {
        &self.project_ids
    }

    /// The filtered palette's page (`narrowing`): one pass over the concepts, and one more to
    /// count an offered row.
    pub fn narrowed(
        &self,
        ask: &NarrowedAsk,
        is_cancelled: impl FnMut() -> bool,
    ) -> Result<NarrowedPage, Stopped> {
        narrowed_until(
            &self.concepts,
            &self.project_ids,
            &self.facts,
            ask,
            is_cancelled,
        )
    }

    pub fn concept_count(&self) -> usize {
        self.concepts.len()
    }

    pub fn document_count(&self) -> usize {
        self.documents.len()
    }

    pub fn project_count(&self) -> usize {
        self.projects.len()
    }

    /// Where the document at `position` lies in the folder, as the snapshot wrote it.
    pub fn document_path(&self, position: usize) -> Option<&str> {
        self.documents.file(position)
    }

    /// The slug and the title of the document at `position`, as the snapshot wrote them.
    pub fn document_slug_and_title(&self, position: usize) -> Option<(&str, &str)> {
        self.documents.slug_and_title(position)
    }

    /// The documents palette's rows (`DocumentIndex::rank_until`): the best `limit` of the
    /// documents `kept` lets through, with `bodies` the text of the few the caller read.
    pub fn rank_documents(
        &self,
        query: &str,
        limit: usize,
        kept: impl Fn(usize) -> bool,
        bodies: &BTreeMap<usize, DocumentBody>,
        is_cancelled: impl FnMut() -> bool,
    ) -> Result<Vec<DocumentMatch>, Stopped> {
        self.documents
            .rank_until(query, limit, kept, bodies, is_cancelled)
    }
}

fn text_at(texts: &[String], position: usize) -> String {
    texts.get(position).cloned().unwrap_or_default()
}

fn concept(snapshot: &GraphSnapshot, project_ids: &[Arc<str>], position: usize) -> SearchNode {
    let row = ConceptRow {
        id: text_at(&snapshot.node_ids, position),
        names: snapshot
            .node_names
            .get(position)
            .cloned()
            .unwrap_or_default(),
        summary: text_at(&snapshot.node_summaries, position),
        projects: snapshot
            .node_projects
            .get(position)
            .cloned()
            .unwrap_or_default(),
    };
    let kind = snapshot.node_kinds.get(position).copied();
    search_node(kind.unwrap_or(NodeKind::Other), row, project_ids)
}

/// A concept as the search reads it: the first name is the title, the others its display names
/// in the order the WebView listed them.
fn search_node(kind: NodeKind, row: ConceptRow, project_ids: &[Arc<str>]) -> SearchNode {
    let mut names = row.names.into_iter();
    SearchNode {
        id: row.id,
        kind: kind.as_str().to_string(),
        title: names.next().unwrap_or_default(),
        display: None,
        display_locales: names.collect(),
        summary: Some(row.summary).filter(|summary| !summary.is_empty()),
        project_ids: row
            .projects
            .iter()
            .filter_map(|&project| project_ids.get(project as usize).cloned())
            .collect(),
    }
}

/// Answers `ask` from a prepared revision, asking `is_cancelled` before every
/// [`crate::NODES_PER_CANCELLATION_CHECK`] entries. Search: O(n * k * |name| * |query|), then
/// O(m log m) over m matches, concepts and projects alike; name filter: one pass of the same cost
/// per entry, no sort; near title: O(n * w) over n entries of w words.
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
        Ask::SimilarTitle { list, title, kind } => {
            if *kind == NodeKind::Other {
                return if is_cancelled() {
                    Err(Stopped)
                } else {
                    Ok(Answer::SimilarTitle(None))
                };
            }
            match list {
                NameList::Concepts => closest_name_until(
                    title,
                    kind.as_str(),
                    prepared.concepts.kinds_and_names(),
                    DEFAULT_MIN_SCORE,
                    is_cancelled,
                ),
                NameList::Documents => closest_name_until(
                    title,
                    kind.as_str(),
                    prepared
                        .document_kinds
                        .iter()
                        .map(|kind| kind.as_str())
                        .zip(prepared.documents.titles()),
                    DEFAULT_MIN_SCORE,
                    is_cancelled,
                ),
            }
            .map(Answer::SimilarTitle)
        }
        Ask::Projects {
            query,
            is_hub,
            limit,
        } => prepared
            .projects
            .rank_until(query, *is_hub, *limit, is_cancelled)
            .map(Answer::Projects),
    }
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
