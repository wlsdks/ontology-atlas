//! Edits `git status` does not show, because Git was told to assume the file unchanged
//! (`git update-index --assume-unchanged`). It does not look at such a file to compare, and still
//! stores it in a commit and writes over it in a reset.

use std::collections::BTreeSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime};

use super::classify::first_nonempty_line;
use super::runner::{checked_output, file_names, git_command, run_git};
use crate::coded_error::coded;

/// The files below `pathspec` that Git assumes unchanged and that are not what the index has, one
/// that is gone included. A file left out of the checkout (`--skip-worktree`) is not one: no command
/// here reads or writes it.
///
/// Asked of Git with a copy of the index in which these files have no mark, so that a filter, a link
/// or a mode counts as it does for a commit, and the person's marks stay. The question is a `diff`:
/// it stores nothing, so no file that only the repository filters stops it.
pub(super) fn unseen_edits(repo_root: &Path, pathspec: &str) -> Result<Vec<Vec<u8>>, String> {
    unseen_among(repo_root, pathspec, &marked_names(repo_root, pathspec)?)
}

/// Each name of the index below `pathspec`, behind the letter Git marks it with and a space.
pub(super) fn marked_names(repo_root: &Path, pathspec: &str) -> Result<Vec<Vec<u8>>, String> {
    file_names(repo_root, &["ls-files", "-v", "-z", "--", pathspec])
}

/// As [`unseen_edits`], where the [`marked_names`] are read already.
pub(super) fn unseen_among(
    repo_root: &Path,
    pathspec: &str,
    marked_names: &[Vec<u8>],
) -> Result<Vec<Vec<u8>>, String> {
    let mut assumed = assumed(marked_names);
    if assumed.is_empty() {
        return Ok(assumed);
    }
    let copy = IndexCopy::of(repo_root)?;
    let names = assumed.iter().flat_map(|name| [name, &b"\0"[..]].concat());
    let names: Vec<u8> = names.collect();
    // A split index would leave a file of its own beside the copy.
    let unmark = ["-c", "core.splitIndex=false", "update-index"];
    let these = ["--no-assume-unchanged", "-z", "--stdin"];
    // Git reads the content of each file as new as the index: of none here, since it would stop at
    // one that only the repository filters, and of all of them below, as it does for a commit.
    copy.set_time(SystemTime::now() + YEAR)?;
    copy.answer(repo_root, &[&unmark[..], &these].concat(), &names)?;
    copy.set_time(copy.time)?;
    // Without the setting a file that was only touched counts as changed.
    let compare = ["-c", "diff.autoRefreshIndex=true", "diff", "--name-only"];
    let each = ["--no-renames", "--ignore-submodules=dirty"];
    let below = ["-z", "--", pathspec];
    let differ = copy.answer(repo_root, &[&compare[..], &each, &below].concat(), &[])?;
    let differ: BTreeSet<_> = differ.split(|byte| *byte == 0).collect();
    assumed.retain(|name| differ.contains(name.as_slice()));
    Ok(assumed)
}

/// The names that are assumed unchanged and in the checkout.
fn assumed(marked_names: &[Vec<u8>]) -> Vec<Vec<u8>> {
    marked_names
        .iter()
        .filter_map(|name| name.strip_prefix(b"h "))
        .map(<[u8]>::to_vec)
        .collect()
}

const YEAR: Duration = Duration::from_hours(365 * 24);

/// The repository's index in a file of its own beside it, taken away when dropped.
struct IndexCopy {
    path: PathBuf,
    /// As Git spells it from the top of the repository: it cannot read Windows' long `\\?\C:\…`,
    /// and would take the copy for an empty index.
    for_git: PathBuf,
    /// When the index itself was written.
    time: SystemTime,
}

impl IndexCopy {
    fn of(repo_root: &Path) -> Result<Self, String> {
        static MADE: AtomicU32 = AtomicU32::new(0);
        let index = run_git(repo_root, &["rev-parse", "--git-path", "index"])?;
        let index = PathBuf::from(index.stdout.trim());
        let made = MADE.fetch_add(1, Ordering::Relaxed);
        let name = format!("index.atlas-{}-{made}", std::process::id());
        let for_git = index.with_file_name(name);
        let index = repo_root.join(index);
        let time = fs::metadata(&index).and_then(|index| index.modified());
        let copy = Self {
            path: repo_root.join(&for_git),
            for_git,
            time: time.map_err(|error| not_copied(&error))?,
        };
        fs::copy(&index, &copy.path).map_err(|error| not_copied(&error))?;
        Ok(copy)
    }

    fn set_time(&self, time: SystemTime) -> Result<(), String> {
        let copy = fs::File::options().write(true).open(&self.path);
        copy.and_then(|copy| copy.set_modified(time))
            .map_err(|error| not_copied(&error))
    }

    /// What `git` prints when it takes this for the index and reads `stdin`.
    fn answer(&self, repo_root: &Path, args: &[&str], stdin: &[u8]) -> Result<Vec<u8>, String> {
        let mut command = git_command(repo_root, args)?;
        command.env("GIT_INDEX_FILE", &self.for_git);
        command.stdin(Stdio::piped()).stdout(Stdio::piped());
        let not_runnable = |error| coded("git-not-runnable", error);
        let mut git = command
            .stderr(Stdio::piped())
            .spawn()
            .map_err(not_runnable)?;
        if let Some(mut to_git) = git.stdin.take() {
            // One that ended before it read this says why.
            let _ = to_git.write_all(stdin);
        }
        let output = git.wait_with_output().map_err(not_runnable)?;
        let output = checked_output(&command, output)?;
        if output.status.success() {
            return Ok(output.stdout);
        }
        let said = first_nonempty_line(&String::from_utf8_lossy(&output.stderr));
        Err(coded("git-command-failed", said.unwrap_or_default()))
    }
}

impl Drop for IndexCopy {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

fn not_copied(error: &std::io::Error) -> String {
    coded("git-command-failed", format!("index: {error}"))
}
