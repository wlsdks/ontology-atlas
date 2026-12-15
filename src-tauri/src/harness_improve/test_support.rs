//! What the contract and runtime tests share.
#![cfg(target_os = "macos")]

use std::path::PathBuf;

/// A new folder in the temporary area, named for `name`, this process and the time.
pub(super) fn scratch(name: &str) -> PathBuf {
    let base = std::env::temp_dir().join(format!(
        "harness-improve-contract-{name}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_nanos())
    ));
    std::fs::create_dir_all(&base).expect("scratch folder");
    base
}
