//! Which sign-in a Claude conversation started now would use. A screen asks this when it opens, so
//! nothing is copied or changed here; `claude` may refresh its own files when asked.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
#[cfg(target_os = "macos")]
use std::time::Duration;
use std::time::Instant;

#[cfg(target_os = "macos")]
use super::credential_mirror::claude_credentials_service;
use super::credential_mirror::{a_profile_login_would_be_copied, terminal_login_is_copyable};
#[cfg(target_os = "macos")]
use super::keychain::{Lookup, look_up};
use super::login_lock::ask_about;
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
    /// One that signs in every folder of this computer, so it needs no copy: a Console profile in
    /// the home folder, or an organization's managed settings.
    Computer,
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
    /// `claude` gives no answer, or the folder's login is being deleted.
    pub(crate) fn signed_in(&self) -> Option<bool> {
        let dir = self.dir();
        // Asked about a folder that holds no login, `claude` would only make its files there.
        if holds_login(&dir) == Some(false) || !dir.is_dir() {
            return Some(false);
        }
        let _asking = ask_about(&dir)?;
        probe_isolated_logged_out(self.cli, &dir, self.path_env).map(|logged_out| !logged_out)
    }

    /// `terminal_signed_in` is the terminal's own answer, asked only when the folder does not say
    /// yes. `None` when a login may be here and `claude` gives no answer about it.
    pub(crate) fn current_login(
        &self,
        home: Option<&Path>,
        terminal_signed_in: impl FnOnce() -> Option<bool>,
    ) -> Option<CurrentLogin> {
        let dir = self.dir();
        let in_folder = self.signed_in();
        let made_here = signed_in_here(&dir);
        if in_folder == Some(true) {
            return Some(if made_here {
                CurrentLogin::App
            } else {
                CurrentLogin::Terminal
            });
        }
        // One made here stays the person's choice even when it lapsed, and one being made must not
        // be written over, so nothing else answers for either.
        if !made_here && !sign_in::is_running(&dir) {
            let terminal = terminal_signed_in();
            // A login that could not be copied would open a conversation that cannot answer.
            if let Some(home) = home.filter(|_| !copy_failed(&dir)) {
                if terminal == Some(true) && terminal_login_is_copyable(home) != Some(false)
                    || a_profile_login_would_be_copied(home)
                {
                    return Some(CurrentLogin::Terminal);
                }
                if terminal.is_none() && terminal_login_is_copyable(home) == Some(true) {
                    return None;
                }
            }
            if terminal == Some(true) && self.signed_in_everywhere()? {
                return Some(CurrentLogin::Computer);
            }
        }
        in_folder.map(|_| CurrentLogin::SignedOut)
    }

    /// Asked of an empty folder, which no login of its own can answer for, and not of Atlas's,
    /// because `claude` makes files wherever it is asked.
    fn signed_in_everywhere(&self) -> Option<bool> {
        let empty = tempfile::tempdir().ok()?;
        probe_isolated_logged_out(self.cli, empty.path(), self.path_env)
            .map(|logged_out| !logged_out)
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
pub(super) fn holds_login(config_dir: &Path) -> Option<bool> {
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

/// How a session start's copy of the terminal's login went.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum CopyOutcome {
    Worked,
    /// The keychain did not take it at this moment; it may a minute later.
    #[cfg(target_os = "macos")]
    KeychainRefused(Instant),
    /// The file could not be linked, which the next start cannot change.
    NotLinked,
}

/// How long a keychain's refusal counts. Only a start tries the copy again, and none is offered
/// while it counts.
#[cfg(target_os = "macos")]
const REFUSAL_COUNTS: Duration = Duration::from_mins(1);

impl CopyOutcome {
    fn failed(
        self,
        #[cfg_attr(
            not(target_os = "macos"),
            expect(unused_variables, reason = "only macOS keeps a login in a keychain")
        )]
        now: Instant,
    ) -> bool {
        match self {
            Self::Worked => false,
            #[cfg(target_os = "macos")]
            Self::KeychainRefused(at) => now.saturating_duration_since(at) < REFUSAL_COUNTS,
            Self::NotLinked => true,
        }
    }
}

/// The last copy into each folder since Atlas started: while one counts as failed, the terminal's
/// login does not answer for the folder.
static COPIES: Mutex<Option<HashMap<PathBuf, CopyOutcome>>> = Mutex::new(None);

fn copy_failed(config_dir: &Path) -> bool {
    COPIES
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .as_ref()
        .and_then(|copies| copies.get(config_dir))
        .is_some_and(|copy| copy.failed(Instant::now()))
}

pub(super) fn note_copy(config_dir: &Path, copy: CopyOutcome) {
    COPIES
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get_or_insert_default()
        .insert(config_dir.to_path_buf(), copy);
}

#[cfg(all(test, unix))]
mod tests;
