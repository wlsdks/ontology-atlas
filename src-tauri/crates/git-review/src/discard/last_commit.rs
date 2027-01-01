//! Git writing the last commit's version of a file, and what it leaves when it cannot.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use act_door::Turn;
use git_calls::index_lock::end_left;

use crate::classify::{first_nonempty_line, refused_by_git};
use crate::held_text::{Act, Aside, Left, Version};
use crate::repository_files::{AS_SPELLED, printed};
use crate::runner::{run_git, run_git_write};
use atlas_contract::coded_error::coded;

/// Another Git's index lock that comes up in the middle of an act is waited for this long.
const LOCK_WAIT: Duration = Duration::from_secs(1);
const LOCK_LOOK: Duration = Duration::from_millis(50);

/// The lock of this worktree's index, while another Git holds it.
pub(super) fn index_lock(repo_root: &Path) -> Result<Option<PathBuf>, String> {
    let printed = run_git(repo_root, &["rev-parse", "--absolute-git-dir"])?;
    if !printed.success {
        return Err(refused_by_git(&printed.stderr));
    }
    let folder = PathBuf::from(printed.stdout.trim_end_matches(['\r', '\n']));
    end_left(repo_root, &folder.join("index"));
    let lock = folder.join("index.lock");
    Ok(lock.symlink_metadata().is_ok().then_some(lock))
}

/// Writes the version of the commit `head` at `path`, where nothing stands, and says what it left.
/// `aside` is the file that stood there.
pub(super) fn write(
    turn: &Turn,
    repo_root: &Path,
    head: &str,
    path: &str,
    aside: Option<&Aside>,
) -> Result<Left, String> {
    let version = Version::beside(repo_root, head, path)
        .map_err(|error| error.replacen("git-command-failed", "git-discard-failed", 1))?;
    if let Some(version) = version {
        let placed = version.place(&repo_root.join(path), aside);
        return placed.map_err(|error| coded("git-discard-failed", error));
    }
    let source = format!("--source={head}");
    let args = ["restore", &source, "--worktree", "--", path];
    let error = match run_git_write(turn, repo_root, &[&AS_SPELLED[..], &args].concat()) {
        Ok(run) if run.success => return Ok(left(repo_root, head, path)),
        Ok(run) => failed(&run.stderr),
        // Ended at its limit it may have written the link.
        Err(error) => error,
    };
    clear(turn, repo_root, head, path);
    Err(error)
}

/// Gives the index the entry that the commit `head` has of each of `paths`, or none where it has
/// none. A lock that another Git holds is waited for, and never deleted.
pub(in super::super) fn unstage(
    turn: &Turn,
    repo_root: &Path,
    head: Option<&str>,
    paths: &[&str],
) -> Result<(), String> {
    let source = head.map(|head| format!("--source={head}"));
    let before_the_first = ["reset", "-q"];
    let command = match &source {
        Some(source) => vec!["restore", source.as_str(), "--staged"],
        None => before_the_first.to_vec(),
    };
    let args = [&AS_SPELLED, &command[..], &["--"], paths].concat();
    let started = Instant::now();
    loop {
        let run = run_git_write(turn, repo_root, &args)?;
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
pub fn left(repo_root: &Path, head: &str, path: &str) -> Left {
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
pub fn clear(turn: &Turn, repo_root: &Path, head: &str, path: &str) {
    take_away(turn, repo_root, path, &left(repo_root, head, path));
}

/// Takes away what Atlas `written` at `path`; anything else there stands.
pub(super) fn take_away(turn: &Turn, repo_root: &Path, path: &str, written: &Left) {
    if *written == Left::Unknown {
        return;
    }
    let Ok(aside) = Aside::take(turn, repo_root, path, Act::Discard) else {
        return;
    };
    if written.is_still(&aside.standing()) {
        aside.throw_away();
    }
}
