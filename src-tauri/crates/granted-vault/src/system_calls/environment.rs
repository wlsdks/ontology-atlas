//! A write to the environment of a test process.

/// Names the folder `vault_index` keeps its indexes in for this test process, which the crate
/// reads only from the environment, so there is no parameter to pass it through.
pub(crate) fn set_test_index_folder(folder: &std::path::Path) {
    // SAFETY: tests run on several threads, so this relies on who reads the environment
    // meanwhile. It runs once, inside the `OnceLock` of `test_folder.rs`, as the first
    // `TestFolder::indexed` is made; the index and SQLite behind it (the C code these tests
    // reach that reads the environment) are reached only through such a folder, whose
    // constructor waits on that lock until this returns. std's own reads (a temporary folder,
    // a spawned process) take the lock this takes.
    unsafe { std::env::set_var(vault_index::INDEX_DIR_OVERRIDE_ENV, folder) };
}
