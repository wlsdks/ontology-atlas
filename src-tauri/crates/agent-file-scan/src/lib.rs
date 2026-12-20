//! One pass over a repository's agent files. See `README.md`.

#[cfg(test)]
mod bindings_tests;
mod declarations;
pub mod experiments;
mod hooks;
mod projection;
pub mod read_scope;
mod scan;
mod source;
mod tree;

pub use declarations::{
    DeclarationOrigin, ScopeDeclaration, rule_globs, script_path_scopes, workflow_path_filters,
};
pub use hooks::{HookConfigFacts, HookFact, HookScriptRef, HookStatus, hook_script_path};
pub use projection::project;
pub use scan::{
    AgentFileScan, CheckScript, GitHook, NamedText, ScanProgress, ScanStage, ScannedFile,
    SkippedPath, scan_agent_files,
};
pub use source::{AgentFileSource, EntryKind, FolderEntry, Refusal, SkipReason, SourceText};
pub use tree::FileTree;
