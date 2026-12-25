//! Exact reads of a repository's source for the survey's `sourceReads`. See `README.md` for the
//! map of modules.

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
mod call_sites;
mod callees;
mod deciding_lines;
mod declaration_span;
mod declaration_survey;
mod file_outline;
mod import_bindings;
mod kept_declarations;
mod name_scans;
mod opened_file;
mod path_policy;
mod posix_path;
mod product_index;
mod read_environment;
mod read_one;
mod refusal_reason;
mod selector;
mod session_reads;
mod source_evidence;
mod source_lines;
mod source_reads_text;
mod source_row;
mod symbol_context;

pub use file_outline::{FileOutline, OutlineDeclaration, OutlineKind, outline_file};
pub use refusal_reason::RefusalReason;
pub use selector::{
    MAX_SELECTORS, ReadTarget, SelectorRefusal, SourceReadSelector, parse_source_reads,
};
pub use session_reads::{ReadRange, ReadsUnder, SessionReads};
pub use source_evidence::{AGGREGATE_TEXT_BYTES, ReadRequest, read_source_evidence};
pub use source_lines::line_count;
pub use source_reads_text::{fit_source_reads, render_source_reads};
pub use source_row::{
    AskedFor, Callee, CallerSite, ContextPart, ContextRole, NextRead, OmittedPart, OutlineRow,
    ReadRow, Searched, SourceEvidence, SourceRow,
};
