//! What Claude Code reads at the root of a project, saved as numbered copies, and one of them laid into the
//! worktree of a task beside the project's own files, which that run then leaves out.
//!
//! A copy holds text an agent only reads: never permissions, hooks or settings, so no pick takes a guard away.

#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        reason = "a test makes its project, and the links in it, with the plain file calls"
    )
)]

mod brought_in;
mod laid;
mod left_out;
mod read_locks;
mod rules;
mod store;

pub use confined_files::{LaidFolder, NotLaid};
pub use laid::{clear_in_turn, clear_left, has_copy, hold_again, lay};
pub use left_out::{files_of_the_copy, files_to_leave_out};
pub use read_locks::ReadLocks;
pub use rules::{NotRead, Rules, WhyNotRead};
pub use store::{
    NotKept, OfAProject, RuleVersions, SavedVersion, Unusable, UsualAnswer, VersionNumber,
};

/// Whether a copy can be laid on this system.
pub const IS_SUPPORTED_HERE: bool = cfg!(unix);

/// Where the copy lies, below the worktree. Claude Code reads every Markdown file below `.claude/rules`.
pub static PLACE: [&str; 3] = [".claude", "rules", "atlas-version"];
