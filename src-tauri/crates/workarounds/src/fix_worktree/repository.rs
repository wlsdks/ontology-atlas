//! The fixes a repository holds, read from Git: an `atlas/fix-` branch that carries Atlas's two
//! settings (`branch.<name>.atlas-fix-place` and `.atlas-fix-shape`), and the worktree
//! `git worktree list` gives it. Every `git` here runs through `hardened-git`.

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use act_door::Turn;
use hardened_git::worktree_listing;
use workaround_count::FixState;

use super::failed;
use super::names::{BRANCH_PREFIX, is_fix_branch, leaf};
use git_calls::runner::LocalRun;

/// The settings that mark a branch as a fix Atlas started; `git branch -D` drops them with it.
/// They live in the repository's config rather than a file in the app's data folder because they
/// must survive a restart and must go exactly when the branch goes, which `git branch -D` does.
pub(super) const PLACE_KEY: &str = "atlas-fix-place";
pub(super) const SHAPE_KEY: &str = "atlas-fix-shape";
pub(super) const BASE_KEY: &str = "atlas-fix-base";
/// Stands until every file of a new worktree is written.
pub(super) const STARTING_KEY: &str = "atlas-fix-starting";

/// One fix, as Git records it.
#[derive(Debug, Clone)]
pub struct Fix {
    pub repo_root: PathBuf,
    pub(crate) branch: String,
    /// The commit the branch points at.
    pub(crate) tip: String,
    pub(crate) place_id: String,
    pub(crate) shape: String,
    /// The commit the branch was made from (`atlas-fix-base`); empty when the setting is missing.
    pub(crate) base_commit: String,
    /// Where Git records the worktree: `fix-<id>` in the fix's own folder (`fix_folder`). Atlas
    /// acts on no other path.
    pub worktree: PathBuf,
    /// Its files were never all written, so nobody worked in it, whatever became of its worktree.
    pub(crate) is_starting: bool,
    /// As Git records it: a start under way reads as one that stopped (`FixStarts::state_of`).
    pub(crate) state: FixState,
}

/// The name the fix's worktree and each check worktree start with, inside the fix's own folder.
pub(super) const FIX_PLACE: &str = "fix-";
pub(super) const CHECK_PLACE: &str = "check-";
/// Before the name of a place that is being deleted, `deleting-fix-<id>`: whoever knew the place by
/// its name saves nothing in it any more, and what a stop left half deleted is found again.
const DELETING: &str = "deleting-";
/// Fresh names tried before a new place gives up.
const PLACE_TRIES: u32 = 8;

/// The fix's own folder, `<group>/<branch-leaf>`: Atlas alone writes in it. No conversation is
/// ever granted it, only one place inside it, and every place is a new name: a job an agent left
/// running keeps writing where its conversation could, and Atlas never makes or reads anything
/// there again.
pub(super) fn fix_folder(group: &Path, branch: &str) -> PathBuf {
    group.join(leaf(branch))
}

/// `folder` as a real folder Atlas made, made when missing; one a link stands in for refuses.
pub(super) fn own_folder(folder: &Path) -> Result<(), String> {
    match fs::create_dir(folder) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
        Err(_) => return Err(failed("app-data")),
    }
    let real = fs::symlink_metadata(folder).is_ok_and(|meta| meta.is_dir())
        && dunce::canonicalize(folder).is_ok_and(|real| real == folder);
    real.then_some(()).ok_or_else(|| failed("app-data"))
}

/// A new empty folder in the fix's own folder, named `<prefix><random>` and made exclusively, so
/// no path a conversation was ever granted is used again; `git worktree add` fills it.
fn new_place(folder: &Path, prefix: &str) -> Result<PathBuf, String> {
    for _ in 0..PLACE_TRIES {
        let id = uuid::Uuid::new_v4().simple().to_string();
        let place = folder.join(format!("{prefix}{}", &id[..12]));
        match fs::create_dir(&place) {
            Ok(()) => return Ok(place),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(_) => return Err(failed("app-data")),
        }
    }
    Err(failed("no-place"))
}

/// A new place for the fix's worktree.
pub(super) fn new_fix_place(folder: &Path) -> Result<PathBuf, String> {
    new_place(folder, FIX_PLACE)
}

/// A new place for a check worktree of the fix whose worktree is `worktree`.
pub fn new_check_place(worktree: &Path) -> Result<PathBuf, String> {
    new_place(
        worktree.parent().ok_or_else(|| failed("base"))?,
        CHECK_PLACE,
    )
}

/// Whether `path` is a place named `<prefix>…` directly in `folder`.
pub(super) fn is_place(folder: &Path, prefix: &str, path: &Path) -> bool {
    path.parent() == Some(folder)
        && path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.starts_with(prefix))
}

/// Every real folder in the fix's own `folder` that is a place named `<prefix>…`, one that is being
/// deleted too.
pub(super) fn places(folder: &Path, prefix: &str) -> io::Result<Vec<PathBuf>> {
    let entries = match fs::read_dir(folder) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        entries => entries?,
    };
    let mut found = Vec::new();
    for entry in entries {
        let entry = entry?;
        if entry.file_type()?.is_dir() && is_place(folder, prefix, &standing_name(&entry.path())) {
            found.push(entry.path());
        }
    }
    found.sort();
    Ok(found)
}

/// Every link in the fix's own `folder` under the name of a place: it holds nothing itself.
pub(super) fn links_in(folder: &Path) -> io::Result<Vec<PathBuf>> {
    let entries = match fs::read_dir(folder) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        entries => entries?,
    };
    let mut found = Vec::new();
    for entry in entries {
        let entry = entry?;
        if entry.file_type()?.is_symlink() && is_a_place(folder, &entry.path()) {
            found.push(entry.path());
        }
    }
    found.sort();
    Ok(found)
}

/// Whether `path` is one of the fix's worktree or of its check, by the name it has or had.
fn is_a_place(folder: &Path, path: &Path) -> bool {
    let name = standing_name(path);
    is_place(folder, FIX_PLACE, &name) || is_place(folder, CHECK_PLACE, &name)
}

pub(super) fn is_being_deleted(place: &Path) -> bool {
    standing_name(place) != place
}

/// `place` by the name it had before it was being deleted.
fn standing_name(place: &Path) -> PathBuf {
    let name = place.file_name().and_then(|name| name.to_str());
    name.map_or_else(
        || place.to_path_buf(),
        |name| place.with_file_name(name.trim_start_matches(DELETING)),
    )
}

/// Gives `place` the name of one that is being deleted, one more `deleting-` where another took it,
/// and answers it.
pub(super) fn set_aside(_: &Turn, place: &Path, record: Option<&Path>) -> io::Result<PathBuf> {
    let mut name = place
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    let aside = loop {
        name.insert_str(0, DELETING);
        let aside = place.with_file_name(&name);
        if fs::symlink_metadata(&aside).is_err() {
            break aside;
        }
    };
    renamed(place, &aside, record)?;
    Ok(aside)
}

/// Nobody but Atlas knows the folder by the name it had, so this waits for no turn.
pub(super) fn put_back(aside: &Path, record: Option<&Path>) -> io::Result<()> {
    renamed(aside, &standing_name(aside), record)
}

/// `git worktree prune` drops the record of a worktree it does not find where the record says. One
/// that could not be written is still found by the name before (`record_of`).
fn renamed(from: &Path, to: &Path, record: Option<&Path>) -> io::Result<()> {
    fs::rename(from, to)?;
    if let Some(record) = record {
        let line = format!("{}\n", as_git_records(&to.join(".git")));
        let _ = fs::write(record.join("gitdir"), line);
    }
    Ok(())
}

/// Git finds the worktree by the `/.git` at the end of the line: with a backslash there it takes
/// the `.git` file for the worktree itself.
fn as_git_records(path: &Path) -> String {
    let text = path.to_string_lossy();
    if !cfg!(windows) {
        return text.into_owned();
    }
    let plain = text.strip_prefix(r"\\?\").unwrap_or(&text);
    plain.replace('\\', "/")
}

/// The repository's record of `place`, by its name or the one it had.
pub(super) fn record_of(common: &Path, place: &Path) -> Option<PathBuf> {
    recorded_admin(common, place).or_else(|| recorded_admin(common, &standing_name(place)))
}

/// Drops the repository's records of the places in `folder` that are gone. A folder that stands
/// there again is another's, and stays.
pub(super) fn forget_gone(_: &Turn, repo_root: &Path, folder: &Path) -> Result<(), String> {
    for record in records_of_gone(repo_root, folder)? {
        fs::remove_dir_all(record).map_err(|_| failed("remove"))?;
    }
    Ok(())
}

/// What a start that was cut off before it had a branch left: nothing names it, and it holds no file.
#[derive(Default)]
pub(super) struct Litter {
    /// Branches with the settings of a start, and no branch.
    unmade: Vec<String>,
    folders: Vec<PathBuf>,
}

impl Litter {
    pub(super) fn of(repo_root: &Path, group: &Path) -> Result<Self, String> {
        let branches = atlas_branches(repo_root)?;
        let is_there = |folder: &Path| {
            branches
                .keys()
                .any(|name| fix_folder(group, name) == folder)
        };
        let entries = fs::read_dir(group).map_or_default(|entries| entries.flatten().collect());
        let entries: Vec<fs::DirEntry> = entries;
        let folders: Vec<PathBuf> = entries
            .iter()
            .map(fs::DirEntry::path)
            .filter(|folder| !is_there(folder) && holds_no_file(folder))
            .collect();
        let unmade = fix_settings(repo_root)?
            .into_iter()
            .filter(|(branch, values)| {
                let folder = fix_folder(group, branch);
                is_fix_branch(branch)
                    && values.contains_key(STARTING_KEY)
                    && !branches.contains_key(branch)
                    && (folders.contains(&folder) || fs::symlink_metadata(&folder).is_err())
            })
            .map(|(branch, _)| branch)
            .collect();
        Ok(Self { unmade, folders })
    }

    pub(super) fn is_none(&self) -> bool {
        self.unmade.is_empty() && self.folders.is_empty()
    }

    /// The turn keeps every start of this Atlas out, whose settings stand before its branch.
    pub(super) fn clear(&self, turn: &Turn, repo_root: &Path) {
        for branch in &self.unmade {
            unmark(turn, repo_root, branch);
        }
        self.folders.iter().for_each(|folder| remove_empty(folder));
    }
}

/// Whether `folder` is a real one with at most empty places in it.
fn holds_no_file(folder: &Path) -> bool {
    let is_folder = |path: &Path| fs::symlink_metadata(path).is_ok_and(|facts| facts.is_dir());
    let is_empty = |path: &Path| fs::read_dir(path).is_ok_and(|mut inside| inside.next().is_none());
    let is_empty_place = |entry: io::Result<fs::DirEntry>| {
        entry.is_ok_and(|entry| is_folder(&entry.path()) && is_empty(&entry.path()))
    };
    is_folder(folder) && fs::read_dir(folder).is_ok_and(|mut inside| inside.all(is_empty_place))
}

/// Removes a fix's own folder and its places, each only while it is empty, and then the group's.
pub(super) fn remove_empty(folder: &Path) {
    for place in fs::read_dir(folder).into_iter().flatten().flatten() {
        let _ = fs::remove_dir(place.path());
    }
    let _ = fs::remove_dir(folder);
    if let Some(group) = folder.parent() {
        let _ = fs::remove_dir(group);
    }
}

/// A branch that was not made leaves none of its settings.
pub(super) fn unmark(turn: &Turn, repo_root: &Path, branch: &str) {
    let section = format!("branch.{branch}");
    let removal = ["config", "--local", "--remove-section", &section];
    let _ = git(repo_root, LocalRun::Write(turn), &removal);
}

pub(super) fn records_of_gone(repo_root: &Path, folder: &Path) -> Result<Vec<PathBuf>, String> {
    let common = common_dir(repo_root)?;
    let recorded = recorded_worktrees(repo_root)?.into_iter();
    let gone = recorded.filter(|entry| {
        is_a_place(folder, &entry.path) && fs::symlink_metadata(&entry.path).is_err()
    });
    Ok(gone
        .filter_map(|entry| recorded_admin(&common, &entry.path))
        .collect())
}

/// What a `git` run printed and whether it succeeded.
pub(super) struct Run {
    pub(super) ok: bool,
    pub(super) stdout: String,
}

/// Runs `git` in `cwd` through the app's hardened runner. Only a run that did not finish fails. One
/// refused over the repository's own settings keeps its code, and the names of the files if any.
pub(super) fn git(cwd: &Path, kind: LocalRun<'_>, args: &[&str]) -> Result<Run, String> {
    let output = git_calls::runner::run_local(cwd, kind, args).map_err(|error| {
        if git_calls::runner::is_refused_by_settings(&error) {
            error
        } else {
            failed(error.split(':').next().unwrap_or("git-refused"))
        }
    })?;
    Ok(Run {
        ok: output.success(),
        stdout: output.stdout_text(),
    })
}

/// Runs `git` and fails with `worktree-failed:<reason>` unless it succeeded.
pub(super) fn git_ok(
    cwd: &Path,
    kind: LocalRun<'_>,
    args: &[&str],
    reason: &str,
) -> Result<String, String> {
    let run = git(cwd, kind, args)?;
    if run.ok {
        Ok(run.stdout)
    } else {
        Err(failed(reason))
    }
}

/// The repository's common `.git` folder, canonical, as Git names it from the checked-out folder.
pub fn common_dir(repo_root: &Path) -> Result<PathBuf, String> {
    let out = git_ok(
        repo_root,
        LocalRun::Read,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
        "common-dir",
    )?;
    dunce::canonicalize(out.trim()).map_err(|_| failed("common-dir"))
}

/// The checked-out commit.
pub(super) fn head_commit(repo_root: &Path) -> Result<String, String> {
    let head = git_ok(
        repo_root,
        LocalRun::Read,
        &["rev-parse", "--verify", "--quiet", "HEAD^{commit}"],
        "no-commit",
    )?;
    Ok(head.trim().to_string())
}

/// Every branch under `atlas/`, by name, with the commit it points at.
pub(super) fn atlas_branches(repo_root: &Path) -> Result<HashMap<String, String>, String> {
    let out = git_ok(
        repo_root,
        LocalRun::Read,
        &[
            "for-each-ref",
            "--format=%(refname:strip=2)%00%(objectname)",
            "refs/heads/atlas/",
        ],
        "branches",
    )?;
    Ok(out
        .lines()
        .filter_map(|line| line.split_once('\0'))
        .map(|(name, tip)| (name.to_string(), tip.to_string()))
        .collect())
}

/// The fixes in the repository at `repo_root` whose worktrees belong under `group`.
pub(super) fn read_fixes(repo_root: &Path, group: &Path) -> Result<Vec<Fix>, String> {
    read_fixes_where(repo_root, group, |_| true)
}

/// The one on `branch`; nothing is read of the others.
pub(super) fn read_fix(
    repo_root: &Path,
    group: &Path,
    branch: &str,
) -> Result<Option<Fix>, String> {
    read_fixes_where(repo_root, group, |name| name == branch).map(|mut found| found.pop())
}

fn read_fixes_where(
    repo_root: &Path,
    group: &Path,
    is_asked: impl Fn(&str) -> bool,
) -> Result<Vec<Fix>, String> {
    let branches = atlas_branches(repo_root)?;
    let settings = fix_settings(repo_root)?;
    let worktrees = worktree_paths(repo_root)?;
    let head = head_commit(repo_root).ok();
    let mut fixes = Vec::new();
    for (branch, tip) in &branches {
        if !is_fix_branch(branch) || !is_asked(branch) {
            continue;
        }
        let Some(values) = settings.get(branch) else {
            continue;
        };
        let (Some(place_id), Some(shape)) = (values.get(PLACE_KEY), values.get(SHAPE_KEY)) else {
            continue;
        };
        let folder = fix_folder(group, branch);
        let recorded = worktrees
            .get(branch.as_str())
            .filter(|path| is_place(&folder, FIX_PLACE, path));
        let worktree = recorded.cloned().unwrap_or_else(|| folder.clone());
        // A branch whose tip is still the commit it was made from has nothing to merge.
        let base_commit = values.get(BASE_KEY).map_or_default(String::as_str);
        let is_starting = values.contains_key(STARTING_KEY);
        let state = if !worktree_in_place(&worktree, recorded) {
            FixState::WorktreeGone
        } else if is_starting {
            FixState::StartStopped
        } else if tip != base_commit
            && head.is_some()
            && git(
                repo_root,
                LocalRun::Read,
                &["merge-base", "--is-ancestor", tip, "HEAD"],
            )?
            .ok
        {
            FixState::Merged
        } else {
            FixState::Open
        };
        fixes.push(Fix {
            repo_root: repo_root.to_path_buf(),
            branch: branch.clone(),
            tip: tip.clone(),
            place_id: place_id.clone(),
            shape: shape.clone(),
            base_commit: base_commit.to_string(),
            worktree,
            is_starting,
            state,
        });
    }
    fixes.sort_by(|a, b| a.branch.cmp(&b.branch));
    Ok(fixes)
}

/// Whether the worktree Git records for the branch is the one Atlas made: at `expected`, still a
/// real folder there (not a link to somewhere else) with its `.git` file. A worktree moved or
/// deleted by hand fails this, and Atlas then touches neither it nor its branch.
pub(super) fn worktree_in_place(expected: &Path, recorded: Option<&PathBuf>) -> bool {
    if recorded.map(PathBuf::as_path) != Some(expected) {
        return false;
    }
    let Ok(metadata) = fs::symlink_metadata(expected) else {
        return false;
    };
    metadata.is_dir()
        && dunce::canonicalize(expected).is_ok_and(|real| real == expected)
        && fs::symlink_metadata(expected.join(".git")).is_ok_and(|git| git.is_file())
}

/// Atlas's settings on `atlas/fix-` branches, by branch and key.
fn fix_settings(repo_root: &Path) -> Result<HashMap<String, HashMap<String, String>>, String> {
    let pattern = format!("^branch\\.{BRANCH_PREFIX}");
    let run = git(
        repo_root,
        LocalRun::Read,
        &["config", "--local", "-z", "--get-regexp", &pattern],
    )?;
    // `--get-regexp` exits 1 when nothing matches.
    let mut settings: HashMap<String, HashMap<String, String>> = HashMap::new();
    if !run.ok {
        return Ok(settings);
    }
    for entry in run.stdout.split('\0') {
        let Some((key, value)) = entry.split_once('\n') else {
            continue;
        };
        let Some((branch, name)) = key
            .strip_prefix("branch.")
            .and_then(|rest| rest.rsplit_once('.'))
        else {
            continue;
        };
        settings
            .entry(branch.to_string())
            .or_default()
            .insert(name.to_string(), value.to_string());
    }
    Ok(settings)
}

/// One entry of `git worktree list --porcelain -z`.
pub(super) struct Recorded {
    pub(super) path: PathBuf,
    pub(super) branch: Option<String>,
    pub(super) detached: bool,
}

pub(super) fn recorded_worktrees(repo_root: &Path) -> Result<Vec<Recorded>, String> {
    let ask = |args: &[&str]| {
        let run = git(repo_root, LocalRun::Read, args).map_err(Some)?;
        if run.ok { Ok(run.stdout) } else { Err(None) }
    };
    let out = worktree_listing(ask, Option::is_none)
        .map_err(|unasked| unasked.unwrap_or_else(|| failed("worktree-list")))?;
    Ok(parse_worktree_list(&out, std::path::MAIN_SEPARATOR))
}

/// A path Git printed, with `separator` between its names. Git for Windows prints `/`
/// (`D:/repo/fix-1`); `Path` reads it, but a fix's worktree kept that way reaches the screen and
/// the agent's brief spelled unlike the one a start answered (`D:\repo\fix-1`), and a place
/// joined to it mixes both.
fn printed_path(printed: &str, separator: char) -> PathBuf {
    PathBuf::from(printed.replace('/', separator.encode_utf8(&mut [0; 4])))
}

/// The entries of `git worktree list --porcelain -z`, each path with `separator` between names.
pub(super) fn parse_worktree_list(out: &str, separator: char) -> Vec<Recorded> {
    let mut entries: Vec<Recorded> = Vec::new();
    for field in out.split('\0') {
        if let Some(value) = field.strip_prefix("worktree ") {
            entries.push(Recorded {
                path: printed_path(value, separator),
                branch: None,
                detached: false,
            });
        } else if let Some(entry) = entries.last_mut() {
            if let Some(branch) = field.strip_prefix("branch refs/heads/") {
                entry.branch = Some(branch.to_string());
            } else if field == "detached" {
                entry.detached = true;
            }
        }
    }
    entries
}

/// The path of each branch's worktree.
fn worktree_paths(repo_root: &Path) -> Result<HashMap<String, PathBuf>, String> {
    Ok(recorded_worktrees(repo_root)?
        .into_iter()
        .filter_map(|entry| Some((entry.branch?, entry.path)))
        .collect())
}

/// The fix's check worktree, beside its own in the fix's folder, when Git records one there
/// (`check-…`), detached or on an `atlas/fix-` branch, and it is a real folder in place.
pub fn check_worktree(fix: &Fix) -> Result<Option<PathBuf>, String> {
    let Some(folder) = fix.worktree.parent() else {
        return Ok(None);
    };
    Ok(recorded_worktrees(&fix.repo_root)?
        .into_iter()
        .filter(|entry| entry.detached || entry.branch.as_deref().is_some_and(is_fix_branch))
        .map(|entry| entry.path)
        .find(|path| is_place(folder, CHECK_PLACE, path) && worktree_in_place(path, Some(path))))
}

/// The repository's record of `worktree`: the `<common>/worktrees/<id>` whose `gitdir` names
/// `<worktree>/.git`, found without reading anything inside the worktree.
pub(crate) fn recorded_admin(common: &Path, worktree: &Path) -> Option<PathBuf> {
    let common = dunce::canonicalize(common).ok()?;
    let parent = dunce::canonicalize(worktree.parent()?).ok()?;
    let worktree = parent.join(worktree.file_name()?);
    let admin = fs::read_dir(common.join("worktrees"))
        .ok()?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .find(|admin| {
            fs::read_to_string(admin.join("gitdir"))
                .is_ok_and(|recorded| Path::new(recorded.trim()) == worktree.join(".git"))
        })?;
    // Only a folder of the records themselves, never one a link leads out to.
    fs::symlink_metadata(&admin)
        .is_ok_and(|meta| meta.is_dir())
        .then_some(admin)
}

/// The canonical administrative folder of `worktree`, from the repository's own record of it
/// (`recorded_admin`), when that record's `commondir` leads back to `common` and the worktree's
/// `.git` file points at it. A worktree whose `.git` file was rewritten to lead elsewhere has none,
/// and the app runs no `git` in it.
pub fn verified_admin(common: &Path, worktree: &Path) -> Option<PathBuf> {
    let common = dunce::canonicalize(common).ok()?;
    let worktree = dunce::canonicalize(worktree).ok()?;
    let admin = dunce::canonicalize(recorded_admin(&common, &worktree)?).ok()?;
    let back_to_common = fs::read_to_string(admin.join("commondir")).ok()?;
    if dunce::canonicalize(admin.join(back_to_common.trim())).ok()? != common {
        return None;
    }
    let dot_git = worktree.join(".git");
    if !fs::symlink_metadata(&dot_git).ok()?.is_file() {
        return None;
    }
    let pointer = fs::read_to_string(&dot_git).ok()?;
    let target = Path::new(pointer.trim().strip_prefix("gitdir:")?.trim());
    let target = if target.is_absolute() {
        target.to_path_buf()
    } else {
        worktree.join(target)
    };
    (dunce::canonicalize(target).ok()? == admin).then_some(admin)
}

/// The options that pin a `git` Atlas runs on a fix's or a check's worktree to that worktree's
/// verified administrative folder (`verified_admin`) and its real path: `--git-dir` and
/// `--work-tree`, run from the checked-out folder. A job a conversation left running could move
/// the worktree and leave a link in its place; Git then still writes only this worktree's records,
/// never those of a repository the link leads to. One that fails the check is `worktree-gone`.
pub(crate) fn pinned_args(repo_root: &Path, worktree: &Path) -> Result<[String; 2], String> {
    let common = common_dir(repo_root)?;
    let gone = || super::WORKTREE_GONE.to_string();
    pinned_to(
        &verified_admin(&common, worktree).ok_or_else(gone)?,
        worktree,
    )
}

/// [`pinned_args`] for a worktree whose record the caller found in the repository itself: nothing in
/// the worktree says which record that is.
pub(crate) fn pinned_to(admin: &Path, worktree: &Path) -> Result<[String; 2], String> {
    let gone = || super::WORKTREE_GONE.to_string();
    let real = dunce::canonicalize(worktree).map_err(|_| gone())?;
    let (Some(admin), Some(real)) = (admin.to_str(), real.to_str()) else {
        return Err(gone());
    };
    Ok([format!("--git-dir={admin}"), format!("--work-tree={real}")])
}

/// Deletes every check worktree in the fix's folder (`check-…`), whatever stands there, with the
/// repository's records of them, without running `git` in one or reading its `.git` file, which a
/// check conversation may have rewritten. Only Atlas makes entries in the fix's folder, and the
/// removal follows no link.
pub(crate) fn remove_check_worktrees(
    _: &Turn,
    repo_root: &Path,
    worktree: &Path,
) -> Result<(), String> {
    let Some(folder) = worktree.parent() else {
        return Ok(());
    };
    let common = common_dir(repo_root)?;
    let mut places: Vec<PathBuf> = fs::read_dir(folder)
        .map_or_default(|entries| entries.flatten().map(|entry| entry.path()).collect());
    // A record whose folder is already gone goes too.
    places.extend(
        recorded_worktrees(repo_root)?
            .into_iter()
            .map(|entry| entry.path),
    );
    places.sort();
    places.dedup();
    for place in places
        .iter()
        .filter(|path| is_place(folder, CHECK_PLACE, path))
    {
        if let Some(record) = recorded_admin(&common, place) {
            fs::remove_dir_all(record).map_err(|_| failed("remove-base"))?;
        }
        remove_place(place)?;
    }
    Ok(())
}

/// Deletes `place` and whatever it holds; a link there is removed itself, never followed (the
/// standard library's `remove_dir_all` opens each folder without following links).
pub(super) fn remove_place(place: &Path) -> Result<(), String> {
    match fs::symlink_metadata(place) {
        Ok(meta) if meta.is_dir() => fs::remove_dir_all(place),
        Ok(_) => fs::remove_file(place),
        Err(_) => Ok(()),
    }
    .map_err(|_| failed("remove"))
}
