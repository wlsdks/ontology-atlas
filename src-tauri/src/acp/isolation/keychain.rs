//! The macOS `security` program, through which the keychain item of Atlas's own Claude folder is
//! looked up and deleted, and the verbs it is given. No call asks for a secret or writes one. This
//! file alone spells the program or a verb: only a build that is not a test names the program, so a
//! test build's keychain commands run a stand-in.
//! `tests.rs` scans the crate's source for the name or a verb in any other string literal.

#[cfg(target_os = "macos")]
use std::time::{Duration, Instant};

#[cfg(target_os = "macos")]
use crate::acp::bounded_command::{KEYCHAIN_PROBE_TIMEOUT, bounded_exit, bounded_success};

/// A command for the real program; its arguments say which item and what to do with it. By its whole
/// path: a program of the same name earlier in the PATH could say that a deletion worked.
#[cfg(all(target_os = "macos", not(test)))]
pub(super) fn keychain_command() -> std::process::Command {
    std::process::Command::new("/usr/bin/security")
}

#[cfg(all(target_os = "macos", test))]
pub(super) use test_support::keychain_command;

/// The item in which Claude Code keeps the sign-in of `config_dir`: `Claude Code-credentials-<first
/// 8 hex of sha256(folder)>`; a test pins two measured values.
#[cfg(any(target_os = "macos", test))]
pub(super) fn item_of_folder(config_dir: &std::path::Path) -> String {
    use sha2::{Digest, Sha256};
    let digest =
        crate::lower_hex::lower_hex(&Sha256::digest(config_dir.to_string_lossy().as_bytes()));
    let start: String = digest.chars().take(8).collect();
    format!("Claude Code-credentials-{start}")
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
