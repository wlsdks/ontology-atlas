//! What a commit of the chosen files holds when nothing else writes: the last commit with those
//! files as they stand on disk, in an index of its own that the person's Git never reads.
//!
//! Git itself fills it, so a line end, a filter, a link or a mode counts as in the commit.

use std::collections::BTreeSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU32, Ordering};

use super::ended_by_nul;
use super::entries::{Entry, changes, index_against};
use crate::coded_error::coded;
use crate::git::classify::first_nonempty_line;
use crate::git::repository_files::printed;
use crate::git::runner::{checked_output, git_command, run_git};

/// The index file, taken away when dropped.
pub(super) struct Expected {
    path: PathBuf,
    /// As Git spells it from the top of the repository: it cannot read Windows' long `\\?\C:\…`,
    /// and would start an index elsewhere.
    for_git: PathBuf,
}

impl Expected {
    /// The commit `head`, `None` before the first, without the names of `gone` and with the files
    /// of `stored` as they are now.
    pub(super) fn of(
        repo_root: &Path,
        head: Option<&str>,
        gone: &[&str],
        stored: &[&str],
    ) -> Result<Self, String> {
        let expected = Self::beside_the_index(repo_root)?;
        let mut entries = Vec::new();
        if let Some(head) = head {
            let tree = ["ls-tree", "-r", "-z", "--full-tree", head];
            entries = printed(repo_root, &tree, b"")?;
            let nothing = Entry::nothing(head.len());
            entries.extend(gone.iter().flat_map(|name| nothing.line(name)));
        }
        // A split index would leave a file of its own beside this one.
        let update = ["-c", "core.splitIndex=false", "update-index", "-z"];
        let info = [&update[..], &["--index-info"]].concat();
        expected.answer(repo_root, &info, &entries)?;
        if !stored.is_empty() {
            // Only their ids: writing 5,000 objects takes seconds, and a refused commit then leaves
            // no text behind.
            let these = ["--info-only", "--add", "--remove", "--replace", "--stdin"];
            let names = ended_by_nul(stored.iter().copied());
            expected.answer(repo_root, &[&update[..], &these].concat(), &names)?;
        }
        Ok(expected)
    }

    fn beside_the_index(repo_root: &Path) -> Result<Self, String> {
        static MADE: AtomicU32 = AtomicU32::new(0);
        let index = run_git(repo_root, &["rev-parse", "--git-path", "index"])?;
        if !index.success {
            return Err(coded("git-command-failed", index.stderr));
        }
        let made = MADE.fetch_add(1, Ordering::Relaxed);
        let name = format!("index.atlas-commit-{}-{made}", std::process::id());
        let for_git = PathBuf::from(index.stdout.trim()).with_file_name(name);
        Ok(Self {
            path: repo_root.join(&for_git),
            for_git,
        })
    }

    /// The names under which `commit` holds something else.
    pub(super) fn unlike(
        &self,
        repo_root: &Path,
        commit: &str,
    ) -> Result<BTreeSet<String>, String> {
        let differ = self.answer(repo_root, &index_against(commit), b"")?;
        Ok(changes(&differ)?.into_iter().map(|it| it.path).collect())
    }

    /// What `git` prints when it takes this for the index and reads `stdin`.
    fn answer(&self, repo_root: &Path, args: &[&str], stdin: &[u8]) -> Result<Vec<u8>, String> {
        let mut command = git_command(repo_root, args)?;
        command
            .env("GIT_INDEX_FILE", &self.for_git)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let not_runnable = |error| coded("git-not-runnable", error);
        let mut git = command.spawn().map_err(not_runnable)?;
        let to_git = git.stdin.take();
        let output = std::thread::scope(|scope| {
            scope.spawn(move || {
                // One that ended before it read this says why.
                to_git.map(|mut to_git| to_git.write_all(stdin))
            });
            git.wait_with_output()
        });
        let output = checked_output(&command, output.map_err(not_runnable)?)?;
        if output.status.success() {
            return Ok(output.stdout);
        }
        let said = first_nonempty_line(&String::from_utf8_lossy(&output.stderr));
        Err(coded("git-command-failed", said.unwrap_or_default()))
    }
}

impl Drop for Expected {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}
