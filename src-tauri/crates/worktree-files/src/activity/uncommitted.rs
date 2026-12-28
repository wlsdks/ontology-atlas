//! One uncommitted file as an activity read finds it.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Change {
    /// Git does not track it yet.
    Untracked,
    /// Tracked, in no commit yet.
    Added,
    Edited,
    /// Gone from the index or the disk.
    Removed,
}

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct UncommittedFile {
    /// Relative to the worktree, in Git's `/` spelling; a new folder that is a repository of its own ends in `/`.
    pub(crate) path: String,
    pub(crate) change: Change,
    /// `None` when it was removed or no longer stats.
    pub(crate) changed_at_ms: Option<i64>,
}

/// Leaves out the name, so no log line, error or panic message can carry it.
impl std::fmt::Debug for UncommittedFile {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("UncommittedFile")
            .field("change", &self.change)
            .field("changed_at_ms", &self.changed_at_ms)
            .finish_non_exhaustive()
    }
}
