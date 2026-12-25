//! What runs on the open folder by a schedule, and the files that say so.
//!
//! - [`commands`]: the folder's automation files, each judged, and the ready-made ones added to it.
//! - [`map_check`]: the nightly check of the map, by fixed rules and with no agent.
#![deny(unsafe_code)]

#[cfg(test)]
use test_git_settings as _;

pub mod commands;
pub mod map_check;
