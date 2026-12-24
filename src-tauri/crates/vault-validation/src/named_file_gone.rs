//! Which of the files a document's text names (`vault_document::named_files`) Git says were deleted.
//! Git is the judge of what a name means: a path it never held is no file, whatever the text says.

use std::collections::HashMap;

use hardened_git::{CommitId, GitReadError, RepoPath, Repository, TouchedCommit};
use source_scan::{DATING_WINDOW_COMMITS, follow_moves};

use crate::history_pages::in_pages;

/// When each of `missing` was deleted, in the order asked: `None` unless the newest commit that
/// touched it, in the window of its page, deleted it, and `None` for a file that commit moved to a
/// name it still has. `missing` holds only paths with no file now, so the window counts the commits
/// that touch them and no others.
pub(crate) fn deletion_dates(
    repository: &Repository,
    from: &CommitId,
    missing: &[RepoPath],
) -> Result<Vec<Option<String>>, GitReadError> {
    in_pages(missing, &|page| {
        let commits = repository.touch_history(Some(from), page, DATING_WINDOW_COMMITS)?;
        let mut deleted = newest_touch_deleted(page, &commits);
        let removed: Vec<RepoPath> = page
            .iter()
            .zip(&deleted)
            .filter(|(_, date)| date.is_some())
            .map(|(path, _)| path.clone())
            .collect();
        let moved = follow_moves(repository, from, &removed, DATING_WINDOW_COMMITS)?;
        for (path, date) in page.iter().zip(&mut deleted) {
            if moved.contains_key(path) {
                *date = None;
            }
        }
        Ok(deleted)
    })
}

/// O(paths + touches).
fn newest_touch_deleted(page: &[RepoPath], commits: &[TouchedCommit]) -> Vec<Option<String>> {
    let mut untouched: HashMap<&str, usize> = page
        .iter()
        .enumerate()
        .map(|(position, path)| (path.as_str(), position))
        .collect();
    let mut deleted = vec![None; page.len()];
    for commit in commits {
        for touch in &commit.touches {
            let Some(position) = untouched.remove(touch.path.as_str()) else {
                continue;
            };
            let is_deletion = touch.blob.bytes().all(|digit| digit == b'0');
            if let Some(slot) = deleted.get_mut(position).filter(|_| is_deletion) {
                *slot = Some(commit.committed_at.clone());
            }
        }
    }
    deleted
}
