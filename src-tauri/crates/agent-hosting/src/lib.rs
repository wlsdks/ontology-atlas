//! Speaking with the agent programs Atlas hosts: `acp` starts them, answers what they ask and holds the
//! conversations with them. `agent-setup` has them ready.
#![deny(unsafe_code)]
#![expect(
    clippy::disallowed_types,
    reason = "it starts the agent programs, and reads what they say"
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
