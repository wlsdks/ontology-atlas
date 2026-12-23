//! Search by name, ranked the way the app's palette ranks it: a node's title, display names,
//! summary and id, with Hangul matched as a person types it (a syllable in progress, or initial
//! consonants alone). Pure: no file, no thread, no runtime; the caller holds the index.
//!
//! `tests/parity.rs` holds this crate to the answers the app's TypeScript matchers gave on a
//! frozen corpus (`tests/fixtures/parity-corpus.json`). [`wire`] answers the open folder's
//! requests from the snapshot bytes the WebView sends.

pub mod desk;
mod document_filter;
mod document_rank;
mod hangul;
pub mod narrowing;
mod node_name;
mod ontology_search;
mod project_search;
mod secret_words;
mod similar_title;
mod splice;
mod text;
pub mod wire;

pub use document_filter::{DocumentIndex, SearchDocument};
pub use document_rank::{
    BodySnippet, DocumentBody, DocumentMatch, Mark, body_snippet, strip_frontmatter_block,
};
pub use hangul::{
    HangulMatchRange, chosung_key, contains_hangul, find_hangul_match, is_chosung_query, to_chosung,
};
pub use node_name::{NameMatch, NameQuery, NameTier, NodeNames, id_search_text};
pub use ontology_search::{
    MatchEvidence, MatchField, NODES_PER_CANCELLATION_CHECK, OntologyIndex, SearchFilter,
    SearchHit, SearchNode, SearchPage,
};
pub use project_search::{
    ProjectIndex, ProjectMatch, ProjectMatchSource, ProjectPage, SearchProject,
};
pub use secret_words::{names_a_secret_elsewhere, secret_word_spellings};
pub use similar_title::{
    DEFAULT_MIN_SCORE, SimilarNodeCandidate, SimilarNodeMatch, find_similar_node_by_title,
    find_similar_node_by_title_until,
};
pub use text::normalize_for_match;

/// A search, filter or ranking stopped because its caller's cancellation answered yes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stopped;
