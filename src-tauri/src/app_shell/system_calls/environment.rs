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
