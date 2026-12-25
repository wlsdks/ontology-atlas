//! Remove and Reconnect both delete what a conversation runs on. Here they agree on what must not
//! run meanwhile, in which order it is held, and how a press that did not finish is told.

use std::path::{Component, Path};
use std::time::Duration;

use tauri::Manager;

use crate::acp::install::adapter::AdapterFetches;
use crate::acp::install::setup::jobs::SetupJobs;
use crate::acp::isolation::{self, NotRemoved};
use crate::acp::session::{AcpSessions, BusyChat};

/// Why the press did not finish. The page matches `code`.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(
    tag = "code",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum Why {
    Unsupported,
    /// This agent's program, Node.js or connector is being installed. Nothing was touched.
    Installing {
        runtime_id: String,
    },
    /// A conversation works, starts or waits for the person in `folder`. Nothing was touched.
    Busy {
        folder: String,
    },
    /// A conversation that should have ended did not, so nothing was deleted.
    ChatStillRunning {
        detail: String,
    },
    /// The sign-in is, or may be, still stored, and so is everything deleted after it.
    SignInKept {
        by: KeptBy,
        detail: String,
    },
    /// The sign-in is gone; what `detail` names is not.
    LeftBehind {
        detail: String,
    },
    Failed {
        detail: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum KeptBy {
    #[cfg(target_os = "macos")]
    Keychain,
    /// The sign-in's own file, or a `claude` still asked about it, which could write it again.
    File,
    /// The browser sign-in did not end, so its login could still arrive.
    Browser,
}

/// What the page is told about a press that did not finish.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NotCleared {
    #[serde(flatten)]
    pub why: Why,
    /// Open conversations were ended before it failed.
    pub chats_ended: bool,
}

impl From<Why> for NotCleared {
    fn from(why: Why) -> Self {
        Self {
            why,
            chats_ended: false,
        }
    }
}

impl From<NotRemoved> for Why {
    fn from(kept: NotRemoved) -> Self {
        let detail = kept.to_string();
        match kept {
            #[cfg(target_os = "macos")]
            NotRemoved::KeychainUnanswered | NotRemoved::KeychainRefused => Self::SignInKept {
                by: KeptBy::Keychain,
                detail,
            },
            NotRemoved::SignIn(_) => Self::SignInKept {
                by: KeptBy::File,
                detail,
            },
            NotRemoved::Leftover(_) => Self::LeftBehind { detail },
        }
    }
}

/// What of the app could be using what is about to go.
#[derive(Clone, Copy)]
pub(crate) struct Users<'a> {
    pub sessions: &'a AcpSessions,
    pub setups: &'a SetupJobs,
    pub fetches: &'a AdapterFetches,
}

impl<'a> Users<'a> {
    pub(crate) fn of(app: &'a tauri::AppHandle) -> Self {
        Self {
            sessions: app.state::<AcpSessions>().inner(),
            setups: app.state::<SetupJobs>().inner(),
            fetches: app.state::<AdapterFetches>().inner(),
        }
    }
}

/// The longest a press waits for `claude` to finish an answer about the sign-in it deletes.
const QUESTION_WAIT: Duration = Duration::from_secs(20);

/// Runs `clear` with no install, no conversation and no browser sign-in of `runtime_id` alive, none
/// starting, and nothing bringing its sign-in back. Installs are held first, conversations second,
/// the sign-in last; every other caller takes them in that order too. Answers what `clear` did and
/// whether open conversations ended.
pub(crate) fn once_nothing_runs<T>(
    users: Users<'_>,
    runtime_id: &str,
    config_dir: &Path,
    clear: impl FnOnce() -> Result<T, Why>,
) -> Result<(T, bool), NotCleared> {
    let _no_install = users
        .setups
        .hold_for_removal()
        .map_err(|runtime_id| Why::Installing { runtime_id })?;
    let _no_fetch = users
        .fetches
        .hold_for_removal(runtime_id)
        .ok_or_else(|| Why::Installing {
            runtime_id: runtime_id.to_string(),
        })?;
    let mut hold = users
        .sessions
        .hold_for_removal(runtime_id)
        .map_err(|BusyChat { folder }| Why::Busy {
            folder: shown_folder(&folder),
        })?;
    let chats_ended = hold.has_idle_chats();
    let after = |why| NotCleared { why, chats_ended };
    hold.end_idle_chats()
        .map_err(|detail| after(Why::ChatStillRunning { detail }))?;
    let _login = isolation::hold_login(runtime_id);
    isolation::stop_sign_in_for(config_dir).map_err(|isolation::StillRunning| {
        after(Why::SignInKept {
            by: KeptBy::Browser,
            detail: "sign-in-still-running".to_string(),
        })
    })?;
    // Nothing may end a question, so a deletion waits for it.
    let _no_questions =
        isolation::hold_questions(config_dir, QUESTION_WAIT).map_err(|isolation::StillAsked| {
            after(Why::SignInKept {
                by: KeptBy::File,
                detail: "sign-in-question-still-running".to_string(),
            })
        })?;
    clear().map(|done| (done, chats_ended)).map_err(after)
}

/// The last two names of a path: two folders are often both called `app`.
fn shown_folder(folder: &Path) -> String {
    let names: Vec<_> = folder
        .components()
        .filter_map(|part| match part {
            Component::Normal(name) => Some(Path::new(name)),
            _ => None,
        })
        .collect();
    match names.as_slice() {
        [] => folder.display().to_string(),
        [name] => name.display().to_string(),
        [.., parent, name] => parent.join(name).display().to_string(),
    }
}

#[cfg(test)]
mod tests;
