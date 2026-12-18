//! The ontology a vault's documents make: the compiler that reads nodes and edges out of them, the
//! compiled graph, and the answers `compile_ontology` and `query_ontology` give. See `README.md`.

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
mod adjacency;
mod compile_answer;
mod compile_issue;
mod compiled_graph;
mod graph_compiler;
mod graph_hash;
mod graph_recompiler;
mod identity_error;
mod note_graph;
mod query;

pub use compile_answer::{COMPILE_PAGE_MAX, CompileAnswer, CompileRequest, compile_answer};
pub use compile_issue::{CompileIssue, IssueSeverity};
pub use compiled_graph::{
    Alias, Aliases, AmbiguousAlias, CanonicalizationAction, CompiledGraph, Edge, EdgeCounts,
    EdgeId, EdgeView, Node, NodeId, Target,
};
pub use graph_compiler::{compile, merged_uids, valid_uid};
pub use graph_recompiler::recompile;
pub use identity_error::{IdentityError, IdentityFault};
pub use query::{
    AgentBriefAnswer, Direction, FolderHealth, HealthVerdict, LineSpan, MissingDomainLink,
    NodeSort, Operation, OutsideFacts, ProjectHoldings, ProjectMeaningAttachment,
    ProjectMeaningFacts, QueryAnswer, QueryError, QueryRequest, RELATION_TYPE_VALUES,
    SEARCH_BUDGET_MAX, SelectionArguments, SelectionOperation, SelectionRequest, SourceNow,
    StaleSummary, UncertaintyRead, VaultValidationFacts, WalkOperation, WitnessesNow,
    containment_reads, folder_health, is_match_nodes, match_nodes, parse_ignore_patterns,
    project_holdings, project_scope_slugs, run as run_query,
};
