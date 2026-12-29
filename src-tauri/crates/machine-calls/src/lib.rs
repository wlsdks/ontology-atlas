//! The only code that lists, signals or measures the processes of this computer, where its programs
//! are found, what room its disks have, and where the person's home folder is.
//!
//! - [`processes`]: which processes run. A system that refuses, or that Atlas cannot ask, is an
//!   error of the answer and never an empty list.
//! - [`process_key`]: a process named by its number and its start. Only a key signals.
//! - `signal`: the group of a child this program started, and how that child ended.
//! - `job` (Windows): a child's whole tree, held in a job.
//! - [`resources`]: what a process and the whole computer use now. Read on macOS alone; any other
//!   system answers that it has no source.
//! - [`program_search`]: the folders a program is looked for in, and the one that has it.
//! - [`app_bundle`]: the icon of an app by its folder.
//! - [`running_app`]: the identifier and the icon of an app that runs.
//! - [`bundled_server`]: the MCP server beside the app's own program.
//! - [`disk`]: the bytes this user may still write where a path is, and what a folder would give back.
//! - [`free_port`]: whether a server could start on a port.
//! - [`home`]: the person's home folder.
//! - [`terminal_profiles`]: the folders below it where a terminal manager keeps a Claude profile each.
//! - [`settings_page`]: the page of macOS's settings that lets a port go.
//! - [`command_output`]: what a program printed, within a time and a number of bytes.
//! - [`no_console`]: a started program opens no console window on Windows.
//! - `open_files` (Unix): how many files this program may have open.
//! - `inherited` (macOS): a socket handed to Atlas on a standard descriptor is pointed at /dev/null.
//! - `signed_app` (macOS): what an app's signature says it is, and whether a running program still is it.
//! - `signed_by` (macOS): whether the program at the other end of a socket is this Atlas's other half.
//! - `macos`: the kernel's records behind both.
//!
//! It decides nothing: which process is signalled, and when, is its caller's.

#![deny(unsafe_code)]

pub mod app_bundle;
pub mod bundled_server;
pub mod command_output;
pub mod disk;
pub mod free_port;
pub mod home;
#[cfg(windows)]
pub mod job;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
pub mod macos;
pub mod no_console;
#[cfg(not(target_os = "macos"))]
mod no_resources;
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
mod no_source;
#[cfg(any(test, feature = "test-hooks"))]
pub mod one_tree;
#[cfg(unix)]
pub mod open_files;
#[cfg(any(target_os = "linux", test))]
mod proc_stat;
pub mod process_key;
pub mod processes;
pub mod program_search;
pub mod resources;
pub mod running_app;
#[cfg(any(test, feature = "test-hooks"))]
pub mod scripted;
pub mod settings_page;
#[cfg(unix)]
pub mod signal;
#[cfg(target_os = "macos")]
pub mod signed_app;
#[cfg(target_os = "macos")]
pub mod signed_by;
pub mod terminal_profiles;
#[cfg(windows)]
#[allow(unsafe_code)]
mod windows;
