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

pub mod deletion;
mod files;
mod holdings;
mod names;
mod repository;

#[cfg(test)]
pub(crate) mod tests;

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use act_door::Turn;
use tauri::{AppHandle, Manager, Runtime};
use workaround_count::{FixRecord, FixStarted, FixState};

use super::fix_check::FixVerdicts;
use git_calls::runner::LocalRun;

pub(crate) use names::fix_branch;
use repository::{
    BASE_KEY, Litter, PLACE_KEY, SHAPE_KEY, STARTING_KEY, fix_folder, git, git_ok, head_commit,
    new_fix_place, own_folder, read_fix, read_fixes, remove_empty, unmark,
};
pub use repository::{Fix, check_worktree, common_dir, new_check_place, verified_admin};
pub(crate) use repository::{pinned_args, pinned_to, remove_check_worktrees};

/// The folder under the app's data folder that holds every fix's worktree.
const FIXES_FOLDER: &str = "fix-worktrees";
/// Names tried before a start gives up: `-2` up to this.
const MAX_NAME_TRIES: u32 = 100;

pub(crate) const ALREADY_RUNNING: &str = "already-running";
pub(crate) const NO_REPOSITORY: &str = "no-repository";
pub const WORKTREE_GONE: &str = "worktree-gone";

/// `worktree-failed:<reason>`.
fn failed(reason: &str) -> String {
    format!("worktree-failed:{reason}")
}

/// What starting fixes keeps while the app runs.
#[derive(Default)]
pub struct FixStarts {
    /// The repository of each fix started or listed in this run, by fix id. The page names a fix by
    /// its id alone, so this is how its repository is found again.
    repositories: Mutex<HashMap<String, PathBuf>>,
    /// Held through a start, so two quick presses cannot both pass the `already-running` check.
    starting: Mutex<()>,
    /// The fixes whose files this run is writing: their start is under way, not stopped.
    filling: Mutex<HashSet<String>>,
}

/// A start under way, until it is dropped.
struct UnderWay<'starts> {
    starts: &'starts FixStarts,
    branch: String,
}

impl<'starts> UnderWay<'starts> {
    fn of(starts: &'starts FixStarts, branch: &str) -> Self {
        starts.filling().insert(branch.to_string());
        Self {
            starts,
            branch: branch.to_string(),
        }
    }
}

impl Drop for UnderWay<'_> {
    fn drop(&mut self) {
        self.starts.filling().remove(&self.branch);
    }
}

impl FixStarts {
    fn filling(&self) -> std::sync::MutexGuard<'_, HashSet<String>> {
        self.filling.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn is_filling(&self, fix_id: &str) -> bool {
        self.filling().contains(fix_id)
    }

    /// Where the fix stands, as this run knows it: Git's record of a start under way is that of one
    /// that stopped.
    fn state_of(&self, fix: &Fix) -> FixState {
        match fix.state {
            FixState::StartStopped if self.is_filling(&fix.branch) => FixState::Starting,
            state => state,
        }
    }

    fn remember(&self, fix_id: &str, repo_root: &Path) {
        if let Ok(mut repositories) = self.repositories.lock() {
            repositories.insert(fix_id.to_string(), repo_root.to_path_buf());
        }
    }

    pub(crate) fn repository_of(&self, fix_id: &str) -> Option<PathBuf> {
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
pub struct FixConversations<R: Runtime> {
    pub end_all: fn(&AppHandle<R>, &str) -> Result<(), String>,
}

/// A fix whose branch and worktree Git records, and whose files are not there yet: writing them takes
/// as long as the repository is large, and changes nothing another change can meet. Its settings say
/// that it is starting until [`Made::finish`], so one that is cut off is never taken for a fix.
pub(crate) struct Made<'starts> {
    repo_root: PathBuf,
    branch: String,
    worktree: PathBuf,
    base_commit: String,
    under_way: UnderWay<'starts>,
}

impl Made<'_> {
    pub(crate) fn fill(&self, turn: &Turn) -> Result<(), String> {
        let [record, worktree] = pinned_args(&self.repo_root, &self.worktree)?;
        let holds = ["ls-tree", "--name-only", &self.base_commit];
        let is_empty = git_ok(&self.repo_root, LocalRun::Read, &holds, "add")?.is_empty();
        let checkout = ["checkout", "--quiet", &self.base_commit, "--", "."];
        // `.` names nothing in a commit of no file, which Git refuses.
        let writes: &[&str] = if is_empty {
            &["read-tree", "--empty"]
        } else {
            &checkout
        };
        let args = [&[record.as_str(), &worktree], writes].concat();
        git_ok(&self.repo_root, LocalRun::Write(turn), &args, "add").map(drop)
    }

    /// What is counted here is what the agent finds in the worktree.
    pub(crate) fn base_commit(&self) -> &str {
        &self.base_commit
    }

    pub(crate) fn worktree(&self) -> &Path {
        &self.worktree
    }

    pub(crate) fn branch(&self) -> &str {
        &self.branch
    }

    /// Every file is there: from here on it is a fix.
    pub(crate) fn finish(&self, turn: &Turn) -> Result<(), String> {
        let name = format!("branch.{}.{STARTING_KEY}", self.branch);
        let unset = ["config", "--local", "--unset", &name];
        git_ok(&self.repo_root, LocalRun::Write(turn), &unset, "mark").map(drop)
    }

    /// `brief` is the fixing conversation's first message.
    pub(crate) fn started(&self, brief: String) -> FixStarted {
        FixStarted {
            fix_id: self.branch.clone(),
            branch: self.branch.clone(),
            worktree: self.worktree.to_string_lossy().into_owned(),
            base_commit: self.base_commit.clone(),
            brief,
        }
    }

    /// Others may have worked in it while the files were written. With a commit or a change of
    /// theirs it stays, as a start that stopped: the list says what it holds and offers to delete it.
    pub(crate) fn take_back(&self, turn: &Turn) {
        if !self.goes_without_loss(turn) {
            return;
        }
        let reference = format!("refs/heads/{}", self.branch);
        let deletion = ["update-ref", "-d", &reference, &self.base_commit];
        if git(&self.repo_root, LocalRun::Write(turn), &deletion).is_ok_and(|run| run.ok) {
            unmark(turn, &self.repo_root, &self.branch);
        }
        if let Some(folder) = self.worktree.parent() {
            remove_empty(folder);
        }
        self.under_way.starts.forget(&self.branch);
    }

    /// Removes the worktree when nothing is lost by it; Git refuses one with a change in it.
    fn goes_without_loss(&self, turn: &Turn) -> bool {
        let tip = head_commit(&self.worktree);
        if tip.as_ref() != Ok(&self.base_commit) {
            return false;
        }
        let path = self.worktree.to_string_lossy();
        // Without its files, every one of them counts as a change.
        let removal: &[&str] = if self.holds_no_file() {
            &["worktree", "remove", "--force", &path]
        } else {
            &["worktree", "remove", &path]
        };
        git(&self.repo_root, LocalRun::Write(turn), removal).is_ok_and(|run| run.ok)
    }

    fn holds_no_file(&self) -> bool {
        fs::read_dir(&self.worktree).is_ok_and(|mut inside| {
            inside.all(|entry| entry.is_ok_and(|entry| entry.file_name() == ".git"))
        })
    }
}

/// Whether a start that was cut off left something that no list names.
pub(crate) fn has_litter(app: &AppHandle, repo_root: &Path) -> Result<bool, String> {
    let group = group_of(&fixes_root(app)?, repo_root);
    Litter::of(repo_root, &group).map(|litter| !litter.is_none())
}

/// Read again under the turn: a start may have been under way.
pub(crate) fn clear_litter(app: &AppHandle, turn: &Turn, repo_root: &Path) -> Result<(), String> {
    let group = group_of(&fixes_root(app)?, repo_root);
    Litter::of(repo_root, &group).map(|litter| litter.clear(turn, repo_root))
}

pub(crate) fn list(app: &AppHandle, vault_root: &str) -> Result<Vec<FixRecord>, String> {
    let repo_root = repository_of_vault(vault_root)?;
    let fixes_root = fixes_root(app)?;
    list_in(
        &app.state::<FixStarts>(),
        &app.state::<FixVerdicts>(),
        &fixes_root,
        &repo_root,
    )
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
pub fn fixes_root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let data = app.path().app_data_dir().map_err(|_| failed("app-data"))?;
    let root = data.join(FIXES_FOLDER);
    fs::create_dir_all(&root).map_err(|_| failed("app-data"))?;
    dunce::canonicalize(&root).map_err(|_| failed("app-data"))
}

/// The top of the repository that holds a granted vault.
pub(super) fn repository_of_vault(vault_root: &str) -> Result<PathBuf, String> {
    let (_, repository) = git_calls::repo::vault_and_repository(vault_root)?;
    repository.ok_or_else(|| NO_REPOSITORY.to_string())
}

/// The folder that holds this repository's fixes.
fn group_of(fixes_root: &Path, repo_root: &Path) -> PathBuf {
    fixes_root.join(names::group_name(repo_root))
}

pub(crate) fn make_in<'starts>(
    turn: &Turn,
    starts: &'starts FixStarts,
    fixes_root: &Path,
    repo_root: &Path,
    place_id: &str,
    shape: &str,
) -> Result<Made<'starts>, String> {
    let wanted = names::fix_branch(shape, place_id)?;
    let _starting = starts.starting.lock().map_err(|_| failed("busy"))?;
    let group = group_of(fixes_root, repo_root);
    Litter::of(repo_root, &group)?.clear(turn, repo_root);
    let fixes = read_fixes(repo_root, &group)?;
    let is_under_way =
        |fix: &Fix| matches!(starts.state_of(fix), FixState::Open | FixState::Starting);
    if fixes
        .iter()
        .any(|fix| fix.place_id == place_id && is_under_way(fix))
    {
        return Err(ALREADY_RUNNING.to_string());
    }
    // The commit of the fix would be refused once the agent is done.
    if !git_calls::own_commit::has_identity(repo_root, &[]).map_err(|reason| failed(&reason))? {
        return Err(git_calls::own_commit::NO_IDENTITY.to_string());
    }
    let base_commit = head_commit(repo_root)?;
    let branch = free_name(starts, fixes_root, repo_root, &wanted)?;
    own_folder(&group)?;
    let folder = fix_folder(&group, &branch);
    own_folder(&folder)?;
    let worktree = new_fix_place(&folder)?;
    let made = Made {
        repo_root: repo_root.to_path_buf(),
        under_way: UnderWay::of(starts, &branch),
        branch,
        worktree,
        base_commit,
    };
    let path = made.worktree.to_string_lossy();
    let add = [
        "worktree",
        "add",
        "--quiet",
        "--no-checkout",
        "-b",
        &made.branch,
        &path,
        &made.base_commit,
    ];
    // The settings stand before the branch: one without them Atlas would not recognise.
    mark(
        turn,
        repo_root,
        &made.branch,
        place_id,
        shape,
        &made.base_commit,
    )
    .and_then(|()| git_ok(repo_root, LocalRun::Write(turn), &add, "add"))
    .inspect_err(|_| {
        if let Some(folder) = made.worktree.parent() {
            remove_empty(folder);
        }
        unmark(turn, repo_root, &made.branch);
    })?;
    starts.remember(&made.branch, repo_root);
    Ok(made)
}

/// All parts of a start with nobody else there, for tests.
#[cfg(any(test, feature = "test-hooks"))]
pub fn start_in(
    turn: &Turn,
    starts: &FixStarts,
    fixes_root: &Path,
    repo_root: &Path,
    place_id: &str,
    shape: &str,
) -> Result<FixStarted, String> {
    let made = make_in(turn, starts, fixes_root, repo_root, place_id, shape)?;
    made.fill(turn)?;
    made.finish(turn)?;
    Ok(made.started(String::new()))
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

/// Writes the settings that make the branch a fix Atlas recognises, one that is starting.
fn mark(
    turn: &Turn,
    repo_root: &Path,
    branch: &str,
    place_id: &str,
    shape: &str,
    base_commit: &str,
) -> Result<(), String> {
    for (key, value) in [
        (STARTING_KEY, "true"),
        (PLACE_KEY, place_id),
        (SHAPE_KEY, shape),
        (BASE_KEY, base_commit),
    ] {
        let name = format!("branch.{branch}.{key}");
        git_ok(
            repo_root,
            LocalRun::Write(turn),
            &["config", "--local", &name, value],
            "mark",
        )?;
    }
    Ok(())
}

pub(super) fn list_in(
    starts: &FixStarts,
    verdicts: &FixVerdicts,
    fixes_root: &Path,
    repo_root: &Path,
) -> Result<Vec<FixRecord>, String> {
    let fixes = read_fixes(repo_root, &group_of(fixes_root, repo_root))?;
    Ok(fixes
        .into_iter()
        .map(|fix| {
            starts.remember(&fix.branch, repo_root);
            let state = starts.state_of(&fix);
            FixRecord {
                verdict: verdicts.get(&fix.branch),
                fix_id: fix.branch.clone(),
                branch: fix.branch,
                worktree: fix.worktree.to_string_lossy().into_owned(),
                place_id: fix.place_id,
                shape: fix.shape,
                state,
            }
        })
        .collect())
}

/// The fix `fix_id` names, read again from Git, with its worktree where Atlas put it. Refuses a
/// name Atlas would not have made, a fix not started or listed in this run, and a branch without
/// Atlas's settings; a worktree moved or deleted by hand, or whose `.git` file no longer leads to
/// the repository's own record of it, is `worktree-gone`. One whose start has not written every file
/// is no fix yet: whoever committed it would commit the rest as deleted.
pub fn located(starts: &FixStarts, fixes_root: &Path, fix_id: &str) -> Result<Fix, String> {
    if !names::is_fix_branch(fix_id) {
        return Err(failed("not-a-fix"));
    }
    let repo_root = starts.known_repository_of(fix_id)?;
    let fix = read_fix(&repo_root, &group_of(fixes_root, &repo_root), fix_id)?
        .ok_or_else(|| failed("not-a-fix"))?;
    if fix.state == FixState::WorktreeGone {
        return Err(WORKTREE_GONE.to_string());
    }
    if fix.state == FixState::StartStopped {
        return Err(failed("not-started"));
    }
    // Every caller runs `git` in the worktree next; one whose `.git` file no longer leads to its
    // own record would run it in another repository.
    let common = common_dir(&fix.repo_root)?;
    if verified_admin(&common, &fix.worktree).is_none() {
        return Err(WORKTREE_GONE.to_string());
    }
    Ok(fix)
}
