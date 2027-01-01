//! The code folder a project node describes. See `README.md`.

#[cfg(test)]
mod bindings_tests;
mod competency_evidence;
mod composed_name;
mod folder_state;
mod git_state;
mod ordered_json;
mod pinned_citation;
mod probe_error;
mod project_graph_hash;
mod screen_source;
mod source_bindings;
mod source_digest;
mod source_folder_inference;
mod source_inventory_limits;
mod source_probe;
mod source_range_citation;
mod source_receipt;
mod source_receipt_view;
mod source_vocabulary;
mod source_witnesses;
mod vault_exclusion;

pub use competency_evidence::{
    COMPETENCY_HEADING, competency_evidence_citations, competency_evidence_paths,
    competency_heading_starts, competency_section_end,
};
pub use git_state::{NoRepository, find_git_root};
pub use ordered_json::OrderedJson;
pub use pinned_citation::pinned_citation_verifier;
pub use probe_error::ProbeError;
pub use project_graph_hash::project_graph_hash;
pub use screen_source::{
    DeclaredGraph, DeclaredSource, GoneProjectSource, ProjectSourceActionId, ProjectSourceBinding,
    ProjectSourceBindings, ProjectSourceCurrentness, ProjectSourceFailure, ProjectSourceGap,
    ProjectSourceGapId, ProjectSourceMeasurement, ProjectSourceNextAction, ProjectSourceReadStatus,
    ProjectSourceReading, ProjectSourceRepair, ProjectSourceScope, ProjectSourceStatus,
    ProjectSourceView, ProposalConfidence, ProposalSupport, ProposedProjectSource, ScopeDocument,
    SourceFolderStanding, declared_source, measure_project_source, propose_project_source,
    read_project_source, read_project_source_bindings,
};
pub use source_bindings::{
    BindingWriteFailure, BindingsRead, NewBinding, Removal, SOURCE_STATE_RELATIVE_PATH,
    StoredBinding, read_source_bindings, remove_source_bindings, write_source_binding,
};
pub use source_digest::source_digest;
pub use source_folder_inference::{
    InferenceMarker, InferredFolder, infer_source_folder, is_root_or_home, is_too_wide_to_infer,
    repository_to_infer,
};
pub use source_inventory_limits::{
    SOURCE_INVENTORY_MAX_DEPTH, SOURCE_INVENTORY_MAX_HASH_BYTES, SOURCE_INVENTORY_VERSION,
    SOURCE_PRUNE_DIR_NAMES,
};
pub use source_probe::{SourceKind, SourceProbe, inspect_project_source};
pub use source_range_citation::{
    SourceRangeCitation, is_persistable_evidence_reference, is_persistable_path_witness,
    is_persistable_relative_path, parse_source_range_citation,
};
pub use source_receipt::{
    ActionRef, Diagnostics, GapRef, MintInput, SOURCE_RECEIPT_VERSION, SourceReceipt, Witness,
    WitnessSummary, mint_source_receipt, witness_inventory_paths,
};
pub use source_receipt_view::{LiveWitnessCheck, SourceView, read_source_view, sanitize_receipt};
pub use source_vocabulary::{SOURCE_ACTION_IDS, SOURCE_GAP_IDS, is_action_id, is_gap_id};
pub use source_witnesses::{
    LooseElement, WitnessClaim, derive_witness_claims, derive_witness_claims_with_body,
    normalized_witness_path,
};
pub use vault_exclusion::{excluded_vault_folder, filter_status, vault_folder_inside};
