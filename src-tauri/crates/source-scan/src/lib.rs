//! Files under a source root, read for what they say about the meaning recorded beside them.
//!
//! - Staleness: when a cited path last changed ([`path_dating`]), what a cited file said then and
//!   says now ([`evidence_texts`]), and where a folder lies inside its repository
//!   ([`folder_placement`]).
//! - Imports: every source file below a root read from its syntax tree, placed on the files and
//!   packages it names, judged against the vault's `depends_on` edges ([`import_scan`],
//!   [`import_reconciliation`], [`import_review`], [`import_focus`]).
//! - Architecture: those edges against a profile's layers and rules ([`architecture_profile`],
//!   [`architecture_conformance`]).
//!
//! Declarations ([`source_outline`]) are read from the same trees. Evidence search joins as its tool is ported.
//!
//! The crate runs `git` only through `hardened-git` and reads files only through
//! `confined-files`, so the app and the MCP server share one implementation of each rule.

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
mod architecture_conformance;
mod architecture_profile;
mod autotools_c;
mod batch_reading;
mod bounded_parse;
mod carried_dates;
mod comparable_code;
mod config_json;
mod evidence_texts;
mod file_reading;
mod folder_placement;
mod go_imports;
mod import_coverage;
mod import_delivery;
mod import_edges;
mod import_focus;
mod import_reconciliation;
mod import_review;
mod import_rollup;
mod import_scan;
mod jvm_declarations;
mod jvm_resolution;
mod kept_readings;
mod module_grouping;
mod moved_files;
mod one_line_per_row;
mod path_dating;
mod path_facts;
mod path_pattern;
#[cfg(test)]
mod planted_tree;
mod python_imports;
mod python_resolution;
mod rust_dependencies;
mod rust_resolution;
mod script_imports;
mod script_resolution;
mod source_language;
mod source_outline;
mod source_scan_error;
mod source_stamp;
mod source_walk;
mod tsconfig_aliases;
mod workspace_packages;

pub use carried_dates::{Carried, CarriedOn, KnownPath, carry_dates};
pub use evidence_texts::{
    EvidenceFiles, EvidenceReading, EvidenceRequest, MAX_EVIDENCE_PAIRS, read_evidence_pairs,
};
pub use folder_placement::{FolderPlacementError, PlacedFolder, place_folder};
pub use moved_files::{MoveTrail, MovedFile, follow_moves, trace_moves};
pub use path_dating::{
    CrowdedDates, DATING_WINDOW_COMMITS, Dating, DatingCommit, HeldBytes, MAX_DATED_PATHS,
    PathDate, WantedPath, date_crowded_folders, date_folder, date_paths, date_recently_touched,
    read_path_dates,
};

pub use architecture_conformance::{
    ArchitectureBrief, Conformance, ConformanceStatus, MeasuredSource, MeasuredStamp, MeasuredTool,
    build_architecture_brief, evaluate_architecture_conformance,
};
pub use architecture_profile::{
    ArchitectureProfile, ProfileDocument, find_architecture_profiles, parse_architecture_profile,
};
pub use bounded_parse::{ParseLimits, ParseRefusal, ParsedSource, Visit, parse_bounded, walk};
pub use comparable_code::comparable_code;
pub use go_imports::GoPackageEvidence;
pub use import_coverage::ImportCoverage;
pub use import_delivery::{
    AUTOMATIC_LIMIT_BYTES, CompactDelivery, Delivery, DeliveryRefusal, ModeArguments, ReviewMode,
    choose_automatic_import_delivery, resolve_import_review_mode,
};
pub use import_edges::{
    ExternalImport, ImportEdge, ImportKind, ImportUsage, SourceRole, UnresolvedImport,
    UnresolvedReason,
};
pub use import_focus::{
    DEFAULT_FOCUS_LIMIT, FocusDirection, FocusRequest, ImportImpactFocus, MAX_FOCUS_LIMIT,
    build_import_impact_focus,
};
pub use import_reconciliation::{
    Reconciliation, ReconciliationSummary, VaultEdge, VaultFacts, reconcile_import_edges,
    summarize_reconciliation,
};
pub use import_review::{NextRelationReview, build_next_relation_review};
pub use import_scan::{
    DEFAULT_MAX_FILES, ImportScan, ImportScanOptions, ModuleEdge, SOURCE_FILE_MAX_BYTES,
    scan_imports,
};
pub use source_language::{SourceLanguage, extension_of, extension_of_file};
pub use source_outline::{
    Declaration, DeclarationKind, OUTLINE_DECLARATION_LIMIT, Outline, outline_parsed,
    outline_signature, outline_text, rust_impl_subject, rust_subject_of,
};
pub use source_scan_error::{ScanErrorCode, SourceScanError};
pub use source_stamp::{GitSourceState, read_git_source_state};
pub use source_walk::{
    DEFAULT_IGNORE, Entry, Flow, IgnoredNames, WalkLimits, WalkReport, is_module_extension,
    list_source_files, walk_sorted,
};
pub use tsconfig_aliases::is_script_config_name;
pub use workspace_packages::{
    DeclaredMember, WorkspaceDiscovery, WorkspacePackage, declared_workspace_members,
};
