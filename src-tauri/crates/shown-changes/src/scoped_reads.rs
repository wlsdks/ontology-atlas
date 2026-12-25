use atlas_contract::coded_error::coded;

/// What a scoped thread answered.
pub fn joined<T>(reader: std::thread::ScopedJoinHandle<'_, T>) -> Result<T, String> {
    reader
        .join()
        .map_err(|_| coded("git-command-failed", "a reader stopped"))
}
