//! The fixes a repository holds, read from Git: an `atlas/fix-` branch that carries Atlas's two
//! settings (`branch.<name>.atlas-fix-place` and `.atlas-fix-shape`), and the worktree
//! `git worktree list` gives it. Every `git` here runs through `hardened-git`.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;

use fix_sandbox::WrittenFolder;
use workaround_count::FixState;

use super::failed;
use super::names::{BRANCH_PREFIX, is_fix_branch, leaf};

/// Larger than any of Git's one-line path files (`gitdir`, `commondir`, a worktree's `.git`).
const PATH_FILE: u64 = 64 * 1024;

/// The settings that mark a branch as a fix Atlas started; `git branch -D` drops them with it.
/// They live in the repository's config rather than a file in the app's data folder because they
/// must survive a restart and must go exactly when the branch goes, which `git branch -D` does.
pub(super) const PLACE_KEY: &str = "atlas-fix-place";
pub(super) const SHAPE_KEY: &str = "atlas-fix-shape";
pub(super) const BASE_KEY: &str = "atlas-fix-base";

/// One fix, as Git records it.
#[derive(Debug, Clone)]
pub(crate) struct Fix {
    pub(crate) repo_root: PathBuf,
    pub(crate) branch: String,
    pub(crate) place_id: String,
    pub(crate) shape: String,
    /// The commit the branch was made from (`atlas-fix-base`); empty when the setting is missing.
    pub(crate) base_commit: String,
    /// Where the worktree belongs: `<fix folder>/<group>/<leaf>`. Atlas acts on no other path.
    pub(crate) worktree: PathBuf,
    pub(crate) state: FixState,
}

/// What a `git` run printed and whether it succeeded.
pub(super) struct Run {
    pub(super) ok: bool,
    pub(super) stdout: String,
}

/// Runs `git` in `cwd` through the app's hardened runner. Only a run that could not start fails.
pub(super) fn git(cwd: &Path, args: &[&str]) -> Result<Run, String> {
    // sandbox-residue: as `fix_check::ground::git`.
    let output = crate::git::git_command(cwd, args)
        .map_err(|_| failed("git-refused"))?
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .output()
        .map_err(|_| failed("git-not-runnable"))?;
    Ok(Run {
        ok: output.status.success(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
    })
}

/// Runs `git` and fails with `worktree-failed:<reason>` unless it succeeded.
pub(super) fn git_ok(cwd: &Path, args: &[&str], reason: &str) -> Result<String, String> {
    let run = git(cwd, args)?;
    if run.ok {
        Ok(run.stdout)
    } else {
        Err(failed(reason))
    }
}

/// The repository's common `.git` folder, canonical, as Git names it from the checked-out folder.
pub(crate) fn common_dir(repo_root: &Path) -> Result<PathBuf, String> {
    let out = git_ok(
        repo_root,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
        "common-dir",
    )?;
    // sandbox-residue: the repository's `.git`, which no command writes.
    fs::canonicalize(out.trim()).map_err(|_| failed("common-dir"))
}

/// The checked-out commit.
pub(super) fn head_commit(repo_root: &Path) -> Result<String, String> {
    let head = git_ok(
        repo_root,
        &["rev-parse", "--verify", "--quiet", "HEAD^{commit}"],
        "no-commit",
    )?;
    Ok(head.trim().to_string())
}

/// Every branch under `atlas/`, by name, with the commit it points at.
pub(super) fn atlas_branches(repo_root: &Path) -> Result<HashMap<String, String>, String> {
    let out = git_ok(
        repo_root,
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
    let branches = atlas_branches(repo_root)?;
    let settings = fix_settings(repo_root)?;
    let worktrees = worktree_paths(repo_root)?;
    let head = head_commit(repo_root).ok();
    let mut fixes = Vec::new();
    for (branch, tip) in &branches {
        if !is_fix_branch(branch) {
            continue;
        }
        let Some(values) = settings.get(branch) else {
            continue;
        };
        let (Some(place_id), Some(shape)) = (values.get(PLACE_KEY), values.get(SHAPE_KEY)) else {
            continue;
        };
        let worktree = group.join(leaf(branch));
        // A branch whose tip is still the commit it was made from has nothing to merge.
        let base_commit = values.get(BASE_KEY).map(String::as_str).unwrap_or_default();
        let state = if !worktree_in_place(&worktree, worktrees.get(branch.as_str())) {
            FixState::WorktreeGone
        } else if tip != base_commit
            && head.is_some()
            && git(repo_root, &["merge-base", "--is-ancestor", tip, "HEAD"])?.ok
        {
            FixState::Merged
        } else {
            FixState::Open
        };
        fixes.push(Fix {
            repo_root: repo_root.to_path_buf(),
            branch: branch.clone(),
            place_id: place_id.clone(),
            shape: shape.clone(),
            base_commit: base_commit.to_string(),
            worktree,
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
    // sandbox-residue: the worktree folder itself, which no command can replace, and the name
    //   `.git`, never followed.
    let Ok(metadata) = fs::symlink_metadata(expected) else {
        return false;
    };
    metadata.is_dir()
        && fs::canonicalize(expected).is_ok_and(|real| real == expected)
        && fs::symlink_metadata(expected.join(".git")).is_ok_and(|git| git.is_file())
}

/// Atlas's settings on `atlas/fix-` branches, by branch and key.
fn fix_settings(repo_root: &Path) -> Result<HashMap<String, HashMap<String, String>>, String> {
    let pattern = format!("^branch\\.{BRANCH_PREFIX}");
    let run = git(
        repo_root,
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
struct Recorded {
    path: PathBuf,
    branch: Option<String>,
    detached: bool,
}

fn recorded_worktrees(repo_root: &Path) -> Result<Vec<Recorded>, String> {
    let out = git_ok(
        repo_root,
        &["worktree", "list", "--porcelain", "-z"],
        "worktree-list",
    )?;
    let mut entries: Vec<Recorded> = Vec::new();
    for field in out.split('\0') {
        if let Some(value) = field.strip_prefix("worktree ") {
            entries.push(Recorded {
                path: PathBuf::from(value),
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
    Ok(entries)
}

/// The path of each branch's worktree.
fn worktree_paths(repo_root: &Path) -> Result<HashMap<String, PathBuf>, String> {
    Ok(recorded_worktrees(repo_root)?
        .into_iter()
        .filter_map(|entry| Some((entry.branch?, entry.path)))
        .collect())
}

/// The fix's check worktree (`<leaf>-base`, beside it), when Atlas may delete it: Git records a
/// worktree at exactly that path, detached or on an `atlas/fix-` branch, and it is a real folder
/// there. Anything else at that path is left alone.
pub(crate) fn check_worktree(fix: &Fix) -> Result<Option<PathBuf>, String> {
    check_worktree_at(&fix.repo_root, &fix.worktree)
}

fn check_worktree_at(repo_root: &Path, worktree: &Path) -> Result<Option<PathBuf>, String> {
    let Some(base) = base_path(worktree) else {
        return Ok(None);
    };
    let deletable = recorded_worktrees(repo_root)?.into_iter().any(|entry| {
        let ours = entry.detached || entry.branch.as_deref().is_some_and(is_fix_branch);
        ours && worktree_in_place(&base, Some(&entry.path))
    });
    Ok(deletable.then_some(base))
}

/// `<leaf>-base` beside the fix worktree `<leaf>`.
fn base_path(worktree: &Path) -> Option<PathBuf> {
    let mut name = worktree.file_name()?.to_os_string();
    name.push("-base");
    Some(worktree.with_file_name(name))
}

/// The repository's record of `worktree`: the `<common>/worktrees/<id>` whose `gitdir` names
/// `<worktree>/.git`, found without reading anything inside the worktree. A fix's command writes
/// its own record, so each `gitdir` is read through `fix_sandbox::WrittenFolder`, a refusal marking
/// the fix whose temporary folders sit in `temp_parent`.
pub(crate) fn recorded_admin(
    common: &Path,
    worktree: &Path,
    temp_parent: &Path,
) -> Option<PathBuf> {
    // sandbox-residue: the repository's `.git` and the worktree's parent, which no command writes.
    let common = fs::canonicalize(common).ok()?;
    // sandbox-residue: as above.
    let parent = fs::canonicalize(worktree.parent()?).ok()?;
    let worktree = parent.join(worktree.file_name()?);
    // sandbox-residue: `worktrees` itself is closed to commands; each record is read below.
    let records = fs::read_dir(common.join("worktrees")).ok()?;
    records
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .find(|admin| {
            let recorded = WrittenFolder::open(admin, temp_parent)
                .ok()
                .flatten()
                .and_then(|folder| folder.read("gitdir", PATH_FILE).ok().flatten());
            recorded.is_some_and(|file| {
                Path::new(String::from_utf8_lossy(&file.bytes).trim()) == worktree.join(".git")
            })
        })
}

/// The canonical administrative folder of `worktree`, from the repository's own record of it
/// (`recorded_admin`), when that record's `commondir` leads back to `common` and the worktree's
/// `.git` file points at it. A worktree whose `.git` file was rewritten to lead elsewhere has none,
/// and the app runs no `git` in it. A refusal reading them marks the fix of `temp_parent`.
pub(crate) fn verified_admin(
    common: &Path,
    worktree: &Path,
    temp_parent: &Path,
) -> Option<PathBuf> {
    // sandbox-residue: the repository's `.git` and the fix's worktree as Atlas made it; resolved
    // only to compare.
    let common = fs::canonicalize(common).ok()?;
    // sandbox-residue: as above.
    let worktree = fs::canonicalize(worktree).ok()?;
    let admin = recorded_admin(&common, &worktree, temp_parent)?;
    let read = |folder: &Path, name: &str| {
        let file = WrittenFolder::open(folder, temp_parent)
            .ok()??
            .read(name, PATH_FILE)
            .ok()??;
        Some(String::from_utf8_lossy(&file.bytes).trim().to_string())
    };
    let back_to_common = read(&admin, "commondir")?;
    // sandbox-residue: resolved only to compare with the repository's `.git`.
    if fs::canonicalize(admin.join(back_to_common)).ok()? != common {
        return None;
    }
    let pointer = read(&worktree, ".git")?;
    let pointed = Path::new(pointer.strip_prefix("gitdir:")?.trim());
    let pointed = if pointed.is_absolute() {
        pointed.to_path_buf()
    } else {
        worktree.join(pointed)
    };
    // sandbox-residue: resolved only to compare with the record found above.
    (fs::canonicalize(pointed).ok()? == admin).then_some(admin)
}

/// Deletes the fix's check worktree (`check_worktree`) and the repository's record of it, without
/// running `git` in it or reading its `.git` file, which a check conversation may have rewritten.
/// Answers whether `<leaf>-base` is now free: anything else standing there is left alone.
pub(crate) fn remove_check_worktree(repo_root: &Path, worktree: &Path) -> Result<bool, String> {
    let base = base_path(worktree).ok_or_else(|| failed("base"))?;
    let common = common_dir(repo_root)?;
    let record = recorded_admin(&common, &base, &super::temp_parent_of(worktree));
    // sandbox-residue: the name `<leaf>-base` in Atlas's own folder, never followed.
    if fs::symlink_metadata(&base).is_ok() {
        if check_worktree_at(repo_root, worktree)?.is_none() {
            return Ok(false);
        }
        fix_sandbox::remove_tree(&base).map_err(|_| failed("remove-base"))?;
    }
    if let Some(record) = record {
        fix_sandbox::remove_tree(&record).map_err(|_| failed("remove-base"))?;
    }
    Ok(true)
}
