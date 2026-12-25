//! What Atlas's own Claude folder holds, and the one-time end of the sign-in that earlier versions
//! copied there. The copy is deleted and never signed out: it is the terminal's own sign-in, and
//! signing it out could end the terminal's.

use std::io;
use std::path::Path;
#[cfg(target_os = "macos")]
use std::path::PathBuf;
#[cfg(target_os = "macos")]
use std::time::Duration;

use super::NotRemoved;
#[cfg(target_os = "macos")]
use super::keychain::{self, Lookup, look_up, sign_in_items};
use super::{gone, signed_in_here};

/// The file that says the copy was deleted, so an item found later is never deleted by a start: an
/// older Atlas may have brought the copy back, or the person made it. It is not used either, and only
/// their press of a sign-in takes it away.
#[cfg(target_os = "macos")]
const NO_COPY_MARK: &str = ".atlas-copies-no-sign-in";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Held {
    /// A sign-in the person made in Atlas, as the mark beside it says. It may have lapsed.
    Own,
    /// A sign-in without that mark, such as an earlier Atlas's copy. No conversation starts on it.
    Unmarked,
    Nothing,
    /// Only the keychain could say, and it does not.
    #[cfg(target_os = "macos")]
    Unanswered,
}

const CREDENTIALS_FILE: &str = ".credentials.json";

/// A file, and no link to one.
fn is_file_itself(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_file())
}

/// Reads the folder and the attributes of its own item; no secret, and no item of another folder.
pub(super) fn held_in(config_dir: &Path) -> Held {
    if signed_in_here(config_dir) {
        return Held::Own;
    }
    // An earlier Atlas linked the terminal's file here, so a link is no sign-in of this folder.
    if is_file_itself(&config_dir.join(CREDENTIALS_FILE)) {
        return Held::Unmarked;
    }
    #[cfg(target_os = "macos")]
    for item in sign_in_items(config_dir) {
        match look_up(&item) {
            Lookup::Present => return Held::Unmarked,
            Lookup::Unanswered => return Held::Unanswered,
            Lookup::Absent => {}
        }
    }
    Held::Nothing
}

/// Every version that could sign in for this folder left a mark after it, and every version that
/// copied wrote the settings beside it. Without both signs the item may be the person's, so it stays.
#[cfg(target_os = "macos")]
fn may_hold_a_copy(config_dir: &Path) -> bool {
    let is_absent = |path: PathBuf| matches!(path.try_exists(), Ok(false));
    !config_dir.is_symlink()
        && config_dir.join("settings.json").is_file()
        && is_absent(super::sign_in::mark_path(config_dir))
        && is_absent(config_dir.join(NO_COPY_MARK))
}

/// Deletes the copy an earlier Atlas made, once. `Ok` only when no copy is left, so nothing starts on
/// one, and no sign-in begins over one: `claude` may sign the old one out first. Under
/// [`super::hold_login`], and before the folder's settings are written.
#[cfg(target_os = "macos")]
pub(super) fn end_copy(config_dir: &Path, limit: Duration) -> Result<(), NotRemoved> {
    let mark = config_dir.join(NO_COPY_MARK);
    if mark.is_file() {
        return Ok(());
    }
    if may_hold_a_copy(config_dir) {
        for item in sign_in_items(config_dir) {
            keychain::delete_items(&item, limit)?;
        }
        log::info!("acp sign-in: no copy of the terminal's is left");
    }
    std::fs::File::options()
        .create(true)
        .append(true)
        .open(mark)
        .map(drop)
        .map_err(NotRemoved::SignIn)
}

/// Deletes the sign-in `claude` is about to replace, when the person did not make it in Atlas. `claude`
/// may sign an old sign-in out first, and a copy that an older Atlas brought back is the terminal's own.
/// Only on the person's press of a sign-in, and only Atlas's own: the one keychain item named after its
/// folder and the file in it, never one behind a link. `Err` when it stays.
pub(super) fn end_unmarked(
    config_dir: &Path,
    #[cfg(target_os = "macos")] limit: Duration,
) -> Result<(), NotRemoved> {
    if signed_in_here(config_dir) {
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    if let Some(item) = sign_in_items(config_dir).first() {
        keychain::delete_items(item, limit)?;
    }
    let file = config_dir.join(CREDENTIALS_FILE);
    if !is_file_itself(&file) {
        return Ok(());
    }
    if config_dir.is_symlink() {
        return Err(NotRemoved::SignIn(io::Error::other(
            "Atlas's folder is a link",
        )));
    }
    gone(std::fs::remove_file(file)).map_err(NotRemoved::SignIn)
}

/// The app's start asks this too, for a person who opens no chat.
#[cfg(target_os = "macos")]
pub(crate) fn end_copy_at_start(app_data_dir: &Path) {
    let Some(spec) = super::isolation_for("claude-acp") else {
        return;
    };
    let config_dir = spec.dir(app_data_dir);
    if !config_dir.is_dir() {
        return;
    }
    let _login = super::hold_login(spec.id);
    if let Err(kept) = end_copy(
        &config_dir,
        crate::acp::bounded_command::KEYCHAIN_PROBE_TIMEOUT,
    ) {
        log::warn!("acp sign-in: {kept}");
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests;
