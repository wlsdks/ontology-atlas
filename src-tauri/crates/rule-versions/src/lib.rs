//! What Claude Code reads at the root of a project, saved as numbered copies, and one of them laid into the
//! worktree of a task beside the project's own files, which that run then leaves out.
//!
//! A copy holds text an agent only reads: never permissions, hooks or settings, so no pick takes a guard away.

mod brought_in;
#[cfg(unix)]
mod laid;
#[cfg(not(unix))]
#[path = "laid_elsewhere.rs"]
mod laid;
mod left_out;
mod rules;
mod store;

pub use laid::{Laid, NotLaid, clear_left, lay};
pub use left_out::files_to_leave_out;
pub use rules::{NotRead, Rules, WhyNotRead};
pub use store::{
    NotKept, OfAProject, RuleVersions, SavedVersion, Unusable, UsualAnswer, VersionNumber,
};

/// Whether a copy can be laid on this system.
pub const IS_SUPPORTED_HERE: bool = cfg!(unix);

/// Where the copy lies, below the worktree. Claude Code reads every Markdown file below `.claude/rules`.
pub const PLACE: [&str; 3] = [".claude", "rules", "atlas-version"];
