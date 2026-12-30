//! What this computer spends on each agent session, by tool and by port, and the one act on it.
//!
//! - [`load`]: the memory and CPU of each session and the ports its programs listen on.
//! - [`load_choice`]: whether the person lets any of it be read.
//! - [`process_signal`]: which dev server may be stopped, and the one signal a stop sends.
//! - `next_ports`: a port for the next server of each worktree.
//! - `dev_server_stop`: the act itself.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        reason = "a test may wait on the program it started: the test runner ends one that hangs"
    )
)]
#![cfg_attr(
    all(test, unix),
    expect(clippy::disallowed_types, reason = "a test starts a program")
)]

#[cfg(test)]
use test_git_settings as _;
#[cfg(all(test, target_os = "macos"))]
use test_git_settings as test_program;

#[cfg(test)]
mod contract_samples;
mod dev_server_stop;
pub mod load;
#[cfg(target_os = "macos")]
pub mod load_choice;
mod next_ports;
pub mod operations;
pub mod process_signal;
pub mod this_computer;
