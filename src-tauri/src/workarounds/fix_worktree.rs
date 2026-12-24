//! A fix's worktree and `atlas/fix-` branch under the app's data folder, made from the checked-out
//! commit so the checkout's own status stays as it was. Each fix has its own folder,
//! `fix-worktrees/<repo-name>-<hash8>/<branch-leaf>/`, that only Atlas writes in: its worktree is
//! `fix-<id>` there and each check worktree a new `check-<id>` beside it, each a name never used
//! before (`repository::fix_folder`). Git is the record of every fix: the branch, two settings on
//! it naming the place and the shape, and the worktree `git worktree list` shows.
//!
//! Atlas deletes only what it made: a branch named `atlas/fix-…` carrying its settings, the
//! worktree Git records for it in the fix's folder, and the check worktrees there. A worktree
//! moved or deleted by hand is `worktree-gone`, and then nothing is deleted.

mod names;
mod repository;

#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Manager};
use workaround_count::{FixRecord, FixStarted, FixState};

use crate::git::LocalRun;

pub(crate) use names::fix_branch;
use repository::{
    BASE_KEY, PLACE_KEY, SHAPE_KEY, fix_folder, git, git_ok, head_commit, new_fix_place,
    own_folder, read_fixes, recorded_admin, remove_place,
};
pub(crate) use repository::{
    Fix, check_worktree, common_dir, new_check_place, pinned_args, remove_check_worktrees,
    verified_admin,
};

/// The folder under the app's data folder that holds every fix's worktree.
const FIXES_FOLDER: &str = "fix-worktrees";
/// Names tried before a start gives up: `-2` up to this.
const MAX_NAME_TRIES: u32 = 100;

pub(crate) const ALREADY_RUNNING: &str = "already-running";
pub(crate) const NO_REPOSITORY: &str = "no-repository";
pub(crate) const WORKTREE_GONE: &str = "worktree-gone";

/// `worktree-failed:<reason>`.
fn failed(reason: &str) -> String {
    format!("worktree-failed:{reason}")
}

/// What starting fixes keeps while the app runs.
#[derive(Default)]
pub(crate) struct FixStarts {
    /// The repository of each fix started or listed in this run, by fix id. A fix id reaches
    /// discard and remove alone, so this is how they find the repository again.
    repositories: Mutex<HashMap<String, PathBuf>>,
    /// Held through a start, so two quick presses cannot both pass the `already-running` check.
    starting: Mutex<()>,
}

impl FixStarts {
    fn remember(&self, fix_id: &str, repo_root: &Path) {
        if let Ok(mut repositories) = self.repositories.lock() {
            repositories.insert(fix_id.to_string(), repo_root.to_path_buf());
        }
    }

    fn repository_of(&self, fix_id: &str) -> Option<PathBuf> {
        self.repositories.lock().ok()?.get(fix_id).cloned()
    }

    fn holds_elsewhere(&self, fix_id: &str, repo_root: &Path) -> bool {
        self.repository_of(fix_id)
            .is_some_and(|known| known != repo_root)
    }

    fn forget(&self, fix_id: &str) {
        if let Ok(mut repositories) = self.repositories.lock() {
            repositories.remove(fix_id);
        }
    }
}

/// Whoever runs the agents a fix was given to. The root names it, since the agents' own module
/// reads the fixes here.
pub(crate) struct FixConversations {
    pub end_all: fn(&AppHandle, &str) -> Result<(), String>,
}

pub(crate) fn start(
    app: &AppHandle,
    vault_root: &str,
    place_id: &str,
    shape: &str,
) -> Result<FixStarted, String> {
    let repo_root = repository_of_vault(vault_root)?;
    let fixes_root = fixes_root(app)?;
    start_in(
        &app.state::<FixStarts>(),
        &fixes_root,
        &repo_root,
        place_id,
        shape,
    )
}

pub(crate) fn list(app: &AppHandle, vault_root: &str) -> Result<Vec<FixRecord>, String> {
    let repo_root = repository_of_vault(vault_root)?;
    let fixes_root = fixes_root(app)?;
    list_in(&app.state::<FixStarts>(), &fixes_root, &repo_root)
}

/// Ends its conversations first (`end_fix_conversations`).
pub(crate) fn discard(app: &AppHandle, fix_id: &str) -> Result<(), String> {
    end_fix_conversations(app, fix_id)?;
    discard_in(&app.state::<FixStarts>(), &fixes_root(app)?, fix_id)
}

pub(crate) fn remove(app: &AppHandle, fix_id: &str) -> Result<(), String> {
    end_fix_conversations(app, fix_id)?;
    remove_in(&app.state::<FixStarts>(), &fixes_root(app)?, fix_id)
}

/// Ends every conversation started for the fix, each agent's process group included, before
/// Atlas commits, reads or deletes its files: nothing the agent started can change them after.
pub(crate) fn end_fix_conversations(app: &AppHandle, fix_id: &str) -> Result<(), String> {
    (app.state::<FixConversations>().end_all)(app, fix_id)
}

/// `<app data>/fix-worktrees`, made when missing and spelled as the file system resolves it, so the
/// paths Git records compare equal to the ones Atlas builds.
pub(crate) fn fixes_root(app: &AppHandle) -> Result<PathBuf, String> {
    let data = app.path().app_data_dir().map_err(|_| failed("app-data"))?;
    let root = data.join(FIXES_FOLDER);
    fs::create_dir_all(&root).map_err(|_| failed("app-data"))?;
    dunce::canonicalize(&root).map_err(|_| failed("app-data"))
}

/// The top of the repository that holds a granted vault.
fn repository_of_vault(vault_root: &str) -> Result<PathBuf, String> {
    let (_, repository) = crate::git::vault_and_repository(vault_root)?;
    repository.ok_or_else(|| NO_REPOSITORY.to_string())
}

/// The folder that holds this repository's fixes.
fn group_of(fixes_root: &Path, repo_root: &Path) -> PathBuf {
    fixes_root.join(names::group_name(repo_root))
}

pub(crate) fn start_in(
    starts: &FixStarts,
    fixes_root: &Path,
    repo_root: &Path,
    place_id: &str,
    shape: &str,
) -> Result<FixStarted, String> {
    let wanted = names::fix_branch(shape, place_id)?;
    let _starting = starts.starting.lock().map_err(|_| failed("busy"))?;
    let group = group_of(fixes_root, repo_root);
    let fixes = read_fixes(repo_root, &group)?;
    if fixes
        .iter()
        .any(|fix| fix.place_id == place_id && fix.state == FixState::Open)
    {
        return Err(ALREADY_RUNNING.to_string());
    }
    // The commit of the fix would be refused once the agent is done.
    if !crate::git::has_identity(repo_root, &[]).map_err(|reason| failed(&reason))? {
        return Err(crate::git::NO_IDENTITY.to_string());
    }
    let base_commit = head_commit(repo_root)?;
    let branch = free_name(starts, fixes_root, repo_root, &wanted)?;
    own_folder(&group)?;
    let folder = fix_folder(&group, &branch);
    own_folder(&folder)?;
    let worktree = new_fix_place(&folder)?;
    let path = worktree.to_string_lossy();
    git_ok(
        repo_root,
        LocalRun::Write,
        &[
            "worktree",
            "add",
            "--quiet",
            "-b",
            &branch,
            &path,
            &base_commit,
        ],
        "add",
    )
    .inspect_err(|_| {
        let _ = fs::remove_dir(&worktree);
    })?;
    if let Err(error) = mark(repo_root, &branch, place_id, shape, &base_commit) {
        // A fix without its settings would be one Atlas no longer recognises; take it back.
        let _ = git(
            repo_root,
            LocalRun::Write,
            &["worktree", "remove", "--force", &path],
        );
        let _ = git(repo_root, LocalRun::Write, &["branch", "-D", &branch]);
        return Err(error);
    }
    starts.remember(&branch, repo_root);
    Ok(FixStarted {
        fix_id: branch.clone(),
        branch,
        worktree: worktree.to_string_lossy().into_owned(),
        base_commit,
        brief: String::new(),
    })
}

/// The first of `wanted`, `wanted-2`, … that no branch in the repository takes (ignoring case),
/// no fix folder of any repository takes, and no fix of another repository known in this run
/// takes, so a fix id names one fix across repositories.
fn free_name(
    starts: &FixStarts,
    fixes_root: &Path,
    repo_root: &Path,
    wanted: &str,
) -> Result<String, String> {
    let taken: Vec<String> = repository::atlas_branches(repo_root)?
        .into_keys()
        .map(|name| name.to_ascii_lowercase())
        .collect();
    let groups: Vec<PathBuf> = fs::read_dir(fixes_root)
        .map_or_default(|entries| entries.flatten().map(|entry| entry.path()).collect());
    (1..=MAX_NAME_TRIES)
        .map(|n| names::numbered(wanted, n))
        .find(|candidate| {
            let leaf = names::leaf(candidate);
            !taken.contains(&candidate.to_ascii_lowercase())
                && !groups
                    .iter()
                    .any(|group| fs::symlink_metadata(group.join(leaf)).is_ok())
                && !starts.holds_elsewhere(candidate, repo_root)
        })
        .ok_or_else(|| failed("no-name"))
}

/// Writes the settings that make the branch a fix Atlas recognises.
fn mark(
    repo_root: &Path,
    branch: &str,
    place_id: &str,
    shape: &str,
    base_commit: &str,
) -> Result<(), String> {
    for (key, value) in [
        (PLACE_KEY, place_id),
        (SHAPE_KEY, shape),
        (BASE_KEY, base_commit),
    ] {
        let name = format!("branch.{branch}.{key}");
        git_ok(
            repo_root,
            LocalRun::Write,
            &["config", "--local", &name, value],
            "mark",
        )?;
    }
    Ok(())
}

pub(super) fn list_in(
    starts: &FixStarts,
    fixes_root: &Path,
    repo_root: &Path,
) -> Result<Vec<FixRecord>, String> {
    let fixes = read_fixes(repo_root, &group_of(fixes_root, repo_root))?;
    Ok(fixes
        .into_iter()
        .map(|fix| {
            starts.remember(&fix.branch, repo_root);
            FixRecord {
                fix_id: fix.branch.clone(),
                branch: fix.branch,
                worktree: fix.worktree.to_string_lossy().into_owned(),
                place_id: fix.place_id,
                shape: fix.shape,
                state: fix.state,
                verdict: None,
            }
        })
        .collect())
}

/// The fix `fix_id` names, read again from Git, with its worktree where Atlas put it. Refuses a
/// name Atlas would not have made, a fix not started or listed in this run, and a branch without
/// Atlas's settings; a worktree moved or deleted by hand, or whose `.git` file no longer leads to
/// the repository's own record of it, is `worktree-gone`.
pub(crate) fn located(starts: &FixStarts, fixes_root: &Path, fix_id: &str) -> Result<Fix, String> {
    let fix = found(starts, fixes_root, fix_id)?;
    // Every caller runs `git` in the worktree next; one whose `.git` file no longer leads to its
    // own record would run it in another repository.
    let common = common_dir(&fix.repo_root)?;
    if verified_admin(&common, &fix.worktree).is_none() {
        return Err(WORKTREE_GONE.to_string());
    }
    Ok(fix)
}

/// The fix `fix_id` names as Git records it, its worktree not yet checked. Only what runs `git`
/// from the checked-out folder alone, as deleting does, may use it unchecked.
fn found(starts: &FixStarts, fixes_root: &Path, fix_id: &str) -> Result<Fix, String> {
    if !names::is_fix_branch(fix_id) {
        return Err(failed("not-a-fix"));
    }
    let repo_root = starts
        .repository_of(fix_id)
        .ok_or_else(|| failed("unknown-fix"))?;
    let group = group_of(fixes_root, &repo_root);
    let fix = read_fixes(&repo_root, &group)?
        .into_iter()
        .find(|fix| fix.branch == fix_id)
        .ok_or_else(|| failed("not-a-fix"))?;
    if fix.state == FixState::WorktreeGone || !fix.worktree.starts_with(fixes_root) {
        return Err(WORKTREE_GONE.to_string());
    }
    Ok(fix)
}

/// Deletes the fix's check worktree and its own, with whatever they hold, and then its branch.
pub(super) fn discard_in(
    starts: &FixStarts,
    fixes_root: &Path,
    fix_id: &str,
) -> Result<(), String> {
    let fix = found(starts, fixes_root, fix_id)?;
    delete(&fix, true)?;
    starts.forget(fix_id);
    Ok(())
}

/// Deletes the worktree and branch of a fix whose branch the checkout has merged. Git keeps a
/// worktree with changes not committed, and a branch HEAD does not hold.
pub(super) fn remove_in(starts: &FixStarts, fixes_root: &Path, fix_id: &str) -> Result<(), String> {
    let fix = found(starts, fixes_root, fix_id)?;
    if fix.state != FixState::Merged {
        return Err(failed("not-merged"));
    }
    delete(&fix, false)?;
    starts.forget(fix_id);
    Ok(())
}

/// Deletes the fix's check worktrees first, then its own, then its branch. Its conversations have
/// ended; Atlas deletes the folders itself, following no link, and the repository's records of
/// them, rather than have `git` walk a tree a job of the agent may still change. Without `force`,
/// a worktree holding anything not committed stays, as `git worktree remove` would keep it; what a
/// fix's commit leaves out (`fix_check::holds_work`) does not count, and goes with it.
fn delete(fix: &Fix, force: bool) -> Result<(), String> {
    repository::remove_check_worktrees(&fix.repo_root, &fix.worktree)?;
    if !force && super::fix_check::holds_work(&fix.repo_root, &fix.worktree)? {
        return Err(failed("remove"));
    }
    let common = common_dir(&fix.repo_root)?;
    let record = recorded_admin(&common, &fix.worktree);
    remove_place(&fix.worktree)?;
    if let Some(record) = record {
        fs::remove_dir_all(record).map_err(|_| failed("remove"))?;
    }
    let delete_branch = if force { "-D" } else { "-d" };
    git_ok(
        &fix.repo_root,
        LocalRun::Write,
        &["branch", delete_branch, &fix.branch],
        "branch",
    )?;
    // The fix's folder, then the repository's, go once empty; one with anything left stays, and
    // its name is not used again.
    if let Some(folder) = fix.worktree.parent() {
        let _ = fs::remove_dir(folder);
        if let Some(group) = folder.parent() {
            let _ = fs::remove_dir(group);
        }
    }
    Ok(())
}
