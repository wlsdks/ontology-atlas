use std::ffi::{OsStr, OsString};
use std::path::PathBuf;

pub fn sanitized_process_path(path_env: &OsStr) -> OsString {
    let kept: Vec<PathBuf> = std::env::split_paths(path_env)
        .filter(|entry| !entry.as_os_str().is_empty() && entry.has_root())
        .collect();
    std::env::join_paths(kept).unwrap_or_else(|_| path_env.to_os_string())
}

#[cfg(all(test, unix))]
mod tests;
