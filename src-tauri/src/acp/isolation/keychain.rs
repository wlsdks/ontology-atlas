//! The macOS `security` program, through which the agent sign-in's keychain items are looked up,
//! written and deleted. Only a build that is not a test names it: a test build's keychain
//! commands run a stand-in, so no test can read or change this computer's keychain.

/// A command for the real program; its arguments say which item and what to do with it.
#[cfg(all(target_os = "macos", not(test)))]
pub(super) fn keychain_command() -> std::process::Command {
    std::process::Command::new("security")
}

#[cfg(all(target_os = "macos", test))]
pub(super) use test_support::keychain_command;

#[cfg(all(target_os = "macos", test))]
pub(super) mod test_support;

#[cfg(test)]
mod tests;
