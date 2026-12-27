//! What Atlas's own Claude folder holds, and the one-time end of the sign-in that earlier versions
//! copied there. The copy is deleted and never signed out: it is the terminal's own sign-in, and
//! signing it out could end the terminal's.

use std::path::Path;
#[cfg(target_os = "macos")]
use std::path::PathBuf;
#[cfg(target_os = "macos")]
use std::time::Duration;

use super::KeptSignIn;
#[cfg(target_os = "macos")]
use super::NotRemoved;
#[cfg(target_os = "macos")]
use super::keychain::{self, Lookup, look_up, sign_in_items};
use super::sign_in_mark::signed_in_here;

/// The file that says the copy was deleted, so an item found later is never deleted by a start: an
/// older Atlas may have brought the copy back, or the person made it. Remove still takes it.
pub(super) const NO_COPY_MARK: &str = ".atlas-copies-no-sign-in";

const CREDENTIALS_FILE: &str = ".credentials.json";

/// A file, and no link to one.
fn is_file_itself(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_file())
}

/// Reads the folder and the attributes of its own item; no secret, and no item of another folder.
pub(super) fn kept_in(config_dir: &Path) -> KeptSignIn {
    // An earlier Atlas linked the terminal's file here, so a link is no sign-in of this folder.
    if signed_in_here(config_dir) || is_file_itself(&config_dir.join(CREDENTIALS_FILE)) {
        return KeptSignIn::App;
    }
    #[cfg(target_os = "macos")]
    for item in sign_in_items(config_dir) {
        match look_up(&item) {
            Lookup::Present => return KeptSignIn::App,
            Lookup::Unanswered => return KeptSignIn::Unknown,
            Lookup::Absent => {}
        }
    }
    KeptSignIn::None
}

/// Every version that could sign in for this folder left a mark after it, and every version that
/// copied wrote the settings beside it. Without both signs the item may be the person's, so it stays.
#[cfg(target_os = "macos")]
fn may_hold_a_copy(config_dir: &Path) -> bool {
    let is_absent = |path: PathBuf| matches!(path.try_exists(), Ok(false));
    !config_dir.is_symlink()
        && config_dir.join("settings.json").is_file()
        && is_absent(super::sign_in_mark::mark_path(config_dir))
        && is_absent(config_dir.join(NO_COPY_MARK))
}

/// Deletes the copy an earlier Atlas made, once. `Ok` only when no copy is left. Under
/// [`super::hold_login`].
#[cfg(target_os = "macos")]
fn end_copy(config_dir: &Path, limit: Duration) -> Result<(), NotRemoved> {
    let mark = config_dir.join(NO_COPY_MARK);
    if mark.is_file() {
        return Ok(());
    }
    if may_hold_a_copy(config_dir) {
        for item in sign_in_items(config_dir) {
            keychain::delete_items(&item, limit)?;
        }
        log::info!("agent sign-in: no copy of the terminal's is left");
    }
    std::fs::File::options()
        .create(true)
        .append(true)
        .open(mark)
        .map(drop)
        .map_err(NotRemoved::SignIn)
}

/// At the app's start, since no press ends a copy the person never knew of.
#[cfg(target_os = "macos")]
pub fn end_copy_at_start(app_data_dir: &Path) {
    let Some(spec) = super::isolation_for("claude-acp") else {
        return;
    };
    let config_dir = spec.dir(app_data_dir);
    if !config_dir.is_dir() {
        return;
    }
    let _login = super::hold_login(spec.id);
    if let Err(kept) = end_copy(&config_dir, crate::bounded_command::KEYCHAIN_PROBE_TIMEOUT) {
        log::warn!("agent sign-in: {kept}");
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests;
