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
    HangulMatchRange, chosung_key, contains_hangul, find_hangul_match, is_chosung_query, to_chosung,
};
pub use node_name::{NameMatch, NameQuery, NameTier, NodeNames, id_search_text};
pub use ontology_search::{
    MatchEvidence, MatchField, NODES_PER_CANCELLATION_CHECK, OntologyIndex, SearchFilter,
    SearchHit, SearchNode, SearchPage, is_path_like_title,
};
pub use project_search::{ProjectMatch, ProjectMatchSource, SearchProject, rank_project_matches};
pub use similar_title::{
    DEFAULT_MIN_SCORE, SimilarNodeCandidate, SimilarNodeMatch, find_similar_node_by_title,
};
pub use text::normalize_for_match;
