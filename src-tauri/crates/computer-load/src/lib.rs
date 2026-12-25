//! What this computer spends on each agent session, by tool and by port, and the one act on it.
//!
//! - [`load`]: the memory and CPU of each session and the ports its programs listen on.
//! - [`process_signal`]: which dev server may be stopped, and the one signal a stop sends.
//! - `dev_server_stop`: the act itself.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test starts a program and may wait on it: the test runner ends one that hangs"
    )
)]

#[cfg(test)]
use test_git_settings as _;
#[cfg(all(test, unix))]
use test_git_settings as test_program;

#[cfg(test)]
mod contract_samples;
mod dev_server_stop;
pub mod load;
pub mod operations;
pub mod process_signal;
pub mod this_computer;
