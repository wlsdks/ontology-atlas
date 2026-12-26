//! Having an agent program ready, before anything is said to it: which ones this computer has, installing,
//! checking and signing one in, the folder it keeps its settings in, how it is launched and its process
//! ended, and the servers found in the person's own agent settings with their secrets. It names no
//! conversation: a deletion that must end one asks for it through `install::clearing::Chats`.
//!
//! GUI apps skip shell init files, so PATH is rebuilt from known locations, never by running a login
//! shell (it would execute the user's whole config). npx adapters are pinned.
#![deny(unsafe_code)]
#![expect(
    clippy::disallowed_types,
    reason = "it starts the agent programs, npm and the browser of a sign-in"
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
pub mod bounded_line;
pub mod connectors;
pub mod detection;
pub mod doctor;
pub mod install;
pub mod isolation;
pub mod launch;
pub(crate) mod listed_agents;
pub mod not_cleared;
pub mod runtime;
#[cfg(test)]
mod test_support;
mod working_dir;
