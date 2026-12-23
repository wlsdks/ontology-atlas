//! The only code that lists, signals or measures the processes of this computer.
//!
//! - [`processes`]: which processes run. A system that refuses, or that Atlas cannot ask, is an
//!   error of the answer and never an empty list.
//! - [`process_key`]: a process named by its number and its start. Only a key signals.
//! - `signal`: the group of a child this program started, and how that child ended.
//! - `job` (Windows): a child's whole tree, held in a job.
//! - `macos`: what a process and this Mac use, read from the kernel.
//!
//! It decides nothing: which process is signalled, and when, is its caller's.

#![deny(unsafe_code)]

#[cfg(windows)]
pub mod job;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
pub mod macos;
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
mod no_source;
#[cfg(any(target_os = "linux", test))]
mod proc_stat;
pub mod process_key;
pub mod processes;
#[cfg(any(test, feature = "test-hooks"))]
pub mod scripted;
#[cfg(unix)]
pub mod signal;
#[cfg(windows)]
#[allow(unsafe_code)]
mod windows;
