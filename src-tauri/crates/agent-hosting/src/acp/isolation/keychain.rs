//! The macOS `security` program, through which the keychain item of Atlas's own Claude folder is
//! looked up and deleted, and the verbs it is given. No call asks for a secret or writes one. This
//! file alone spells the program or a verb: only a build that is not a test names the program, so a
//! test build's keychain commands run a stand-in.
//! The app's `keychain_scan.rs` looks for the name or a verb in every other string literal.

#[cfg(target_os = "macos")]
use std::time::{Duration, Instant};

#[cfg(target_os = "macos")]
use crate::acp::bounded_command::{KEYCHAIN_PROBE_TIMEOUT, bounded_exit, bounded_success};

/// A command for the real program; its arguments say which item and what to do with it. By its whole
/// path: a program of the same name earlier in the PATH could say that a deletion worked.
#[cfg(all(target_os = "macos", not(any(test, feature = "test-hooks"))))]
pub(super) fn keychain_command() -> std::process::Command {
    std::process::Command::new("/usr/bin/security")
}

#[cfg(all(target_os = "macos", test))]
pub(super) use test_support::keychain_command;

/// What the tests of the app run, which install no stand-in.
#[cfg(all(target_os = "macos", feature = "test-hooks", not(test)))]
pub(super) use finds_no_item as keychain_command;

/// Prints nothing and exits 44, as `security` does for an item it cannot find.
#[cfg(all(target_os = "macos", any(test, feature = "test-hooks")))]
pub(super) fn finds_no_item() -> std::process::Command {
    let mut no_item = std::process::Command::new("/bin/sh");
    machine_calls::no_console::hide_console(&mut no_item).args(["-c", "exit 44"]);
    no_item
}

/// Whether this build looks for no sign-in in the keychain. No build that ships does: the app does not
/// compile in release, and does not start in debug, with it.
pub const KEYCHAIN_STANDS_IN: bool = cfg!(any(test, feature = "test-hooks"));

/// The items in which Claude Code keeps the sign-in of `config_dir`: `Claude Code-credentials-<first
/// 8 hex of sha256(folder)>`; a test pins the measured values.
#[cfg(any(target_os = "macos", test))]
pub(super) fn sign_in_items(config_dir: &std::path::Path) -> Vec<String> {
    items_named("Claude Code-credentials-", config_dir)
}

/// Every item Claude Code may keep for `config_dir`: the sign-in, and the API key that a Console
/// sign-in of an earlier Atlas left under the folder's own name.
#[cfg(target_os = "macos")]
pub(super) fn items_of_folder(config_dir: &std::path::Path) -> Vec<String> {
    let mut items = sign_in_items(config_dir);
    items.extend(items_named("Claude Code-", config_dir));
    items
}

/// Claude Code hashes the composed (NFC) form of the folder's path. Earlier versions of Atlas hashed
/// the bytes as they are, so a home folder with a decomposed name has a second item to look for.
#[cfg(any(target_os = "macos", test))]
fn items_named(prefix: &str, config_dir: &std::path::Path) -> Vec<String> {
    use sha2::{Digest, Sha256};
    let as_it_is = config_dir.to_string_lossy();
    let composed = vault_document::nfc(&as_it_is);
    let mut items: Vec<String> = [composed.as_ref(), as_it_is.as_ref()]
        .map(|path| {
            let digest = confined_files::hex_digest(&Sha256::digest(path.as_bytes()));
            format!("{prefix}{}", &digest[..8])
        })
        .into();
    items.dedup();
    items
}

/// Prints the attributes of a generic password item.
#[cfg(target_os = "macos")]
pub(super) const FIND_ITEM: &str = "find-generic-password";

/// Deletes a generic password item.
#[cfg(target_os = "macos")]
pub(super) const DELETE_ITEM: &str = "delete-generic-password";

/// The program's exit code for an item it cannot find. Every other failure (a locked keychain, a
/// refused prompt) leaves open whether the item is there.
#[cfg(target_os = "macos")]
const ITEM_NOT_FOUND: i32 = 44;

/// Whether the keychain holds an item, as far as it says.
#[cfg(target_os = "macos")]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Lookup {
    Present,
    Absent,
    /// No answer in time, or one that settles nothing.
    Unanswered,
}

/// Looks `service` up by its attributes; the secret is never asked for.
#[cfg(target_os = "macos")]
pub(super) fn look_up(service: &str) -> Lookup {
    look_up_within(service, KEYCHAIN_PROBE_TIMEOUT)
}

#[cfg(target_os = "macos")]
fn look_up_within(service: &str, limit: Duration) -> Lookup {
    let mut find = keychain_command();
    find.args([FIND_ITEM, "-s", service]);
    match bounded_exit(find, limit) {
        Some((0, attributes)) if attributes.contains(service) => Lookup::Present,
        Some((ITEM_NOT_FOUND, _)) => Lookup::Absent,
        _ => Lookup::Unanswered,
    }
}

/// One service may hold an item per account, and each deletion takes one.
#[cfg(target_os = "macos")]
const MAX_ITEMS_PER_SERVICE: usize = 8;

/// Why an item is, or may be, still in the keychain.
#[cfg(target_os = "macos")]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum NotDeleted {
    Unanswered,
    Refused,
}

/// Deletes every item of `service` and answers `Ok` only once a lookup finds none. A missing item
/// is looked for and never deleted, since that can raise a macOS approval dialog. `limit` is for all of
/// it together: a dialog the person is typing in stays until then.
#[cfg(target_os = "macos")]
pub(super) fn delete_items(service: &str, limit: Duration) -> Result<(), NotDeleted> {
    let deadline = Instant::now() + limit;
    let left = || deadline.saturating_duration_since(Instant::now());
    for _ in 0..MAX_ITEMS_PER_SERVICE {
        match look_up_within(service, left()) {
            Lookup::Absent => return Ok(()),
            Lookup::Unanswered => return Err(NotDeleted::Unanswered),
            Lookup::Present => {}
        }
        let mut delete = keychain_command();
        delete.args([DELETE_ITEM, "-s", service]);
        if !bounded_success(delete, left()) {
            return Err(NotDeleted::Refused);
        }
    }
    match look_up_within(service, left()) {
        Lookup::Absent => Ok(()),
        Lookup::Present => Err(NotDeleted::Refused),
        Lookup::Unanswered => Err(NotDeleted::Unanswered),
    }
}

#[cfg(all(target_os = "macos", test))]
pub(crate) mod test_support;

#[cfg(test)]
mod tests;
