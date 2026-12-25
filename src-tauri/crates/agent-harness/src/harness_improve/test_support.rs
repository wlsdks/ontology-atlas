//! What the contract and runtime tests share.
#![cfg(target_os = "macos")]

use std::path::PathBuf;

/// A new folder in the temporary area, removed when the test ends.
pub(super) fn scratch(name: &str) -> PathBuf {
    crate::test_folder::TestFolder::new(name).until_the_test_ends()
}
