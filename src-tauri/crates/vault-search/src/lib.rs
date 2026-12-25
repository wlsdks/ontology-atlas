//! Search in a folder the person opened, by its words and by its meaning: the background passes that
//! keep the index and the vectors in line with the files, what the page is told of them, and the
//! answers. `vault-index` keeps both on the disk, and `granted-vault` says which folder may be read.
//!
//! - [`commands`]: what the page asks.
//! - [`launch`]: what the root tells it of a watched folder, of one taken off the list, and at the end.
#![deny(unsafe_code)]

#[cfg(test)]
use ::test_folder;

pub mod commands;
mod index;
pub mod launch;
#[cfg_attr(
    any(target_os = "macos", windows),
    expect(
        unsafe_code,
        reason = "the one module that makes system calls with no safe wrapper"
    )
)]
mod system_calls;
mod vectors;
