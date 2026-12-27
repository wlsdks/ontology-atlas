//! Having an agent program ready, before anything is said to it: which ones this computer has, installing
//! one, taking away what Atlas installed or kept for it, ending its process, and the servers found in the
//! person's own agent settings with their secrets. It names no conversation: a deletion that must end one
//! asks for it through `install::clearing::Chats`.
//!
//! GUI apps skip shell init files, so PATH is rebuilt from known locations, never by running a login
//! shell (it would execute the user's whole config).
#![deny(unsafe_code)]
#![expect(
    clippy::disallowed_types,
    reason = "it starts the agent programs, npm and the keychain's program"
)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        reason = "a test makes its programs, folders and repositories with what shipped code may not call"
    )
)]

#[cfg(test)]
use ::test_folder;
#[cfg(test)]
use test_git_settings as _;

pub mod agent_process;
pub(crate) mod bounded_command;
mod bounded_line;
pub mod connectors;
pub mod detection;
pub mod install;
pub mod isolation;
pub mod left_behind;
pub(crate) mod listed_agents;
pub mod not_cleared;
mod program_environment;
pub mod runtime;
#[cfg(test)]
mod test_support;
