//! The macOS sandbox a fix's commands run in without a card (decision ba95a928): no socket, writes
//! only in the fix's folders, its own object store and what a commit on its branch needs, nothing
//! under the home folder readable but the fix, its repository's `.git` and the toolchains, and
//! remote or merge commands left to the person. The app runs its terminal
//! commands through it, and Atlas's MCP server its `run_in_fix_worktree` tool, from one scope the
//! app finds.

mod end;
mod objects;
mod refusal;
mod run;
mod sandbox;
mod scope;
mod tail;
mod written;

pub use end::{CommandEnd, UNTRUSTED_CODE, UNTRUSTED_LINE, clear_left_lock, guard_git_folders};
pub use refusal::{Refusal, refusal};
pub use run::{Limits, NotRun, Ran, Stopped, run_line};
pub use sandbox::{
    AGENT_CONFIG_NAMES, Program, SANDBOX_PROGRAM, approved_command, private_objects,
    private_objects_in, sandboxed_command, temp_folder,
};
pub use scope::{Hidden, Places, SCOPE_VARIABLE, Scope, command_folder, folder_id};
pub use tail::Tail;
pub use written::{PlainFile, WrittenFolder, remove_tree, untrusted};

/// The MCP tool a fix session runs its commands through, named in the fix and check briefs.
pub const COMMAND_TOOL: &str = "run_in_fix_worktree";

#[cfg(test)]
mod tests;
