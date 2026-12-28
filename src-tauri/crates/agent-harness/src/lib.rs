//! What instructs a person's agents, read where it stands, and the one kind of note Atlas adds to it.
//!
//! - [`agent_files`]: the connected repository's agent files, scanned in one pass.
//! - [`harness_scopes`]: the settings of agents from every scope a person or a company sets.
//! - [`harness_improve`]: the quiet check of past sessions, and the memory note a person keeps from it.
//! - `work_year`: the days and weeks of a year worked with agents, from Git and that check's ledger.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test makes its repository with the plain Git"
    )
)]

#[cfg(test)]
use ::test_folder;
#[cfg(test)]
use test_git_settings as _;

pub mod agent_files;
pub mod harness_improve;
pub mod harness_scopes;
pub mod operations;
pub mod reads;
#[cfg(target_os = "macos")]
#[expect(
    unsafe_code,
    reason = "the one module that makes system calls with no safe wrapper"
)]
mod system_calls;
mod work_year;
