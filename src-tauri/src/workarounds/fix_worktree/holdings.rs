//! What a fix's folders and branch hold, read before any of it is deleted. An agent wrote in the
//! folders, so Git runs from the checked-out folder, on the repository's own records of them.

use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};

use hardened_git::{
    ENTRIES_LOOKED_AT, OperationInProgress, branches_held_in_any, repositories_inside,
};

use super::files::{Files, names_in};
use super::repository::{
    CHECK_PLACE, FIX_PLACE, Fix, common_dir, fix_folder, git_ok, is_being_deleted, links_in,
    places, read_fix, record_of, recorded_worktrees, records_of_gone, worktree_in_place,
};
use workaround_count::FixState;

use crate::git::LocalRun;
use crate::workarounds::fix_check::{
    Uncommitted, changed_by_the_check, commits_of_no_branch, uncommitted,
};
use crate::workarounds::operations::{FixCommit, FixDeleteFailure, FixStands};

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Holdings {
    pub(super) stands: FixStands,
    /// Where the fix's worktree is, or was.
    pub(super) worktree: PathBuf,
    /// The branch's commit.
    pub(super) tip: String,
    /// Newest first: those no other branch, tag or remote branch holds.
    pub(super) commits: Vec<FixCommit>,
    /// How many commits only the records of the folders still name, those already gone included.
    pub(super) unnamed_commits: u32,
    pub(super) changes: Uncommitted,
    /// What the check changed in a worktree of its own.
    pub(super) checked: Vec<String>,
    /// Those of the worktree, then those of its check.
    pub(super) folders: Vec<Folder>,
    /// Links under the name of such a folder.
    pub(super) links: Vec<PathBuf>,
}

/// A folder that goes.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct Folder {
    pub(super) path: PathBuf,
    /// The repository's own, where it still has one.
    pub(super) record: Option<PathBuf>,
    pub(super) files: Files,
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
        let found = standing(&fix, group)?;
        let commits = commits_only_on(&fix)?;
        let mut folders = Vec::new();
        for (path, record) in found.places.iter().chain(&found.checks) {
            folders.push(Folder {
                path: path.clone(),
                record: record.clone(),
                files: files_of(path)?,
            });
        }
        let gone = records_of_gone(repo_root, &fix_folder(group, branch)).map_err(unread)?;
        let records = folders.iter().filter_map(|it| it.record.as_deref());
        let records: Vec<&Path> = records.chain(gone.iter().map(PathBuf::as_path)).collect();
        let unnamed_commits = commits_of_no_branch(repo_root, &records).map_err(unread)?;
        let (mut changes, mut checked) = (Uncommitted::default(), Vec::new());
        let (places, checks) = folders.split_at(found.places.len());
        for Folder { path, record, .. } in places {
            let mut held = match record {
                Some(record) => uncommitted(repo_root, record, path).map_err(unread)?,
                None => Uncommitted {
                    kept: names_in(path).map_err(unread)?,
                    ..Uncommitted::default()
                },
            };
            if fix.is_starting {
                held.leave_out(&held_by(&fix)?);
            }
            if places.len() > 1 {
                held.name_its_folder(path);
            }
            changes.extend(held);
        }
        for Folder { path, record, .. } in checks {
            let of_the_check = match record {
                Some(record) => changed_by_the_check(repo_root, record, path, &fix.tip),
                None => names_in(path).map_err(|error| error.to_string()),
            };
            checked.extend(of_the_check.map_err(unread)?);
        }
        for folder in &folders {
            if files_of(&folder.path)? != folder.files {
                return Err(FixDeleteFailure::StillChanging);
            }
        }
        if standing(&fix, group)? != found {
            return Err(FixDeleteFailure::StillChanging);
        }
        Ok(Self {
            stands: found.stands,
            worktree: found.worktree,
            tip: fix.tip,
            commits,
            unnamed_commits,
            changes,
            checked,
            folders,
            links: found.links,
        })
    }

    /// Whether the branch would take with it what it did as `self` was read.
    pub(super) fn has_the_branch_of(&self, seen: &Self) -> bool {
        self.stands == FixStands::BranchOnly
            && self.folders.is_empty()
            && (&self.tip, &self.commits) == (&seen.tip, &seen.commits)
    }
}

fn unread(why: impl std::fmt::Display) -> FixDeleteFailure {
    log::warn!("a fix could not be read: {why}");
    FixDeleteFailure::Unreadable
}

fn files_of(folder: &Path) -> Result<Files, FixDeleteFailure> {
    Files::of(folder).map_err(|error| match error.kind() {
        io::ErrorKind::NotFound => FixDeleteFailure::StillChanging,
        _ => FixDeleteFailure::Unreadable,
    })
}

#[derive(PartialEq)]
struct Standing {
    stands: FixStands,
    worktree: PathBuf,
    /// Every folder that is or was the fix's worktree, each with the repository's record of it.
    places: Vec<(PathBuf, Option<PathBuf>)>,
    /// Those of its check.
    checks: Vec<(PathBuf, Option<PathBuf>)>,
    links: Vec<PathBuf>,
}

/// The folders of the fix, once nothing in them is half done and its branch is wanted nowhere else.
fn standing(fix: &Fix, group: &Path) -> Result<Standing, FixDeleteFailure> {
    let listed = recorded_worktrees(&fix.repo_root).map_err(unread)?;
    let common = common_dir(&fix.repo_root).map_err(unread)?;
    let folder = fix_folder(group, &fix.branch);
    let with_records = |prefix| {
        let places = places(&folder, prefix).map_err(unread)?;
        let with_record = |place: PathBuf| {
            let record = record_of(&common, &place);
            (place, record)
        };
        Ok(places.into_iter().map(with_record).collect::<Vec<_>>())
    };
    let (places, checks) = (with_records(FIX_PLACE)?, with_records(CHECK_PLACE)?);
    let is_whole = |(place, record): &&(PathBuf, Option<PathBuf>)| {
        record.is_some() && !is_being_deleted(place) && worktree_in_place(place, Some(place))
    };
    let whole = places.iter().find(is_whole);
    let half_deleted = places.iter().find(|(place, _)| is_being_deleted(place));
    let (stands, worktree) = match (whole, half_deleted, places.first()) {
        (Some(whole), _, _) if fix.state == FixState::StartStopped => {
            (FixStands::HalfStarted, Some(whole))
        }
        (Some(whole), _, _) => (FixStands::Whole, Some(whole)),
        (None, Some(half), _) => (FixStands::HalfDeleted, Some(half)),
        (None, None, Some(left)) => (FixStands::LeftOver, Some(left)),
        (None, None, None) => (FixStands::BranchOnly, None),
    };
    let worktree = worktree.map(|(place, _)| place.clone());
    for (place, record) in places.iter().chain(&checks) {
        // Git's own folder in place of its file: a repository that somebody made here.
        if place.join(".git").is_dir() {
            return Err(FixDeleteFailure::HoldsRepository);
        }
        if let Some(record) = record {
            // A rebase leaves the worktree on no branch, and may hold back changes no file shows.
            if OperationInProgress::in_git_dir(record).is_some() {
                return Err(FixDeleteFailure::OperationOpen);
            }
            if record.join("locked").exists() {
                return Err(FixDeleteFailure::Locked);
            }
        }
        if listed
            .iter()
            .any(|it| it.path != *place && it.path.starts_with(place))
        {
            return Err(FixDeleteFailure::HoldsRepository);
        }
        match repositories_inside(place, ENTRIES_LOOKED_AT) {
            Ok(inside) if inside.is_empty() => {}
            Ok(_) => return Err(FixDeleteFailure::HoldsRepository),
            Err(_) => return Err(FixDeleteFailure::Unreadable),
        }
    }
    if let (FixStands::Whole | FixStands::HalfStarted, Some(place)) = (stands, &worktree) {
        let own = listed.iter().find(|entry| entry.path == *place);
        match own.ok_or(FixDeleteFailure::Unreadable)? {
            entry if entry.branch.as_ref() == Some(&fix.branch) => {}
            _ => return Err(FixDeleteFailure::HeadElsewhere),
        }
    }
    // One whose folder is gone is no checkout any more. A rebase elsewhere comes back to the branch,
    // which `git worktree list` then does not say.
    let is_a_checkout_of_it =
        |path: &Path| path.exists() && places.iter().all(|(place, _)| place != path);
    let mut on_it = listed
        .iter()
        .filter(|it| it.branch.as_ref() == Some(&fix.branch));
    if on_it.any(|entry| is_a_checkout_of_it(&entry.path))
        || branches_held_in_any(&common, None)
            .map_err(unread)?
            .contains(&fix.branch)
    {
        return Err(FixDeleteFailure::BranchInUse);
    }
    Ok(Standing {
        stands,
        worktree: worktree.unwrap_or_else(|| fix.worktree.clone()),
        places,
        checks,
        links: links_in(&folder).map_err(unread)?,
    })
}

/// Every path the fix's commit holds. In a worktree whose files were never all written, Atlas alone
/// wrote what stands there, whole or not, and as Git checks it out.
fn held_by(fix: &Fix) -> Result<HashSet<String>, FixDeleteFailure> {
    let listed = ["ls-tree", "-r", "-z", "--name-only", &fix.tip];
    let listed = git_ok(&fix.repo_root, LocalRun::Read, &listed, "ls-tree").map_err(unread)?;
    Ok(listed.split('\0').map(str::to_string).collect())
}

fn commits_only_on(fix: &Fix) -> Result<Vec<FixCommit>, FixDeleteFailure> {
    // A stash is no place where a person looks for a commit, so it holds none here.
    let but_its_own = format!("--exclude={}", fix.branch);
    let printed = git_ok(
        &fix.repo_root,
        LocalRun::Read,
        &[
            "log",
            "--format=%H%x00%s",
            &fix.tip,
            "--not",
            &but_its_own,
            "--branches",
            "--tags",
            "--remotes",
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
