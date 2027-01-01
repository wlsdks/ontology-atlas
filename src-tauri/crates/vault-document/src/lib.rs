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
mod answer_stamp;
mod backlinks;
mod bare_address;
mod body_delivery;
mod body_findings;
mod body_links;
mod body_signature;
mod document;
mod document_answers;
mod document_cache;
mod evidence_limit;
mod evidence_search;
mod for_you;
pub mod frontmatter;
mod kind_census;
mod lead_paragraph;
mod loaded_document;
mod loaded_vault;
mod matched_nodes;
pub mod meaning_wording;
mod named_files;
mod names_of_note;
mod open_lines;
mod query_filter;
mod read_hints;
mod reader_threads;
mod recorded_unknowns;
mod reference_index;
mod relations;
mod relative_path;
mod review;
mod row_document;
pub mod schema;
mod search_needle;
mod search_text;
mod section_items;
mod settled_answers;
mod slug_list;
mod slug_resolution;
pub mod starter_body;
mod title_heading;
mod uncertainty_items;
mod validation;
mod vault_issues;
mod vault_names;
mod walk_notice;

pub use backlinks::{
    AmbiguousReferences, Backlink, BacklinkError, ReferrerTable, names_a_document,
};
pub use bare_address::{bare_address_end, false_address_mark};
pub use body_delivery::{
    BodyDelivery, BodyInfo, BodyMode, EXCERPT_MAX_CHARS, FULL_BODY_MAX_CHARS,
    FULL_BODY_MAX_DOCUMENTS, SUMMARY_MAX_CHARS, describe_body_delivery, summary_excerpt,
};
pub use body_findings::{BodyFinding, MERGED_PATH_LINE, body_findings, is_merged_path_line};
/// For the graph crate, which reads bodies on these threads and reaches `confined-files` only
/// through this crate.
pub use confined_files::background_worker_count;
pub use document::{Document, RawShape};
pub use document_answers::{
    AnswerPassage, AskedQuestion, DocumentAnswers, document_answers, document_answers_in,
    question_lines,
};
pub use document_cache::{CacheCounts, DocumentCache};
pub use evidence_search::{EvidenceHit, EvidenceQuery, MatchedIn, search_evidence};
pub use for_you::{
    ANSWERED_DOCUMENTS_MAX, ConceptLabel, ForYouRows, KeptQuestion, KeptRow, QuestionRow,
    concept_name_in, for_you_row_count, for_you_rows, for_you_rows_in,
};
pub use kind_census::{KindCensus, KindCounts, kind_census};
pub use lead_paragraph::{LeadParagraph, lead_paragraph};
pub use loaded_document::{DisplayTitle, FileReadError, LoadedDocument, body_reads};
pub use loaded_vault::{LoadedVault, NamedReadError};
pub use matched_nodes::{MatchFilter, MatchedNode, is_in_domain, match_nodes_from_files};
pub use named_files::{files_told_from, named_files};
pub use names_of_note::NoteBefore;
pub use open_lines::{NamedDomain, OpenDomain, OpenLine, OpenLines, open_lines, open_lines_in};
pub use query_filter::{CreatedBy, FilterError, QueryFilter, created_by_is, kind_is, value_equals};
pub use read_hints::{GrowthHint, Reference, slug_not_found_hint};
pub use recorded_unknowns::{
    RecordedUnknownCounts, RecordedUnknowns, UnknownRow, recorded_unknown_counts,
    recorded_unknowns, recorded_unknowns_in,
};
pub use reference_index::{
    MatchedBy, Names, ONTOLOGY_SLUG_PREFIXES, ReferenceIndex, Resolution, is_code_path, nfc,
    tail_of,
};
pub use relations::{
    NeighborRef, dependency_refs, neighbor_refs, normalized_refs, relation_note_for,
};
pub use relative_path::path_from_folder;
pub use review::{Review, describe_review};
pub use row_document::{RowDocument, UnverifiedLine};
pub use search_text::title_terms;
pub use settled_answers::{
    SETTLED_ANSWERS_MAX, SettledAnswer, settled_answers, settled_answers_in,
};
pub use slug_list::SlugList;
pub use slug_resolution::{
    AmbiguousName, find_graph_references, resolve_uid, suggest_similar_slugs,
};
pub use title_heading::{first_heading, recorded_titles};
pub use uncertainty_items::{UncertaintyItem, UnknownState, is_not_mapped_line, uncertainty_items};
pub use validation::{Issue, Severity, validate_document, validate_frontmatter};
pub use vault_issues::{
    DuplicateClaims, TreeParents, VaultIssueCounts, VaultIssues, VaultNote, count_vault_issues,
};
pub use vault_names::VaultNames;
pub use walk_notice::{VaultWalk, vault_walk};
