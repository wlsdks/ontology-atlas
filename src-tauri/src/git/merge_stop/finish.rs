//! The commit that ends a merge, once each conflict was settled and stands as it was shown.

use std::collections::HashMap;

use act_door::Turn;
use hardened_git::OperationInProgress;

use super::conflicts::{GitConflict, conflicts};
use super::entries::Entry;
use super::left_marks::marked_and_unlisted;
use super::stopped::{Conflict, InIndex, Stopped};
use super::{FileShown, GitFinishAnswer, NotReady};
use crate::git::repository_commit::GitCommitAnswer;
use crate::git::repository_commit::merge::commit_stopped_merge;
use crate::git::repository_commit::running::Running;

pub(in crate::git) fn finish(
    turn: &Turn,
    running: &Running,
    files: &[FileShown],
) -> Result<GitFinishAnswer, String> {
    let answer = |answer| Ok(GitFinishAnswer::Commit(answer));
    let repo_root = running.repo_root();
    let Some(stopped) = Stopped::read(repo_root)? else {
        return answer(GitCommitAnswer::Changed { paths: Vec::new() });
    };
    if stopped.operation != OperationInProgress::Merge {
        let operation = stopped.operation.name();
        return answer(GitCommitAnswer::Operation { operation });
    }
    let now = conflicts(repo_root, &stopped)?;
    let open = now.iter().filter(|file| file.settled.is_none());
    let paths: Vec<String> = open.map(|file| file.path.clone()).collect();
    if !paths.is_empty() {
        return Ok(GitFinishAnswer::NotReady(NotReady { paths }));
    }
    let paths = marked_and_unlisted(repo_root, &stopped)?;
    if !paths.is_empty() {
        return Ok(GitFinishAnswer::NotReady(NotReady { paths }));
    }
    let shown = files.iter().map(|file| (&*file.path, &*file.stamp));
    let shown: HashMap<&str, &str> = shown.collect();
    let paths = not_as_shown(&now, &shown);
    if !paths.is_empty() {
        return answer(GitCommitAnswer::Changed { paths });
    }
    let on_disk = stopped.conflicts.iter();
    let on_disk = on_disk.filter(|(_, conflict)| !is_of_another_repository(conflict));
    let on_disk: Vec<&str> = on_disk.map(|(path, _)| path.as_str()).collect();
    let commit = commit_stopped_merge(turn, running, None, &on_disk, || {
        let Some(now) = Stopped::read(repo_root)? else {
            return Ok(stopped.conflicts.keys().cloned().collect());
        };
        Ok(not_as_shown(&conflicts(repo_root, &now)?, &shown))
    });
    answer(commit?)
}

/// The files that are open, or are not as the page showed them.
fn not_as_shown(now: &[GitConflict], shown: &HashMap<&str, &str>) -> Vec<String> {
    let differs = now.iter().filter(|file| {
        file.settled.is_none() || shown.get(file.path.as_str()) != Some(&file.stamp.as_str())
    });
    differs.map(|file| file.path.clone()).collect()
}

/// The index has the commit that was chosen for it. Its folder may stand at another one, which
/// taking it from the disk would commit.
fn is_of_another_repository(conflict: &Conflict) -> bool {
    matches!(&conflict.in_index, InIndex::Settled(Some(entry)) if Entry::is_repository(entry))
}
