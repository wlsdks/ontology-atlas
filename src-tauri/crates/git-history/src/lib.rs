//! What a repository's history tells: its commits and releases, what a remote holds that this computer
//! does not, what GitHub's checks and deployments say of them, what was merged since a person looked, and
//! the question a model answers about it. How the open folder stands in its repository is told here too,
//! and so is the start of one: `git init` on a person's press, and a project cloned or made in a new folder.
//!
//! It stands on what a change may show (`shown-changes`) and on the runs of Git (`git-calls`), and not on
//! the code that commits, discards or pulls.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test makes its repository with the plain Git"
    )
)]

#[cfg(test)]
use test_git_settings as _;

mod branch_tree;
mod briefing;
pub mod commands;
mod commits;
mod enclosing;
mod github_checks;
mod incoming;
mod new_project;
pub mod operations;
pub mod reads;
mod releases;
mod repository_history;
mod repository_refs;
mod setup;
mod status;
#[cfg(test)]
mod test_support;

use git_calls::{
    base_line, bounded_read, classify, code_sources, repo, runner, turn, worktree_places,
};

// What does a question about sources need of the agent's tools?

/// How the tool replies in a body about to leave are found. The root passes it in, as their owner stands
/// beside this crate.
pub use briefing::source_model::ToolReplies;
pub use new_project::NewProjects;
