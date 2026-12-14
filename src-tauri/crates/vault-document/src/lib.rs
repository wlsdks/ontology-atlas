//! A vault's Markdown files as documents: frontmatter read by Atlas's own reader, the body, and
//! the bytes of every part, so a later write changes only the lines it means to; and the plain reads
//! over them. See `README.md` for where each part lives.

// Lints that catch a wasted copy, a needless allocation or a value built when it is not used;
// kept on here for good.
#![warn(
    clippy::redundant_clone,
    clippy::assigning_clones,
    clippy::needless_collect,
    clippy::format_push_string,
    clippy::format_collect,
    clippy::or_fun_call,
    clippy::large_stack_arrays,
    clippy::implicit_clone,
    clippy::option_option,
    clippy::needless_pass_by_ref_mut
)]
mod backlinks;
mod body_delivery;
mod body_findings;
mod body_links;
mod body_signature;
mod document;
mod document_cache;
mod evidence_limit;
mod evidence_search;
pub mod frontmatter;
mod kind_census;
mod loaded_document;
mod loaded_vault;
mod matched_nodes;
pub mod meaning_wording;
mod near_titles;
mod query_filter;
mod read_hints;
mod reader_threads;
mod recorded_unknowns;
mod reference_index;
mod relations;
mod review;
pub mod schema;
mod search_needle;
mod search_text;
mod slug_list;
mod slug_resolution;
pub mod starter_body;
mod uncertainty_items;
mod validation;
mod vault_issues;
mod vault_names;
mod walk_notice;

pub use backlinks::{AmbiguousReferences, Backlink, ReferrerTable};
pub use body_delivery::{
    describe_body_delivery, summary_excerpt, BodyDelivery, BodyInfo, BodyMode, EXCERPT_MAX_CHARS,
    FULL_BODY_MAX_CHARS, FULL_BODY_MAX_DOCUMENTS, SUMMARY_MAX_CHARS,
};
pub use body_findings::{body_findings, BodyFinding};
/// For the graph crate, which reads bodies on these threads and reaches `confined-files` only
/// through this crate.
pub use confined_files::background_worker_count;
pub use document::{Document, RawShape};
pub use document_cache::{CacheCounts, DocumentCache};
pub use evidence_search::{search_evidence, EvidenceHit, EvidenceQuery, MatchedIn};
pub use kind_census::{kind_census, KindCensus, KindCounts};
pub use loaded_document::{body_reads, DisplayTitle, FileReadError, LoadedDocument};
pub use loaded_vault::{LoadedVault, NamedReadError};
pub use matched_nodes::{match_nodes_from_files, MatchFilter, MatchedNode};
pub use near_titles::{near_titles, NearTitle};
pub use query_filter::{FilterError, QueryFilter};
pub use read_hints::{
    evidence_zero_hits_hint, query_zero_rows_hint, slug_not_found_hint, GrowthHint, Reference,
};
pub use recorded_unknowns::{
    recorded_unknown_counts, recorded_unknowns, RecordedUnknownCounts, RecordedUnknowns, UnknownRow,
};
pub use reference_index::{MatchedBy, Names, ReferenceIndex, Resolution};
pub use relations::{
    dependency_refs, neighbor_refs, normalized_refs, relation_note_for, NeighborRef,
};
pub use review::{describe_review, Review};
pub use search_text::title_terms;
pub use slug_list::SlugList;
pub use slug_resolution::{
    find_graph_references, resolve_uid, suggest_similar_slugs, AmbiguousName,
};
pub use uncertainty_items::{is_not_mapped_line, uncertainty_items, UncertaintyItem, UnknownState};
pub use validation::{validate_document, Issue, Severity};
pub use vault_issues::{count_vault_issues, DuplicateClaims, VaultIssues};
pub use vault_names::VaultNames;
pub use walk_notice::{vault_walk, VaultWalk};
