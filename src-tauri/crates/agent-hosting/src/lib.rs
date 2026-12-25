//! The agent programs Atlas hosts and the servers they are handed. `acp` finds, installs, signs in and
//! starts the programs, answers what they ask and holds the conversations with them; `connectors` finds
//! the servers in the person's own agent settings and keeps their secrets.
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

pub mod acp;
pub mod connectors;
