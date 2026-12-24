//! Where a cited file that is gone from its path stands now, by the commits that moved it.

use std::collections::HashMap;

use hardened_git::{CommitId, GitReadError, RepoPath, Repository};

use crate::path_dating::{Dating, DatingCommit, MAX_DATED_PATHS, WantedPath, date_paths};

/// Times one file is followed from name to name.
const MOVES_MAX: usize = 8;

/// The last name history gives a file, and the newest commit that touched it there.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MovedFile {
    pub now: RepoPath,
    pub dated: DatingCommit,
}

/// For each of `gone`, a path with the newest commit that touched it, where the file went. A path no
/// commit moved, deleted or never there, is not in the answer. It is read from history alone, so it
/// holds as long as `from` does; the caller looks whether the file is on disk, as one moved and then
/// deleted is not. A folder is not followed: `git` moves files.
///
/// O(moves) steps, each one `git log` for the commits that moved something and one to date the names
/// they gave.
pub fn follow_moves(
    repository: &Repository,
    from: &CommitId,
    gone: &[(RepoPath, CommitId)],
    max_commits: usize,
) -> Result<HashMap<RepoPath, MovedFile>, GitReadError> {
    let mut found: HashMap<RepoPath, MovedFile> = HashMap::new();
    // Each file by the name it was asked by, its name so far and the commit that ended that name.
    let mut open: Vec<(RepoPath, RepoPath, CommitId)> = gone
        .iter()
        .map(|(path, ended_by)| (path.clone(), path.clone(), ended_by.clone()))
        .collect();
    for _ in 0..MOVES_MAX {
        let mut commits: Vec<CommitId> = Vec::new();
        for (_, _, ended_by) in &open {
            if !commits.contains(ended_by) {
                commits.push(ended_by.clone());
            }
        }
        let renames = repository.renames(&commits)?;
        let moved: Vec<(RepoPath, RepoPath, CommitId)> = open
            .into_iter()
            .filter_map(|(asked, name, by)| {
                let next = renames.get(&by)?.get(&name)?.clone();
                Some((asked, next, by))
            })
            .collect();
        if moved.is_empty() {
            break;
        }
        let dates = newest_touches(repository, from, &moved, max_commits)?;
        open = Vec::new();
        for ((asked, now, moved_by), dated) in moved.into_iter().zip(dates) {
            let Some(newest) = dated else { continue };
            let touched_since = newest.commit != moved_by;
            if touched_since {
                open.push((asked.clone(), now.clone(), newest.commit.clone()));
            }
            found.insert(asked, MovedFile { now, dated: newest });
        }
        if open.is_empty() {
            break;
        }
    }
    Ok(found)
}

fn newest_touches(
    repository: &Repository,
    from: &CommitId,
    moved: &[(RepoPath, RepoPath, CommitId)],
    max_commits: usize,
) -> Result<Vec<Option<DatingCommit>>, GitReadError> {
    let wanted: Vec<WantedPath> = moved
        .iter()
        .map(|(_, now, _)| WantedPath {
            key: now.as_str().to_string(),
            resolved: now.clone(),
            dating: Dating::NewestCommit,
        })
        .collect();
    let mut dates = Vec::with_capacity(wanted.len());
    for page in wanted.chunks(MAX_DATED_PATHS) {
        dates.extend(date_paths(repository, Some(from), page, max_commits)?);
    }
    Ok(dates)
}
