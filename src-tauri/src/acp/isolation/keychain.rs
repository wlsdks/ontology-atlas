//! The macOS `security` program, through which the agent sign-in's keychain items are looked up,
//! written and deleted, and the verbs it is given. This file alone spells either: only a build
//! that is not a test names the program, so a test build's keychain commands run a stand-in.
//! `tests.rs` scans the crate's source for the name or a verb in any other string literal.

/// A command for the real program; its arguments say which item and what to do with it.
#[cfg(all(target_os = "macos", not(test)))]
pub(super) fn keychain_command() -> std::process::Command {
    std::process::Command::new("security")
}

#[cfg(all(target_os = "macos", test))]
pub(super) use test_support::keychain_command;

/// Prints the attributes of a generic password item, or with `-w` its secret.
#[cfg(target_os = "macos")]
pub(super) const FIND_ITEM: &str = "find-generic-password";

/// Writes a generic password item; with `-U` it replaces one of the same service and account.
#[cfg(target_os = "macos")]
pub(super) const ADD_ITEM: &str = "add-generic-password";

/// Deletes a generic password item.
#[cfg(target_os = "macos")]
pub(super) const DELETE_ITEM: &str = "delete-generic-password";

#[cfg(all(target_os = "macos", test))]
pub(super) mod test_support;

#[cfg(test)]
mod tests;
