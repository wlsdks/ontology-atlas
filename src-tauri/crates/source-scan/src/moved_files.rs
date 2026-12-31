//! Where a cited file that is gone from its path stands now, by the commits that moved it.

use std::collections::{HashMap, HashSet};

use confined_files::names_hidden_or_credential_file;
use hardened_git::{BlobAt, CommitId, GitReadError, RepoPath, Repository};

use crate::path_dating::{DatingCommit, MAX_DATED_PATHS, one_utc_form};

/// Times one file is followed from name to name.
const MOVES_MAX: usize = 8;

/// The names commits gave a file after the one it was asked by, the last one the name it has now,
/// and the newest commit that touched it under any of its names: an edit merged from a branch that
/// still had the earlier name changed this file too.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MovedFile {
    pub later_names: Vec<RepoPath>,
    pub dated: DatingCommit,
}

/// The names of one file in the order it had them, the first the one it was asked by.
type Names = Vec<RepoPath>;

/// How far a gone file could be followed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MoveTrail {
    /// Every name it was found to have had, the one it was asked by first. The answer can change only
    /// with a commit that touches one of them.
    pub names: Vec<RepoPath>,
    /// `None` when it is in no answer of [`follow_moves`].
    pub moved: Option<MovedFile>,
}

/// Where each of `gone`, paths that are not in the working tree, went. A path is not in the answer
/// when no commit moved it, when it was deleted after a move, when `from` still holds it (its removal
/// is not committed) or when a move hid it or named it as a credential. It is read from history alone,
/// so it holds as long as `from` does; the caller looks whether the file is on disk. A folder is not
/// followed: `git` moves files.
///
/// O(moves) steps, each a look at `from`, one `git log` for the commits that ended the names and one
/// for what those commits moved; then one `git log` that dates the files.
pub fn follow_moves(
    repository: &Repository,
    from: &CommitId,
    gone: &[RepoPath],
    max_commits: usize,
) -> Result<HashMap<RepoPath, MovedFile>, GitReadError> {
    let trails = trace_moves(repository, from, gone, max_commits)?.into_iter();
    Ok(trails
        .filter_map(|(path, trail)| Some((path, trail.moved?)))
        .collect())
}

/// [`follow_moves`] with the names each of `gone` had, those that lead nowhere too.
pub fn trace_moves(
    repository: &Repository,
    from: &CommitId,
    gone: &[RepoPath],
    max_commits: usize,
) -> Result<HashMap<RepoPath, MoveTrail>, GitReadError> {
    let mut ended: Vec<Names> = Vec::new();
    let mut arrived: Vec<Names> = Vec::new();
    let mut open: Vec<Names> = gone.iter().map(|path| vec![path.clone()]).collect();
    for _ in 0..=MOVES_MAX {
        let (standing, left) = standing_at(repository, from, std::mem::take(&mut open))?;
        let (moved, still_there): (Vec<_>, Vec<_>) =
            standing.into_iter().partition(|names| names.len() > 1);
        arrived.extend(moved);
        ended.extend(still_there);
        if left.is_empty() {
            break;
        }
        let ended_by = removals(repository, from, &left, max_commits)?;
        let commits: HashSet<CommitId> = ended_by.values().cloned().collect();
        let renames = repository.renames(&commits.into_iter().collect::<Vec<_>>())?;
        for mut names in left {
            let next = names
                .last()
                .and_then(|last| renames.get(ended_by.get(last)?)?.get(last));
            match next {
                Some(next) if !names.contains(next) && !became_private(&names, next) => {
                    names.push(next.clone());
                    open.push(names);
                }
                _ => ended.push(names),
            }
        }
    }
    let mut dated = dated(repository, from, &arrived, max_commits)?;
    let trails = arrived.into_iter().chain(ended).chain(open);
    Ok(trails
        .filter_map(|names| {
            let asked = names.first()?.clone();
            let moved = dated.remove(&asked);
            Some((asked, MoveTrail { names, moved }))
        })
        .collect())
}

fn became_private(names: &[RepoPath], next: &RepoPath) -> bool {
    let was_private = names
        .first()
        .is_some_and(|asked| names_hidden_or_credential_file(asked.as_str()));
    !was_private && names_hidden_or_credential_file(next.as_str())
}

/// The files whose last name is a file of the commit `from`, and the ones whose last name is not.
fn standing_at(
    repository: &Repository,
    from: &CommitId,
    files: Vec<Names>,
) -> Result<(Vec<Names>, Vec<Names>), GitReadError> {
    let last_names: Vec<BlobAt> = files
        .iter()
        .filter_map(|names| names.last())
        .map(|name| BlobAt {
            commit: from.clone(),
            path: name.clone(),
        })
        .collect();
    let sizes = repository.blob_sizes(&last_names)?;
    let (standing, left): (Vec<_>, Vec<_>) = files
        .into_iter()
        .zip(sizes)
        .partition(|(_, size)| size.is_some());
    let names = |files: Vec<(Names, Option<u64>)>| files.into_iter().map(|(names, _)| names);
    Ok((names(standing).collect(), names(left).collect()))
}

/// For the last name of each file, the newest commit that took it away. The newest commit that only
/// touched it may be an edit on the other side of a merge.
fn removals(
    repository: &Repository,
    from: &CommitId,
    files: &[Names],
    max_commits: usize,
) -> Result<HashMap<RepoPath, CommitId>, GitReadError> {
    let last_names: Vec<RepoPath> = files
        .iter()
        .filter_map(|names| names.last().cloned())
        .collect();
    let mut ended_by = HashMap::new();
    for page in last_names.chunks(MAX_DATED_PATHS) {
        for commit in repository.touch_history_of_every_side(Some(from), page, max_commits)? {
            for touch in commit.touches.iter().filter(|touch| touch.is_removal()) {
                if let Some(path) = RepoPath::new(&touch.path) {
                    ended_by
                        .entry(path)
                        .or_insert_with(|| commit.commit.clone());
                }
            }
        }
    }
    Ok(ended_by)
}

/// Dates each file by the newest commit that touched any of its names, all asked together so that
/// Git leaves out no side of a merge that changed one of them. A file nothing in the window touched,
/// or only the commit a shallow clone is cut at, has no date and is left out.
fn dated(
    repository: &Repository,
    from: &CommitId,
    files: &[Names],
    max_commits: usize,
) -> Result<HashMap<RepoPath, MovedFile>, GitReadError> {
    let mut found = HashMap::new();
    if files.is_empty() {
        return Ok(found);
    }
    let cut_at = repository.shallow_commits()?;
    for page in files.chunks(MAX_DATED_PATHS / (MOVES_MAX + 1)) {
        let asked: Vec<RepoPath> = page.iter().flatten().cloned().collect();
        let mut by_name: HashMap<&str, Vec<usize>> = HashMap::new();
        for (place, names) in page.iter().enumerate() {
            for name in names {
                by_name.entry(name.as_str()).or_default().push(place);
            }
        }
        let mut dates: Vec<Option<DatingCommit>> = vec![None; page.len()];
        for commit in repository.touch_history(Some(from), &asked, max_commits)? {
            for touch in &commit.touches {
                for place in by_name.get(touch.path.as_str()).into_iter().flatten() {
                    if let Some(date @ None) = dates.get_mut(*place) {
                        *date = Some(DatingCommit {
                            commit: commit.commit.clone(),
                            committed_at: one_utc_form(&commit.committed_at),
                        });
                    }
                }
            }
        }
        for (names, date) in page.iter().zip(dates) {
            let date = date.filter(|date| !cut_at.contains(&date.commit));
            if let (Some((asked, later_names)), Some(dated)) = (names.split_first(), date) {
                let later_names = later_names.to_vec();
                found.insert(asked.clone(), MovedFile { later_names, dated });
            }
        }
    }
    Ok(found)
}
