//! When somebody last used a worktree, by the times of what each use of it writes.

use std::fs;
use std::path::Path;
use std::time::SystemTime;

use super::{AskedOnce, WorktreeTarget};

/// `None` where it cannot be told.
pub(super) fn last_use_of(
    target: &WorktreeTarget,
    files_now: &AskedOnce<'_>,
) -> Option<SystemTime> {
    let head_moved_at = modified_at(&target.git_dir.join("logs").join("HEAD"))?;
    let folder_changed_at = modified_at(&target.path)?;
    let staged_at = modified_at(&target.git_dir.join("index"));
    let built_at = files_now
        .as_ref()?
        .ignored
        .iter()
        .filter_map(|path| changed_within(&target.path.join(path)))
        .max();
    [
        Some(head_moved_at),
        Some(folder_changed_at),
        staged_at,
        built_at,
    ]
    .into_iter()
    .flatten()
    .max()
}

/// Of an ignored entry and what stands directly in it, as Cargo's `target` holds its profiles.
fn changed_within(entry: &Path) -> Option<SystemTime> {
    let inside = fs::read_dir(entry).into_iter().flatten().flatten();
    inside
        .filter_map(|each| modified_at(&each.path()))
        .chain(modified_at(entry))
        .max()
}

fn modified_at(path: &Path) -> Option<SystemTime> {
    fs::symlink_metadata(path).ok()?.modified().ok()
}
