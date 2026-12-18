//! Writes to the app's own environment, `unsafe` since Rust 2024: on Unix, C code that reads
//! the environment (`getenv`) on another thread while it changes may read freed memory. std's
//! own readers (`std::env::var`, a spawned process) take the lock the write takes; C code does
//! not. On Windows a write is sound at any time.

use std::ffi::OsStr;

/// Sets `key` for the rest of the process, for the programs it starts and the libraries that
/// read it later. Only `run()` in `lib.rs` calls it (`unsafe_confined.rs` holds every caller
/// there), before it builds Tauri.
pub(crate) fn set_before_any_thread(key: &str, value: impl AsRef<OsStr>) {
    // SAFETY: the process has one thread here. `main` reaches `run()` with no thread started,
    // and `run()` calls this before building Tauri, whose runtime and plugins start the first
    // threads; what runs before it (the open-file limit, the panic hook) starts none.
    unsafe { std::env::set_var(key, value) };
}

/// Takes `key` out for the rest of the process and the programs it starts. Only `run()` in
/// `lib.rs` calls it, beside [`set_before_any_thread`] and under its rule.
pub(crate) fn remove_before_any_thread(key: &str) {
    // SAFETY: as in `set_before_any_thread`: the process has one thread here.
    unsafe { std::env::remove_var(key) };
}

/// Names the folder `vault_index` keeps its indexes in for this test process, which the crate
/// reads only from the environment, so there is no parameter to pass it through.
#[cfg(test)]
pub(crate) fn set_test_index_folder(folder: &std::path::Path) {
    // SAFETY: tests run on several threads, so this relies on who reads the environment
    // meanwhile. It runs once, inside the `OnceLock` of `test_folder.rs`, as the first
    // `TestFolder::indexed` is made; the index and SQLite behind it (the C code these tests
    // reach that reads the environment) are reached only through such a folder, whose
    // constructor waits on that lock until this returns. std's own reads (a temporary folder,
    // a spawned process) take the lock this takes.
    unsafe { std::env::set_var(vault_index::INDEX_DIR_OVERRIDE_ENV, folder) };
}
