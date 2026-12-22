//! Which sign-in a Claude conversation started now would use, answered by reading alone, so a
//! screen that opens leaves nothing on this computer.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

#[cfg(target_os = "macos")]
use super::credential_mirror::claude_credentials_service;
use super::credential_mirror::{a_profile_login_would_be_copied, terminal_login_is_copyable};
#[cfg(target_os = "macos")]
use super::keychain::{Lookup, look_up};
use super::{isolation_for, probe_isolated_logged_out, sign_in, signed_in_here};

/// The sign-in a conversation started now would use.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum CurrentLogin {
    /// None: the conversation would open and be refused.
    SignedOut,
    /// The one the person made for Atlas.
    App,
    /// The terminal's, already copied or copied when the conversation starts.
    Terminal,
}

/// Where Claude Code is and what it may ask.
#[derive(Clone, Copy)]
pub(crate) struct ClaudeFolder<'a> {
    pub cli: &'a Path,
    pub app_data_dir: &'a Path,
    pub path_env: &'a str,
}

impl ClaudeFolder<'_> {
    fn dir(&self) -> PathBuf {
        config_dir(self.app_data_dir)
    }

    /// Whether Atlas's own folder is signed in now, whatever the terminal says; `None` when
    /// `claude` gives no answer.
    pub(crate) fn signed_in(&self) -> Option<bool> {
        let dir = self.dir();
        // Asked about a folder that holds no login, `claude` would only make its files there.
        if holds_login(&dir) == Some(false) || !dir.is_dir() {
            return Some(false);
        }
        probe_isolated_logged_out(self.cli, &dir, self.path_env).map(|logged_out| !logged_out)
    }

    /// `terminal_signed_in` is the terminal's own answer, asked only when the folder does not say
    /// yes. `None` when the folder keeps a login and `claude` gives no answer about it.
    pub(crate) fn current_login(
        &self,
        home: Option<&Path>,
        terminal_signed_in: impl FnOnce() -> Option<bool>,
    ) -> Option<CurrentLogin> {
        let dir = self.dir();
        let in_folder = self.signed_in();
        if in_folder == Some(true) {
            return Some(if signed_in_here(&dir) {
                CurrentLogin::App
            } else {
                CurrentLogin::Terminal
            });
        }
        // A start leaves the terminal's login out of all three: one made here stays even when it
        // lapsed, one being made must not be written over, and one that could not be copied would
        // open a conversation that cannot answer.
        let folder_alone = signed_in_here(&dir) || sign_in::is_running(&dir) || copy_failed(&dir);
        let from_terminal = !folder_alone
            && home.is_some_and(|home| {
                (terminal_signed_in() == Some(true)
                    && terminal_login_is_copyable(home) != Some(false))
                    || a_profile_login_would_be_copied(home)
            });
        if from_terminal {
            Some(CurrentLogin::Terminal)
        } else {
            in_folder.map(|_| CurrentLogin::SignedOut)
        }
    }
}

fn config_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("agent-config").join("claude-acp")
}

/// Whether Atlas's folder keeps a sign-in for `runtime_id`, a copied or linked one included, so
/// Remove has something to delete.
pub(crate) fn holds_app_login(runtime_id: &str, app_data_dir: &Path) -> bool {
    isolation_for(runtime_id).is_some_and(|spec| holds_login(&spec.dir(app_data_dir)) == Some(true))
}

/// `None` when only the keychain could say, and it does not.
#[cfg_attr(
    not(target_os = "macos"),
    expect(
        clippy::unnecessary_wraps,
        reason = "only a keychain can leave the question unanswered"
    )
)]
fn holds_login(config_dir: &Path) -> Option<bool> {
    let in_the_folder = std::fs::symlink_metadata(config_dir.join(".credentials.json")).is_ok()
        || signed_in_here(config_dir);
    #[cfg(target_os = "macos")]
    if !in_the_folder {
        return match look_up(&claude_credentials_service(config_dir)) {
            Lookup::Present => Some(true),
            Lookup::Absent => Some(false),
            Lookup::Unanswered => None,
        };
    }
    Some(in_the_folder)
}

/// The folders the terminal's login could not be copied into since Atlas started: until a copy
/// works, only the folder itself is asked.
static COPY_FAILED: Mutex<Option<HashSet<PathBuf>>> = Mutex::new(None);

fn copy_failed(config_dir: &Path) -> bool {
    COPY_FAILED
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .as_ref()
        .is_some_and(|folders| folders.contains(config_dir))
}

pub(super) fn note_copy(config_dir: &Path, worked: bool) {
    let mut slot = COPY_FAILED.lock().unwrap_or_else(PoisonError::into_inner);
    let folders = slot.get_or_insert_default();
    if worked {
        folders.remove(config_dir);
    } else {
        folders.insert(config_dir.to_path_buf());
    }
}

#[cfg(all(test, unix))]
mod tests;
