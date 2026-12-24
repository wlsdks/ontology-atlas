//! A fix's worktree and `atlas/fix-` branch under the app's data folder, made from the checked-out
//! commit so the checkout's own status stays as it was. Each fix has its own folder,
//! `fix-worktrees/<repo-name>-<hash8>/<branch-leaf>/`, that only Atlas writes in: its worktree is
//! `fix-<id>` there and each check worktree a new `check-<id>` beside it, each a name never used
//! before (`repository::fix_folder`). Git is the record of every fix: the branch, two settings on
//! it naming the place and the shape, and the worktree `git worktree list` shows.
//!
//! Atlas deletes only what it made: a branch named `atlas/fix-…` carrying its settings, the
//! worktree Git records for it in the fix's folder, and the check worktrees there (`deletion`). A
//! worktree moved or deleted by hand is `worktree-gone`, and then nothing is deleted.

pub(crate) mod deletion;
mod files;
mod holdings;
mod names;
mod repository;

#[cfg(test)]
pub(crate) mod tests;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use act_door::Turn;
use tauri::{AppHandle, Manager, Runtime};
use workaround_count::{FixRecord, FixStarted, FixState};

use crate::git::LocalRun;

pub(crate) use names::fix_branch;
use repository::{
    BASE_KEY, PLACE_KEY, SHAPE_KEY, fix_folder, git, git_ok, head_commit, new_fix_place,
    own_folder, read_fix, read_fixes,
};
pub(crate) use repository::{
    Fix, check_worktree, common_dir, new_check_place, pinned_args, pinned_to,
    remove_check_worktrees, verified_admin,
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
    /// The repository of each fix started or listed in this run, by fix id. The page names a fix by
    /// its id alone, so this is how its repository is found again.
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

    pub(in crate::workarounds) fn repository_of(&self, fix_id: &str) -> Option<PathBuf> {
        self.repositories.lock().ok()?.get(fix_id).cloned()
    }

    /// [`Self::repository_of`], or the refusal of a fix this run never heard of.
    pub(crate) fn known_repository_of(&self, fix_id: &str) -> Result<PathBuf, String> {
        let known = self.repository_of(fix_id);
        known.ok_or_else(|| failed("unknown-fix"))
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
pub(crate) struct FixConversations<R: Runtime> {
    pub end_all: fn(&AppHandle<R>, &str) -> Result<(), String>,
}

/// A fix whose branch and worktree Git records, and whose files are not there yet: writing them takes
/// as long as the repository is large, and changes nothing another change can meet.
pub(crate) struct Made {
    repo_root: PathBuf,
    branch: String,
    worktree: PathBuf,
    base_commit: String,
}

impl Made {
    pub(crate) fn fill(&self) -> Result<(), String> {
        // `.` names nothing in a commit of no file, which Git refuses.
        let holds = ["ls-tree", "--name-only", &self.base_commit];
        if git_ok(&self.repo_root, LocalRun::Read, &holds, "add")?.is_empty() {
            return Ok(());
        }
        let [record, worktree] = pinned_args(&self.repo_root, &self.worktree)?;
        let checkout = ["checkout", "--quiet", &self.base_commit, "--", "."];
        let args = [&[record.as_str(), &worktree], &checkout[..]].concat();
        git_ok(&self.repo_root, LocalRun::Write, &args, "add").map(drop)
    }

    pub(crate) fn started(self) -> FixStarted {
        FixStarted {
            fix_id: self.branch.clone(),
            branch: self.branch,
            worktree: self.worktree.to_string_lossy().into_owned(),
            base_commit: self.base_commit,
            brief: String::new(),
        }
    }
}

pub(crate) fn take_back(app: &AppHandle, turn: &Turn, made: &Made) {
    take_back_in(turn, &app.state::<FixStarts>(), made);
}

/// Nobody wrote in it, so it goes with all it holds.
fn take_back_in(_: &Turn, starts: &FixStarts, made: &Made) {
    let path = made.worktree.to_string_lossy();
    let removal = ["worktree", "remove", "--force", &path];
    let _ = git(&made.repo_root, LocalRun::Write, &removal);
    let deletion = ["branch", "-D", &made.branch];
    let _ = git(&made.repo_root, LocalRun::Write, &deletion);
    starts.forget(&made.branch);
}

pub(crate) fn make(
    app: &AppHandle,
    turn: &Turn,
    repo_root: &Path,
    place_id: &str,
    shape: &str,
) -> Result<Made, String> {
    let fixes_root = fixes_root(app)?;
    make_in(
        turn,
        &app.state::<FixStarts>(),
        &fixes_root,
        repo_root,
        place_id,
        shape,
    )
}

pub(crate) fn list(app: &AppHandle, vault_root: &str) -> Result<Vec<FixRecord>, String> {
    let repo_root = repository_of_vault(vault_root)?;
    let fixes_root = fixes_root(app)?;
    list_in(&app.state::<FixStarts>(), &fixes_root, &repo_root)
}

/// Ends every conversation started for the fix, each agent's process group included, before
/// Atlas commits, reads or deletes its files: nothing the agent started can change them after.
pub(crate) fn end_fix_conversations<R: Runtime>(
    app: &AppHandle<R>,
    fix_id: &str,
) -> Result<(), String> {
    (app.state::<FixConversations<R>>().end_all)(app, fix_id)
}

/// `<app data>/fix-worktrees`, made when missing and spelled as the file system resolves it, so the
/// paths Git records compare equal to the ones Atlas builds.
pub(crate) fn fixes_root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let data = app.path().app_data_dir().map_err(|_| failed("app-data"))?;
    let root = data.join(FIXES_FOLDER);
    fs::create_dir_all(&root).map_err(|_| failed("app-data"))?;
    dunce::canonicalize(&root).map_err(|_| failed("app-data"))
}

/// The top of the repository that holds a granted vault.
pub(super) fn repository_of_vault(vault_root: &str) -> Result<PathBuf, String> {
    let (_, repository) = crate::git::vault_and_repository(vault_root)?;
    repository.ok_or_else(|| NO_REPOSITORY.to_string())
}

/// The folder that holds this repository's fixes.
fn group_of(fixes_root: &Path, repo_root: &Path) -> PathBuf {
    fixes_root.join(names::group_name(repo_root))
}

pub(crate) fn make_in(
    turn: &Turn,
    starts: &FixStarts,
    fixes_root: &Path,
    repo_root: &Path,
    place_id: &str,
    shape: &str,
) -> Result<Made, String> {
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
            "--no-checkout",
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
    let made = Made {
        repo_root: repo_root.to_path_buf(),
        branch,
        worktree,
        base_commit,
    };
    // A fix without its settings would be one Atlas no longer recognises.
    mark(repo_root, &made.branch, place_id, shape, &made.base_commit)
        .inspect_err(|_| take_back_in(turn, starts, &made))?;
    starts.remember(&made.branch, repo_root);
    Ok(made)
}

/// Both parts of a start with nobody else there, for tests.
#[cfg(test)]
pub(crate) fn start_in(
    turn: &Turn,
    starts: &FixStarts,
    fixes_root: &Path,
    repo_root: &Path,
    place_id: &str,
    shape: &str,
) -> Result<FixStarted, String> {
    let made = make_in(turn, starts, fixes_root, repo_root, place_id, shape)?;
    made.fill()?;
    Ok(made.started())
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
    if !names::is_fix_branch(fix_id) {
        return Err(failed("not-a-fix"));
    }
    let repo_root = starts.known_repository_of(fix_id)?;
    let fix = read_fix(&repo_root, &group_of(fixes_root, &repo_root), fix_id)?
        .ok_or_else(|| failed("not-a-fix"))?;
    if fix.state == FixState::WorktreeGone {
        return Err(WORKTREE_GONE.to_string());
    }
    // Every caller runs `git` in the worktree next; one whose `.git` file no longer leads to its
    // own record would run it in another repository.
    let common = common_dir(&fix.repo_root)?;
    if verified_admin(&common, &fix.worktree).is_none() {
        return Err(WORKTREE_GONE.to_string());
    }
    Ok(fix)
}
