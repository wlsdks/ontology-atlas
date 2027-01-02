//! Runs of Git that change something here, and the small questions around them.

use std::path::Path;

use act_door::Turn;
use git_calls::changed::{Changed, changed_and_said};
use git_calls::repo::unfinished;
use git_calls::runner::run_git;
use shown_changes::held_files::shown_path;

use crate::refusal::{BranchRefusal, Halted};

/// A submodule keeps its own files and its own checkout: a repository may ask for `submodule.recurse`,
/// and Git would then throw the edits in one away.
const LEAVES_SUBMODULES: [&str; 2] = ["-c", "submodule.recurse=false"];

/// Runs one change. It starts no hook: only a person's commit does.
pub(crate) fn change<Now>(
    turn: &Turn,
    top: &Path,
    args: &[&str],
    now: impl FnOnce() -> Now,
) -> Changed<Now> {
    change_and_said(turn, top, args, now).0
}

/// [`change`] with what Git wrote of an error.
pub(crate) fn change_and_said<Now>(
    turn: &Turn,
    top: &Path,
    args: &[&str],
    now: impl FnOnce() -> Now,
) -> (Changed<Now>, String) {
    changed_and_said(turn, top, &[&LEAVES_SUBMODULES[..], args].concat(), now)
}

/// Whether that change was made; `None` where nobody can tell.
pub(crate) fn is_made(turn: &Turn, top: &Path, args: &[&str]) -> Option<bool> {
    match change(turn, top, args, || ()) {
        Changed::Done => Some(true),
        Changed::NotDone => Some(false),
        Changed::CannotTell(()) => None,
    }
}

/// The lock of another Git that writes the index or what is checked out here, if there is one. Atlas
/// never deletes it.
pub(crate) fn require_unlocked(top: &Path) -> Result<(), Halted> {
    // Which ends a step of Atlas's own that was cut off: its lock is nobody's.
    unfinished(top)?;
    require_no_lock(top, &["index.lock", "HEAD.lock"])
}

/// The same of the settings, which Git writes last as it renames a branch: it would leave them behind.
pub(crate) fn require_unlocked_settings(top: &Path) -> Result<(), Halted> {
    require_no_lock(top, &["config.lock", "HEAD.lock"])
}

fn require_no_lock(top: &Path, locks: &[&str]) -> Result<(), Halted> {
    for lock in locks {
        let place = run_git(top, &["rev-parse", "--git-path", lock])?;
        let lock = top.join(place.stdout.trim_end_matches(['\r', '\n']));
        if place.success && std::fs::symlink_metadata(&lock).is_ok() {
            let file = shown_path(&lock);
            return Err(BranchRefusal::Locked { file }.into());
        }
    }
    Ok(())
}

/// The commit that `name`, a hash or a full ref, names, when it is one and is here.
pub(crate) fn commit_of(top: &Path, name: &str) -> Result<Option<String>, String> {
    let commit = format!("{name}^{{commit}}");
    let found = run_git(top, &["rev-parse", "--verify", "--quiet", &commit])?;
    Ok(found.success.then(|| found.stdout.trim().to_string()))
}

/// Whether the repository has a `post-checkout` hook, which the same act in a terminal would run.
pub(crate) fn has_checkout_hook(top: &Path) -> bool {
    let printed = |args: &[&str]| {
        let out = run_git(top, args).ok().filter(|out| out.success)?;
        Some(out.stdout)
    };
    // The last one is Atlas's own, which keeps every hook from its runs.
    let set = printed(&["config", "--type=path", "--get-all", "core.hooksPath"]);
    let set = set.unwrap_or_default();
    let named = set.lines().rev().nth(1);
    let folder = match named {
        Some(folder) => Some(top.join(folder)),
        None => printed(&["rev-parse", "--git-common-dir"]).map(|common| {
            top.join(common.trim_end_matches(['\r', '\n']))
                .join("hooks")
        }),
    };
    folder.is_some_and(|folder| is_program(&folder.join("post-checkout")))
}

fn is_program(file: &Path) -> bool {
    let Ok(file) = std::fs::metadata(file) else {
        return false;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        file.is_file() && file.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    file.is_file()
}
