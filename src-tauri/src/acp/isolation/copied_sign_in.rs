//! What Atlas's own Claude folder holds, and the one-time end of the sign-in that earlier versions
//! copied there. The copy is deleted and never signed out: it is the terminal's own sign-in, and
//! signing it out could end the terminal's.

use std::path::Path;
#[cfg(target_os = "macos")]
use std::path::PathBuf;
#[cfg(target_os = "macos")]
use std::time::Duration;

#[cfg(target_os = "macos")]
use super::NotRemoved;
#[cfg(target_os = "macos")]
use super::keychain::{self, Lookup, item_of_folder, look_up};
use super::signed_in_here;

/// The file that says no copy is in the folder's keychain item any more, so an item found later is
/// the person's own, whether or not its sign-in left the mark.
#[cfg(target_os = "macos")]
const NO_COPY_MARK: &str = ".atlas-copies-no-sign-in";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Held {
    /// A sign-in made for this folder. It may have lapsed.
    Own,
    /// Only what an earlier Atlas copied. No conversation starts on it.
    #[cfg(target_os = "macos")]
    Copy,
    Nothing,
    /// Only the keychain could say, and it does not.
    #[cfg(target_os = "macos")]
    Unanswered,
}

/// Reads the folder and the attributes of its own item; no secret, and no item of another folder.
pub(super) fn held_in(config_dir: &Path) -> Held {
    // An earlier Atlas linked the terminal's file here, so a link is no sign-in of this folder.
    let own_file = std::fs::symlink_metadata(config_dir.join(".credentials.json"))
        .is_ok_and(|meta| meta.is_file());
    if signed_in_here(config_dir) {
        return Held::Own;
    }
    #[cfg(target_os = "macos")]
    {
        let copied = may_hold_a_copy(config_dir);
        if own_file && !copied {
            return Held::Own;
        }
        match look_up(&item_of_folder(config_dir)) {
            Lookup::Present if copied => return Held::Copy,
            Lookup::Present => return Held::Own,
            Lookup::Unanswered => return Held::Unanswered,
            Lookup::Absent => {}
        }
    }
    if own_file { Held::Own } else { Held::Nothing }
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
    let gone = config_dir.join(NO_COPY_MARK);
    if gone.is_file() {
        return Ok(());
    }
    if may_hold_a_copy(config_dir) {
        keychain::delete_items(&item_of_folder(config_dir), limit)?;
        log::info!("acp sign-in: no copy of the terminal's is left");
    }
    std::fs::File::options()
        .create(true)
        .append(true)
        .open(gone)
        .map(drop)
        .map_err(NotRemoved::SignIn)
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
