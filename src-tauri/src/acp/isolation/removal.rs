//! Taking Atlas's own things out of an agent's folder: the sign-in first, then everything else but
//! the person's past chats.

use std::fmt;
use std::io;
use std::path::Path;
use std::time::Duration;

use super::copied_sign_in::{Held, held_in};
#[cfg(target_os = "macos")]
use super::keychain;
use super::{IsolationSpec, isolation_for, sign_in};

/// How long a press waits for the keychain. macOS may ask for the password first, and a dialog the
/// person is typing in must not close under them.
pub(crate) const PASSWORD_DIALOG_TIME: Duration = Duration::from_mins(2);

/// The sign-in Atlas's folder keeps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum KeptSignIn {
    /// Made in Atlas, or an old copy that is still to go.
    App,
    None,
    /// The keychain does not answer.
    #[cfg(target_os = "macos")]
    Unknown,
}

/// What an agent's folder holds, read without changing it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Kept {
    pub sign_in: KeptSignIn,
    /// Clearing the folder would delete something. A keychain that is only silent does not count.
    pub removable: bool,
    pub past_chats: bool,
}

pub(crate) fn kept_for(runtime_id: &str, app_data_dir: &Path) -> Kept {
    let Some(spec) = isolation_for(runtime_id) else {
        return Kept {
            sign_in: KeptSignIn::None,
            removable: false,
            past_chats: false,
        };
    };
    let config_dir = spec.dir(app_data_dir);
    let sign_in = if spec.links_terminal_login() {
        KeptSignIn::None
    } else {
        match held_in(&config_dir) {
            Held::Own => KeptSignIn::App,
            #[cfg(target_os = "macos")]
            Held::Copy => KeptSignIn::App,
            Held::Nothing => KeptSignIn::None,
            #[cfg(target_os = "macos")]
            Held::Unanswered => KeptSignIn::Unknown,
        }
    };
    Kept {
        sign_in,
        removable: sign_in == KeptSignIn::App
            || config_dir.is_symlink()
            || holds_more_than_chats(spec, &config_dir),
        past_chats: holds_past_chats(spec, &config_dir),
    }
}

/// Whether a chat of this agent was held here before.
pub(crate) fn chatted_before(runtime_id: &str, app_data_dir: &Path) -> bool {
    isolation_for(runtime_id).is_some_and(|spec| holds_past_chats(spec, &spec.dir(app_data_dir)))
}

fn holds_past_chats(spec: &IsolationSpec, config_dir: &Path) -> bool {
    spec.chats
        .iter()
        .any(|name| holds_a_chat(&config_dir.join(name)))
}

fn holds_more_than_chats(spec: &IsolationSpec, config_dir: &Path) -> bool {
    std::fs::read_dir(config_dir).is_ok_and(|entries| {
        entries.flatten().any(|entry| {
            let name = entry.file_name();
            !spec.chats.iter().any(|chat| name == *chat)
        })
    })
}

/// A transcript lies somewhere below `folder`; the empty folders an agent makes hold none.
fn holds_a_chat(folder: &Path) -> bool {
    let mut folders = vec![folder.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            let path = entry.path();
            match entry.file_type() {
                Ok(kind) if kind.is_dir() => folders.push(path),
                Ok(_) if path.extension().is_some_and(|ext| ext == "jsonl") => return true,
                _ => {}
            }
        }
    }
    false
}

/// Why something Atlas put on this computer is, or may be, still there.
#[derive(Debug)]
pub(crate) enum NotRemoved {
    /// The keychain did not say whether it still holds the sign-in.
    #[cfg(target_os = "macos")]
    KeychainUnanswered,
    /// The keychain still holds the sign-in after it was told to delete it.
    #[cfg(target_os = "macos")]
    KeychainRefused,
    /// The sign-in's file, or the mark beside it, could not be deleted.
    SignIn(io::Error),
    /// The sign-in is gone; another file of the folder is not.
    Leftover(io::Error),
}

/// For the log and the Details fold, never the sentence a person reads.
impl fmt::Display for NotRemoved {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            #[cfg(target_os = "macos")]
            Self::KeychainUnanswered => f.write_str("sign-in-kept:keychain gave no answer"),
            #[cfg(target_os = "macos")]
            Self::KeychainRefused => f.write_str("sign-in-kept:keychain did not delete the item"),
            Self::SignIn(err) => write!(f, "sign-in-kept:{err}"),
            Self::Leftover(err) => write!(f, "left-behind:{err}"),
        }
    }
}

impl std::error::Error for NotRemoved {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            #[cfg(target_os = "macos")]
            Self::KeychainUnanswered | Self::KeychainRefused => None,
            Self::SignIn(err) | Self::Leftover(err) => Some(err),
        }
    }
}

#[cfg(target_os = "macos")]
impl From<keychain::NotDeleted> for NotRemoved {
    fn from(why: keychain::NotDeleted) -> Self {
        match why {
            keychain::NotDeleted::Unanswered => Self::KeychainUnanswered,
            keychain::NotDeleted::Refused => Self::KeychainRefused,
        }
    }
}

/// Already gone is gone.
pub(crate) fn gone(deletion: io::Result<()>) -> io::Result<()> {
    match deletion {
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}

/// Takes the sign-in Atlas keeps for `runtime_id` out of `config_dir`: the keychain item, then the
/// file or link beside it. The mark that says it was made here goes only after both are gone, so a
/// sign-in that stays is still known as the person's own. The keychain gets `keychain_limit`.
fn remove_app_login(
    runtime_id: &str,
    config_dir: &Path,
    #[cfg_attr(
        not(target_os = "macos"),
        expect(unused_variables, reason = "only macOS keeps a login in a keychain")
    )]
    keychain_limit: Duration,
) -> Result<(), NotRemoved> {
    let Some(spec) = isolation_for(runtime_id) else {
        return Ok(());
    };
    #[cfg(target_os = "macos")]
    if spec.keeps_login_in_keychain() {
        keychain::delete_items(&keychain::item_of_folder(config_dir), keychain_limit)?;
    }
    // A folder that is itself a link holds the files of whoever it points at.
    if !config_dir.is_symlink() {
        gone(std::fs::remove_file(config_dir.join(spec.credentials_file)))
            .map_err(NotRemoved::SignIn)?;
    }
    sign_in::forget_signed_in_here(config_dir).map_err(NotRemoved::SignIn)
}

/// Empties the folder Atlas keeps for `runtime_id` except its past chats: the sign-in first, and
/// when that stays, nothing else is touched.
pub(crate) fn clear_app_folder(
    runtime_id: &str,
    app_data_dir: &Path,
    keychain_limit: Duration,
) -> Result<(), NotRemoved> {
    let Some(spec) = isolation_for(runtime_id) else {
        return Ok(());
    };
    let config_dir = spec.dir(app_data_dir);
    remove_app_login(runtime_id, &config_dir, keychain_limit)?;
    remove_all_but_chats(spec, &config_dir).map_err(NotRemoved::Leftover)
}

/// Deletes what it can and answers the first failure, so one stuck file keeps no other.
fn remove_all_but_chats(spec: &IsolationSpec, config_dir: &Path) -> io::Result<()> {
    if config_dir.is_symlink() {
        return remove_entry(config_dir);
    }
    let entries = match std::fs::read_dir(config_dir) {
        Ok(entries) => entries,
        Err(err) => return gone(Err(err)),
    };
    let mut first_failure = None;
    let mut chats_kept = false;
    for entry in entries {
        let removed = entry.and_then(|entry| {
            if spec.chats.iter().any(|name| entry.file_name() == *name) {
                chats_kept = true;
                Ok(())
            } else {
                remove_entry(&entry.path())
            }
        });
        if let Err(err) = removed {
            first_failure.get_or_insert(err);
        }
    }
    match first_failure {
        Some(err) => Err(err),
        None if chats_kept => Ok(()),
        None => gone(std::fs::remove_dir(config_dir)),
    }
}

/// A folder with everything in it. Windows may hold a file of a program that has just ended for a
/// moment longer, so there a refusal is tried once more.
pub(crate) fn remove_tree(folder: &Path) -> io::Result<()> {
    let removed = std::fs::remove_dir_all(folder);
    #[cfg(windows)]
    if removed
        .as_ref()
        .is_err_and(|err| err.kind() != io::ErrorKind::NotFound)
    {
        std::thread::sleep(Duration::from_millis(500));
        return std::fs::remove_dir_all(folder);
    }
    removed
}

/// A link goes without what it points at.
fn remove_entry(path: &Path) -> io::Result<()> {
    gone(std::fs::symlink_metadata(path).and_then(|meta| {
        if meta.is_dir() {
            remove_tree(path)
        } else if meta.is_symlink() {
            // Windows removes a link to a folder as a folder.
            std::fs::remove_file(path).or_else(|err| std::fs::remove_dir(path).map_err(|_| err))
        } else {
            std::fs::remove_file(path)
        }
    }))
}

#[cfg(test)]
mod tests;
