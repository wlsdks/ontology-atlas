//! Taking Atlas's own things out of an agent's folder: the sign-in first, then everything else but
//! the person's past chats.

use std::fmt;
use std::io;
use std::path::Path;

use super::{IsolationSpec, isolation_for, sign_in};
#[cfg(target_os = "macos")]
use super::{credential_mirror::claude_credentials_service, keychain};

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
/// sign-in that stays is still known as the person's own.
pub(crate) fn remove_app_login(runtime_id: &str, config_dir: &Path) -> Result<(), NotRemoved> {
    let Some(spec) = isolation_for(runtime_id) else {
        return Ok(());
    };
    #[cfg(target_os = "macos")]
    if spec.keeps_login_in_keychain() {
        keychain::delete_items(&claude_credentials_service(config_dir))?;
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
pub(crate) fn clear_app_folder(runtime_id: &str, app_data_dir: &Path) -> Result<(), NotRemoved> {
    let Some(spec) = isolation_for(runtime_id) else {
        return Ok(());
    };
    let config_dir = spec.dir(app_data_dir);
    remove_app_login(runtime_id, &config_dir)?;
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

/// A link goes without what it points at.
fn remove_entry(path: &Path) -> io::Result<()> {
    gone(std::fs::symlink_metadata(path).and_then(|meta| {
        if meta.is_dir() {
            std::fs::remove_dir_all(path)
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
