//! What a fix's worktree and branch hold, read before either is deleted. An agent wrote in the
//! worktree, so Git runs from the checked-out folder, on the repository's own record of it.

use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io;
use std::path::{Path, PathBuf};

use confined_files::FileStamp;
use hardened_git::{ENTRIES_LOOKED_AT, OperationInProgress, branches_held, repositories_inside};

use super::repository::{
    FIX_PLACE, Fix, Recorded, common_dir, fix_folder, git_ok, is_place, read_fix, recorded_admin,
    recorded_worktrees, worktree_in_place,
};
use crate::git::LocalRun;
use crate::workarounds::fix_check::{Uncommitted, uncommitted};
use crate::workarounds::operations::{FixCommit, FixDeleteFailure};

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Holdings {
    pub(super) worktree: PathBuf,
    /// The branch's commit.
    pub(super) tip: String,
    /// Newest first: those no other ref holds.
    pub(super) commits: Vec<FixCommit>,
    pub(super) changes: Uncommitted,
    files: Files,
}

impl Holdings {
    /// What may be under way is read before the files, which may still change, and again after
    /// them.
    pub(super) fn read(
        repo_root: &Path,
        group: &Path,
        branch: &str,
    ) -> Result<Self, FixDeleteFailure> {
        let fix = read_fix(repo_root, group, branch)
            .map_err(unread)?
            .ok_or(FixDeleteFailure::NotAFix)?;
        let worktree = standing(&fix, group)?;
        match repositories_inside(&worktree, ENTRIES_LOOKED_AT) {
            Ok(inside) if inside.is_empty() => {}
            Ok(_) => return Err(FixDeleteFailure::HoldsRepository),
            Err(_) => return Err(FixDeleteFailure::Unreadable),
        }
        let commits = commits_only_on(&fix)?;
        let files = Files::of(&worktree)?;
        let changes = uncommitted(repo_root, &worktree).map_err(unread)?;
        if Files::of(&worktree)? != files {
            return Err(FixDeleteFailure::StillChanging);
        }
        if standing(&fix, group)? != worktree {
            return Err(FixDeleteFailure::StillChanging);
        }
        Ok(Self {
            worktree,
            tip: fix.tip,
            commits,
            changes,
            files,
        })
    }
}

fn unread(why: impl std::fmt::Display) -> FixDeleteFailure {
    log::warn!("a fix could not be read: {why}");
    FixDeleteFailure::Unreadable
}

/// The fix's worktree, once it stands on the fix's branch and that branch is wanted nowhere else.
fn standing(fix: &Fix, group: &Path) -> Result<PathBuf, FixDeleteFailure> {
    let listed = recorded_worktrees(&fix.repo_root).map_err(unread)?;
    let common = common_dir(&fix.repo_root).map_err(unread)?;
    let folder = fix_folder(group, &fix.branch);
    let own = listed
        .iter()
        .find(|entry| {
            is_place(&folder, FIX_PLACE, &entry.path)
                && worktree_in_place(&entry.path, Some(&entry.path))
        })
        .ok_or(FixDeleteFailure::WorktreeGone)?;
    let record = recorded_admin(&common, &own.path).ok_or(FixDeleteFailure::WorktreeGone)?;
    // A rebase leaves the worktree on no branch, and may hold back changes no file shows.
    if OperationInProgress::in_git_dir(&record).is_some() {
        return Err(FixDeleteFailure::OperationOpen);
    }
    let is_on_it = |entry: &Recorded| entry.branch.as_ref() == Some(&fix.branch);
    if !is_on_it(own) {
        return Err(FixDeleteFailure::HeadElsewhere);
    }
    let mut others = listed.iter().filter(|entry| entry.path != own.path);
    if others.any(|entry| entry.path.starts_with(&own.path)) {
        return Err(FixDeleteFailure::HoldsRepository);
    }
    let mut others = listed.iter().filter(|entry| entry.path != own.path);
    if others.any(is_on_it) || is_held_elsewhere(&common, &record, &fix.branch)? {
        return Err(FixDeleteFailure::BranchInUse);
    }
    Ok(own.path.clone())
}

/// A rebase elsewhere comes back to the branch, which `git worktree list` then does not say.
fn is_held_elsewhere(
    common: &Path,
    own_record: &Path,
    branch: &str,
) -> Result<bool, FixDeleteFailure> {
    let unread = |_: io::Error| FixDeleteFailure::Unreadable;
    let mut git_dirs = vec![common.to_path_buf()];
    for record in fs::read_dir(common.join("worktrees")).map_err(unread)? {
        git_dirs.push(record.map_err(unread)?.path());
    }
    for git_dir in git_dirs.iter().filter(|git_dir| *git_dir != own_record) {
        if branches_held(git_dir).map_err(unread)?.contains(branch) {
            return Ok(true);
        }
    }
    Ok(false)
}

fn commits_only_on(fix: &Fix) -> Result<Vec<FixCommit>, FixDeleteFailure> {
    let but_its_own = format!("--exclude=refs/heads/{}", fix.branch);
    let printed = git_ok(
        &fix.repo_root,
        LocalRun::Read,
        &[
            "log",
            "--format=%H%x00%s",
            &fix.tip,
            "--not",
            &but_its_own,
            // `--all` would count the HEAD of the fix's own worktree.
            "--glob=refs/*",
        ],
        "log",
    )
    .map_err(unread)?;
    Ok(printed
        .lines()
        .filter_map(|line| line.split_once('\0'))
        .map(|(sha, subject)| FixCommit {
            sha: sha.to_string(),
            subject: subject.to_string(),
        })
        .collect())
}

/// Every file as it stands, ignored ones too, so that one written since tells itself.
#[derive(Debug, PartialEq, Eq)]
struct Files {
    count: u64,
    /// The sum of a hash of each, since a folder is not listed in one order.
    stamps: u64,
}

impl Files {
    fn of(worktree: &Path) -> Result<Self, FixDeleteFailure> {
        let unread = |error: io::Error| match error.kind() {
            io::ErrorKind::NotFound => FixDeleteFailure::StillChanging,
            _ => FixDeleteFailure::Unreadable,
        };
        let mut files = Self {
            count: 0,
            stamps: 0,
        };
        let mut folders = vec![worktree.to_path_buf()];
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(&folder).map_err(unread)? {
                let entry = entry.map_err(unread)?;
                let path = entry.path();
                let mut hasher = DefaultHasher::new();
                FileStamp::of_name(&path).map_err(unread)?.hash(&mut hasher);
                path.hash(&mut hasher);
                files.count += 1;
                files.stamps = files.stamps.wrapping_add(hasher.finish());
                if entry.file_type().map_err(unread)?.is_dir() {
                    folders.push(path);
                }
            }
        }
        Ok(files)
    }
}
