//! The macOS sandbox a fix's commands run in without a card (decision ba95a928): no socket, writes
//! only in the fix's folders and what a commit on its branch needs, credentials and Atlas's own
//! data unreadable, and remote or merge commands left to the person. The app runs its terminal
//! commands through it, and Atlas's MCP server its `run_in_fix_worktree` tool, from one scope the
//! app finds.

mod refusal;
mod run;
mod sandbox;
mod scope;
mod tail;

pub use refusal::{Refusal, refusal};
pub use run::{Limits, NotRun, Ran, Stopped, run_line};
pub use sandbox::{Program, SANDBOX_PROGRAM, approved_command, sandboxed_command, temp_folder};
pub use scope::{Hidden, Places, SCOPE_VARIABLE, Scope, command_folder};
pub use tail::Tail;

/// The MCP tool a fix session runs its commands through, named in the fix and check briefs.
pub const COMMAND_TOOL: &str = "run_in_fix_worktree";

#[cfg(test)]
mod tests;
