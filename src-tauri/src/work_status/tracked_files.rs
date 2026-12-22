//! The names Git tracks in each listed worktree, so a step's path can be told from any other path
//! without opening it.

#![cfg_attr(
    not(test),
    expect(dead_code, reason = "no read lists or resolves tracked names yet")
)]

#[cfg(test)]
mod tests;

use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;

/// What a step did to a file it opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Act {
    Read,
    Change,
}

#[derive(Clone, PartialEq, Eq)]
pub(super) struct TrackedPath {
    pub(super) worktree_id: String,
    /// Relative to that worktree, in Git's `/` spelling.
    pub(super) path: String,
}

/// Leaves out the names, so no log line, error or panic message can carry them.
impl std::fmt::Debug for TrackedPath {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("TrackedPath")
            .finish_non_exhaustive()
    }
}

struct Worktree {
    folder: PathBuf,
    id: String,
    names: HashSet<String>,
}

#[derive(Default)]
pub(super) struct TrackedFiles {
    /// Deepest folder first, so the first that holds a path is the one it belongs to.
    worktrees: Vec<Worktree>,
}

impl TrackedFiles {
    /// Each worktree's folder, id and tracked names, as Git spells them.
    pub(super) fn from_names(worktrees: Vec<(PathBuf, String, Vec<String>)>) -> Self {
        let mut worktrees: Vec<_> = worktrees
            .into_iter()
            .map(|(folder, id, names)| Worktree {
                folder,
                id,
                names: names.into_iter().collect(),
            })
            .collect();
        worktrees
            .sort_by_cached_key(|worktree| std::cmp::Reverse(worktree.folder.components().count()));
        Self { worktrees }
    }

    /// The tracked file `absolute` names in the deepest listed worktree, never one of a worktree
    /// around it; a path that climbs with `..` names none, since a link may stand before it.
    /// O(worktrees) folder comparisons and one set lookup. Never opens it.
    pub(super) fn resolve(&self, absolute: &Path) -> Option<TrackedPath> {
        let (worktree, relative) = self.worktrees.iter().find_map(|worktree| {
            let relative = absolute.strip_prefix(&worktree.folder).ok()?;
            Some((worktree, relative))
        })?;
        let path = git_spelling(relative)?;
        worktree.names.contains(&path).then(|| TrackedPath {
            worktree_id: worktree.id.clone(),
            path,
        })
    }
}

fn git_spelling(relative: &Path) -> Option<String> {
    let names: Option<Vec<&str>> = relative
        .components()
        .map(|component| match component {
            Component::Normal(name) => name.to_str(),
            _ => None,
        })
        .collect();
    Some(names?.join("/"))
}

/// The lists held now; empty until read, and 10 s after the last ask.
#[cfg_attr(
    not(target_os = "macos"),
    expect(dead_code, reason = "no read lists tracked names yet")
)]
pub(super) fn current(_root: &Path) -> Arc<TrackedFiles> {
    Arc::default()
}
