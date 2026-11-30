//! Search by name, ranked the way the app's palette ranks it: a node's title, display names,
//! summary and id, with Hangul matched as a person types it (a syllable in progress, or initial
//! consonants alone). Pure: no file, no thread, no runtime; the caller holds the index.
//!
//! `tests/parity.rs` holds this crate to the app's TypeScript matcher on a captured corpus.

mod hangul;
mod node_name;
mod ontology_search;
mod project_search;
mod similar_title;
mod text;

pub use hangul::{
    chosung_key, contains_hangul, find_hangul_match, is_chosung_query, to_chosung, HangulMatchRange,
};
pub use node_name::{id_search_text, NameMatch, NameQuery, NameTier, NodeNames};
pub use ontology_search::{
    is_path_like_title, MatchEvidence, MatchField, OntologyIndex, SearchFilter, SearchHit,
    SearchNode, SearchPage, NODES_PER_CANCELLATION_CHECK,
};
pub use project_search::{rank_project_matches, ProjectMatch, ProjectMatchSource, SearchProject};
pub use similar_title::{
    find_similar_node_by_title, SimilarNodeCandidate, SimilarNodeMatch, DEFAULT_MIN_SCORE,
};
pub use text::normalize_for_match;
