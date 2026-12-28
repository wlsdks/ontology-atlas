//! The uncommitted edits Git can see, held for as long as it merges two sides. Git keeps them too as it
//! gives a merge up, but in a commit nothing names, and where its own way back fails as well, as in a
//! folder that takes no file or beside another Git's lock, it leaves the last commit's text in every
//! place it got to.

use std::collections::BTreeSet;
use std::path::Path;
use std::time::{Duration, Instant};

use act_door::Turn;
use git_calls::repo::valid_hash;

use super::runner::{file_names, run_git, run_git_write};

/// Staged text and text on disk of each tracked file, in a commit that no list names yet.
pub struct SeenEdits {
    commit: String,
}

const LONGEST_WAIT: Duration = Duration::from_secs(2);

/// Where Git holds what it set aside for a merge that is under way.
const GITS_OWN: &str = "MERGE_AUTOSTASH";

const DIFFER: [&str; 5] = [
    "diff",
    "--name-only",
    "-z",
    "--no-renames",
    "--ignore-submodules=all",
];

impl SeenEdits {
    /// `None` where there are none. Nothing changes in the folder or the index. Another Git that has the
    /// index for a moment, as a `git status` does, is waited for.
    pub fn hold(turn: &Turn, top: &Path) -> Result<Option<Self>, String> {
        let begun = Instant::now();
        let made = loop {
            let made = run_git_write(turn, top, &["stash", "create"])?;
            let is_taken = !made.success && made.stderr.contains("index.lock");
            if !is_taken || begun.elapsed() > LONGEST_WAIT {
                break made;
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        let commit = made.stdout.trim();
        if made.success && commit.is_empty() {
            return Ok(None);
        }
        if !made.success || !valid_hash(commit) {
            return Err(format!("git-command-failed: {}", made.stderr.trim()));
        }
        Ok(Some(Self {
            commit: commit.to_string(),
        }))
    }

    pub fn commit(&self) -> &str {
        &self.commit
    }

    /// Whether each edited file has the text it had, on disk and staged.
    pub fn are_back(&self, top: &Path) -> Result<bool, String> {
        let base = format!("{}^1", self.commit);
        let staged = format!("{}^2", self.commit);
        for (held, now) in [(&self.commit, &[][..]), (&staged, &["--cached"][..])] {
            let edited = file_names(top, &[&DIFFER[..], &[&base, held, "--"]].concat())?;
            let edited: BTreeSet<_> = edited.into_iter().collect();
            let other = file_names(top, &[&DIFFER[..], now, &[held, "--"]].concat())?;
            if other.iter().any(|name| edited.contains(name)) {
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// Puts them on the list of stashes, and answers whether they are there.
    pub fn keep(&self, turn: &Turn, top: &Path) -> bool {
        let message = "--message=before a merge that stopped";
        let store = ["stash", "store", "--quiet", message, &self.commit];
        if run_git_write(turn, top, &store).is_ok_and(|run| run.success) {
            return true;
        }
        // A Git that was ended on the way may have stored it all the same.
        let list = run_git(top, &["log", "-g", "--format=%H", "refs/stash", "--"]);
        list.is_ok_and(|list| list.stdout.lines().any(|listed| listed == self.commit))
    }

    /// Takes away the ref by which Git holds the same edits, where a setting has it set them aside and it
    /// could not put them back. No list shows that ref, and Git refuses every later merge beside it. Only
    /// for edits that are back or [kept](Self::keep).
    pub fn forget_the_same_set_aside(&self, turn: &Turn, top: &Path) {
        let set_aside = |of: &str| {
            let parts = [
                format!("{of}^{{tree}}"),
                format!("{of}^1"),
                format!("{of}^2^{{tree}}"),
            ];
            let args = ["rev-parse", "--verify", "-q"];
            parts.map(|part| {
                let part = run_git(top, &[&args[..], &[&part]].concat()).ok()?;
                part.success.then_some(part.stdout)
            })
        };
        let gits = set_aside(GITS_OWN);
        if gits.iter().all(Option::is_some) && gits == set_aside(&self.commit) {
            let gone = ["update-ref", "--no-deref", "-d", GITS_OWN];
            if !run_git_write(turn, top, &gone).is_ok_and(|run| run.success) {
                log::warn!("the edits Git set aside twice are still under its own name");
            }
        }
    }
}
