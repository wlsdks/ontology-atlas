//! What Atlas kept for an agent in a folder of its own, from the time it held the conversations itself:
//! where that folder is, which past chats stay in it, and how the rest of it goes.

mod copied_sign_in;
mod keychain;
mod login_lock;
mod removal;
mod sign_in_mark;

#[cfg(target_os = "macos")]
pub use copied_sign_in::end_copy_at_start;
pub use keychain::KEYCHAIN_STANDS_IN;
#[cfg(all(target_os = "macos", test))]
pub(crate) use keychain::test_support as test_keychain;
pub(crate) use login_lock::hold_login;
pub(crate) use removal::{
    KeptSignIn, NotRemoved, PASSWORD_DIALOG_TIME, chatted_before, clear_app_folder, gone, kept_for,
    remove_tree,
};

use std::path::{Path, PathBuf};

/// Ends a start of the app that a build for tests left behind (`cargo build --all-targets`): it would
/// say that a sign-in is gone while the keychain keeps it.
pub fn refuse_the_keychain_of_a_test() {
    let stands_in = KEYCHAIN_STANDS_IN;
    assert!(
        !stands_in,
        "this build is for tests and asks no keychain: start the app with `pnpm desktop:dev`"
    );
}

/// The folder Atlas kept for one agent.
#[derive(Debug, Clone, Copy)]
pub(crate) struct IsolationSpec {
    pub id: &'static str,
    /// Where the tool keeps the folder's sign-in when no keychain does. Codex's is a link to the
    /// terminal's; Claude's is Claude's own.
    pub credentials_file: &'static str,
    /// What the agent keeps its conversations in, and lists them from. Remove and Reconnect leave
    /// these and delete everything else, so a file nobody listed here never keeps an account.
    pub chats: &'static [&'static str],
}

impl IsolationSpec {
    pub(crate) fn dir(&self, app_data_dir: &Path) -> PathBuf {
        app_data_dir.join("agent-config").join(self.id)
    }

    fn links_terminal_login(&self) -> bool {
        self.id == "codex-acp"
    }

    /// Claude Code on macOS keeps a login in a keychain item named after the folder; Codex keeps
    /// its own in the folder's file.
    #[cfg(target_os = "macos")]
    fn keeps_login_in_keychain(&self) -> bool {
        self.id == "claude-acp"
    }
}

/// Where Claude keeps the chats that Atlas held itself.
pub fn home_of_adapter_chats(app_data_dir: &Path) -> Option<PathBuf> {
    isolation_for("claude-acp").map(|of_claude| of_claude.dir(app_data_dir))
}

const ISOLATION: &[IsolationSpec] = &[
    IsolationSpec {
        id: "claude-acp",
        credentials_file: ".credentials.json",
        chats: &["projects"],
    },
    IsolationSpec {
        id: "codex-acp",
        credentials_file: "auth.json",
        // Codex builds the rest (`state_<n>.sqlite`) again from these; a chat's name is only in the
        // index.
        chats: &["sessions", "archived_sessions", "session_index.jsonl"],
    },
];

pub(crate) fn isolation_for(id: &str) -> Option<&'static IsolationSpec> {
    ISOLATION.iter().find(|s| s.id == id)
}

pub(crate) fn agents_with_a_linked_sign_in() -> impl Iterator<Item = &'static IsolationSpec> {
    ISOLATION.iter().filter(|spec| spec.links_terminal_login())
}

/// Whether an earlier Atlas signed this agent in for itself. Codex used the terminal's sign-in.
pub(crate) fn atlas_kept_a_sign_in(runtime_id: &str) -> bool {
    isolation_for(runtime_id).is_some_and(|spec| !spec.links_terminal_login())
}

#[cfg(test)]
mod tests;
