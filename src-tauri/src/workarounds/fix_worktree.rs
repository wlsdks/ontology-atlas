//! A fix's worktree and `atlas/fix-` branch under the app's data folder
//! (`fix-worktrees/<repo-name>-<hash8>/<branch-leaf>`), made from the checked-out commit so the
//! checkout's own status stays as it was. Git is the record of every fix: the branch, two
//! settings on it naming the place and the shape, and the worktree `git worktree list` shows.
//!
//! Atlas deletes only what it made: a branch named `atlas/fix-…` carrying its settings, and the
//! worktree Git records for it at the exact folder Atlas chose, with its check worktree beside it
//! (`<branch-leaf>-base`) when Git records that one detached or on an `atlas/fix-` branch. A
//! worktree moved or deleted by hand is `worktree-gone`, and then nothing is deleted.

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

pub(crate) use names::fix_branch;
use repository::{BASE_KEY, PLACE_KEY, SHAPE_KEY, git, git_ok, head_commit, read_fixes};
pub(crate) use repository::{
    Fix, check_worktree, common_dir, remove_check_worktree, verified_admin,
};

/// The folder under the app's data folder that holds every fix's worktree.
const FIXES_FOLDER: &str = "fix-worktrees";
/// Names tried before a start gives up: `-2` up to this.
const MAX_NAME_TRIES: u32 = 100;

pub(crate) const ALREADY_RUNNING: &str = "already-running";
pub(crate) const NO_REPOSITORY: &str = "no-repository";
pub(crate) const WORKTREE_GONE: &str = "worktree-gone";

/// Where a fix's commands keep their temporary folders and own object store:
/// `<fix group>/.atlas-tmp-<leaf>`, beside the worktree and outside Git.
pub(crate) fn temp_parent_of(worktree: &Path) -> PathBuf {
    let leaf = worktree.file_name().unwrap_or_default().to_string_lossy();
    worktree.with_file_name(format!(".atlas-tmp-{leaf}"))
}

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

/// Ends the fix's running commands and its sessions' reach first: a sandboxed command must not
/// outlive the folder it writes.
pub(crate) fn discard(app: &AppHandle, fix_id: &str) -> Result<(), String> {
    end_fix_commands(app, fix_id);
    discard_in(&app.state::<FixStarts>(), &fixes_root(app)?, fix_id)
}

pub(crate) fn remove(app: &AppHandle, fix_id: &str) -> Result<(), String> {
    end_fix_commands(app, fix_id);
    remove_in(&app.state::<FixStarts>(), &fixes_root(app)?, fix_id)
}

fn end_fix_commands(app: &AppHandle, fix_id: &str) {
    if let Some(terminals) = app.try_state::<crate::acp_terminal::AcpTerminals>() {
        terminals.release_fix(fix_id);
    }
    if let Some(sessions) = app.try_state::<crate::acp::session::AcpSessions>() {
        sessions.end_fix(fix_id);
    }
}

/// `<app data>/fix-worktrees`, made when missing and spelled as the file system resolves it, so the
/// paths Git records compare equal to the ones Atlas builds.
pub(crate) fn fixes_root(app: &AppHandle) -> Result<PathBuf, String> {
    let data = app.path().app_data_dir().map_err(|_| failed("app-data"))?;
    let root = data.join(FIXES_FOLDER);
    // sandbox-residue: Atlas's own folders in its app data, which no command writes.
    fs::create_dir_all(&root).map_err(|_| failed("app-data"))?;
    fs::canonicalize(&root).map_err(|_| failed("app-data"))
}

/// The top of the repository that holds a granted vault.
fn repository_of_vault(vault_root: &str) -> Result<PathBuf, String> {
    let vault = crate::git::validate_vault_dir(vault_root)?;
    crate::git::find_repo_root(&vault)?.ok_or_else(|| NO_REPOSITORY.to_string())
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
    let base_commit = head_commit(repo_root)?;
    let branch = free_name(starts, fixes_root, repo_root, &wanted)?;
    let worktree = group.join(names::leaf(&branch));
    // sandbox-residue: as above.
    fs::create_dir_all(&group).map_err(|_| failed("app-data"))?;
    let path = worktree.to_string_lossy();
    git_ok(
        repo_root,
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
    )?;
    if let Err(error) = mark(repo_root, &branch, place_id, shape, &base_commit) {
        // A fix without its settings would be one Atlas no longer recognises; take it back.
        let _ = git(repo_root, &["worktree", "remove", "--force", &path]);
        let _ = git(repo_root, &["branch", "-D", &branch]);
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
    // sandbox-residue: as above.
    let groups: Vec<PathBuf> = fs::read_dir(fixes_root)
        .map(|entries| entries.flatten().map(|entry| entry.path()).collect())
        .unwrap_or_default();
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
        git_ok(repo_root, &["config", "--local", &name, value], "mark")?;
    }
    Ok(())
}

pub(super) fn list_in(
    starts: &FixStarts,
    fixes_root: &Path,
    repo_root: &Path,
) -> Result<Vec<FixRecord>, String> {
    let fixes = read_fixes(repo_root, &group_of(fixes_root, repo_root))?;
    let common = common_dir(repo_root)?;
    Ok(fixes
        .into_iter()
        .map(|mut fix| {
            starts.remember(&fix.branch, repo_root);
            // The list walks each fix's Git folders too, so the lens says a fix is untrusted
            // before the person presses anything in it.
            if fix.state != FixState::WorktreeGone
                && let Some(admin) =
                    verified_admin(&common, &fix.worktree, &temp_parent_of(&fix.worktree))
                && guard_git_folders(&fix, &common, admin).is_err()
            {
                fix.state = FixState::Untrusted;
            }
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
/// the repository's own record of it, is `worktree-gone`. Each call walks Git's folders of the fix
/// for links a command left (`fix_sandbox::guard_git_folders`); a fix that fails it is
/// `fix-untrusted` from then until it is discarded.
pub(crate) fn located(starts: &FixStarts, fixes_root: &Path, fix_id: &str) -> Result<Fix, String> {
    let fix = found(starts, fixes_root, fix_id)?;
    // Every caller runs `git` in the worktree next; one whose `.git` file no longer leads to its
    // own record would run it in another repository.
    let common = common_dir(&fix.repo_root)?;
    let Some(admin) = verified_admin(&common, &fix.worktree, &temp_parent_of(&fix.worktree)) else {
        return Err(WORKTREE_GONE.to_string());
    };
    // Nor may that `git` pass through a link a sandboxed command left in Git's folders of the fix;
    // a fix whose folders cannot be checked is no longer trusted at all.
    guard_git_folders(&fix, &common, admin)?;
    Ok(fix)
}

/// Walks Git's folders of `fix` (its administrative folder `admin`, its check worktree's, its own
/// object store) for links a command left (`fix_sandbox::guard_git_folders`); `fix-untrusted` once
/// that fails, and from then until the fix is discarded.
fn guard_git_folders(fix: &Fix, common: &Path, admin: PathBuf) -> Result<(), String> {
    let temp_parent = temp_parent_of(&fix.worktree);
    let mut folders = vec![admin, fix_sandbox::private_objects_in(&temp_parent)];
    if let Some(base) = repository::check_worktree(fix)?
        && let Some(base_admin) = repository::recorded_admin(common, &base, &temp_parent)
    {
        folders.push(base_admin);
    }
    fix_sandbox::guard_git_folders(&temp_parent, &folders)
        .map(|_| ())
        .map_err(|_| fix_sandbox::UNTRUSTED_CODE.to_string())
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

/// Deletes the fix's check worktree first, with the copied checks it holds, then the fix's own.
fn delete(fix: &Fix, force: bool) -> Result<(), String> {
    // A lock one of the fix's jobs left would stop `branch -D` below and the person's next `gc`.
    if let Ok(common) = common_dir(&fix.repo_root) {
        fix_sandbox::clear_left_lock(&common, &temp_parent_of(&fix.worktree));
    }
    // A path at `<leaf>-base` Atlas did not make stays where it is.
    repository::remove_check_worktree(&fix.repo_root, &fix.worktree)?;
    let path = fix.worktree.to_string_lossy();
    let mut remove = vec!["worktree", "remove"];
    if force {
        remove.push("--force");
    }
    remove.push(&path);
    git_ok(&fix.repo_root, &remove, "remove")?;
    let delete_branch = if force { "-D" } else { "-d" };
    git_ok(
        &fix.repo_root,
        &["branch", delete_branch, &fix.branch],
        "branch",
    )?;
    // The fix's commands' temporary folders and own object store go with it; every object a
    // command made is already in the repository.
    let _ = fix_sandbox::remove_tree(&temp_parent_of(&fix.worktree));
    // The repository's folder goes once it holds no fix; a folder with anything left stays.
    if let Some(group) = fix.worktree.parent() {
        // sandbox-residue: an empty folder of Atlas's, which `remove_dir` never follows.
        let _ = fs::remove_dir(group);
    }
    Ok(())
}
