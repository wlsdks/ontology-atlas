//! Git writing the last commit's version of a file, and what it leaves when it cannot.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use crate::coded_error::coded;
use crate::git::classify::first_nonempty_line;
use crate::git::held_text::{Act, Aside, Left};
use crate::git::repository_files::printed;
use crate::git::runner::run_git;

/// Another Git's index lock that comes up in the middle of an act is waited for this long.
const LOCK_WAIT: Duration = Duration::from_secs(1);
const LOCK_LOOK: Duration = Duration::from_millis(50);

/// With the setting on, Git on a Mac composes the letters of its arguments, and then finds no name
/// that a commit or the index has with its letters apart. It leaves the names on its input alone.
const AS_SPELLED: [&str; 2] = ["-c", "core.precomposeUnicode=false"];

/// The lock of this worktree's index, while another Git holds it.
pub(super) fn index_lock(repo_root: &Path) -> Result<Option<PathBuf>, String> {
    let printed = run_git(repo_root, &["rev-parse", "--absolute-git-dir"])?;
    if !printed.success {
        return Err(coded("git-command-failed", printed.stderr));
    }
    let folder = PathBuf::from(printed.stdout.trim_end_matches(['\r', '\n']));
    let lock = folder.join("index.lock");
    Ok(lock.symlink_metadata().is_ok().then_some(lock))
}

/// Writes the version of the commit `head` at `path`, where nothing stands. With `with_index` the
/// index takes it in the same run and remembers the file's time; it must hold that version already,
/// since Git writes the index even when it could not write the file.
pub(super) fn write(
    repo_root: &Path,
    head: &str,
    path: &str,
    with_index: bool,
) -> Result<(), String> {
    let source = format!("--source={head}");
    let mut args = vec!["restore", &source, "--worktree"];
    if with_index {
        args.push("--staged");
    }
    args.extend(["--", path]);
    let run = run_git(repo_root, &args)?;
    if run.success {
        return Ok(());
    }
    clear(repo_root, head, path);
    Err(failed(&run.stderr))
}

/// Gives the index the last commit's entry of each of `paths`, or none where it has none. A lock
/// that another Git holds is waited for, and never deleted.
pub(super) fn unstage(repo_root: &Path, head: Option<&str>, paths: &[&str]) -> Result<(), String> {
    let source = head.map(|head| format!("--source={head}"));
    let before_the_first = ["reset", "-q"];
    let command = match &source {
        Some(source) => vec!["restore", source.as_str(), "--staged"],
        None => before_the_first.to_vec(),
    };
    let args = [&command[..], &["--"], paths].concat();
    let started = Instant::now();
    loop {
        let run = run_git(repo_root, &args)?;
        if run.success {
            return Ok(());
        }
        if index_lock(repo_root)?.is_none() || started.elapsed() > LOCK_WAIT {
            return Err(failed(&run.stderr));
        }
        std::thread::sleep(LOCK_LOOK);
    }
}

fn failed(said: &str) -> String {
    let said = first_nonempty_line(said);
    coded("git-discard-failed", said.unwrap_or_default())
}

/// What stands at `path` when it is the version of `head`, or of the index for `:0`, and [`Left::Unknown`] when it is not or
/// somebody writes it meanwhile.
pub(in super::super) fn left(repo_root: &Path, head: &str, path: &str) -> Left {
    let before = Left::read(repo_root, path);
    if before == Left::Nothing || !is_committed(repo_root, head, path) {
        return Left::Unknown;
    }
    if before.is_still(&Left::read(repo_root, path)) {
        before
    } else {
        Left::Unknown
    }
}

/// Asked by content, and where a file's own line ends keep that from being equal, of the index,
/// which knows the file by the time Git wrote it.
fn is_committed(repo_root: &Path, head: &str, path: &str) -> bool {
    let says_nothing = |args: &[&str]| {
        let args = [&AS_SPELLED, args, &["--", path]].concat();
        printed(repo_root, &args, b"").is_ok_and(|said| said.is_empty())
    };
    let committed = format!("{head}:{path}");
    says_nothing(&["diff", "--numstat", "-z", "--no-color", &committed])
        || says_nothing(&["status", "--porcelain=v2", "-z"])
}

/// Takes the version of `head` away from `path` again; anything else there stands.
pub(super) fn clear(repo_root: &Path, head: &str, path: &str) {
    let written = left(repo_root, head, path);
    if written == Left::Unknown {
        return;
    }
    let Ok(aside) = Aside::take(repo_root, path, Act::Discard) else {
        return;
    };
    if written.is_still(&Left::read(repo_root, aside.path())) {
        aside.throw_away();
    }
}
