//! The uncommitted edits Git can see, held for as long as it merges two sides. Git keeps them too as it
//! gives a merge up, but in a commit nothing names, and where its own way back fails as well, as in a
//! folder that takes no file or beside another Git's lock, it leaves the last commit's text in every
//! place it got to.

use std::collections::BTreeSet;
use std::path::Path;
use std::time::{Duration, Instant};

use act_door::Turn;
use atlas_contract::coded_error::coded;
use git_calls::repo::valid_hash;

use shown_changes::second_names::{self, KeptText, Noted, NotedEdits};

use super::brought::left_of;
use super::classify::{first_nonempty_line, git_error_text, refused_by_git};
use super::runner::{GitRun, file_names, run_git, run_git_write};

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
            // A file saved again with the same text stops the next command until the index knows it. Where
            // others are edited this answers 1.
            run_git_write(turn, top, &["update-index", "-q", "--refresh"])?;
            let made = run_git_write(turn, top, &["stash", "create"])?;
            let is_taken = !made.success && made.stderr.contains("index.lock");
            if !is_taken || begun.elapsed() > LONGEST_WAIT {
                break made;
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        let commit = made.stdout.trim();
        // It can fail without a word where nothing is edited, so the files say it.
        let is_silent = commit.is_empty() && made.stderr.trim().is_empty();
        if commit.is_empty() && (made.success || (is_silent && !has_edits(top)?)) {
            return Ok(None);
        }
        if !made.success || !valid_hash(commit) {
            let said =
                first_nonempty_line(&made.stderr).unwrap_or_else(|| "git stash create".into());
            return Err(coded("git-command-failed", said));
        }
        Ok(Some(Self {
            commit: commit.to_string(),
        }))
    }

    /// Once Git ended without a merge: leaves the edits where the person finds them, in the folder or on
    /// the list of stashes.
    pub fn settle(&self, turn: &Turn, top: &Path) -> Settled {
        let settled = if self.are_back(top).unwrap_or(false) {
            Settled::Back
        } else if self.keep(turn, top) {
            Settled::Listed
        } else {
            return Settled::InCommit;
        };
        self.forget_the_same_set_aside(turn, top);
        settled
    }

    pub fn commit(&self) -> &str {
        &self.commit
    }

    /// Whether each edited file has the text it had, on disk and staged.
    fn are_back(&self, top: &Path) -> Result<bool, String> {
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
    fn keep(&self, turn: &Turn, top: &Path) -> bool {
        let is_listed = || listed_stashes(top).is_ok_and(|list| list.contains(&self.commit));
        let message = "--message=before a merge that stopped";
        let store = ["stash", "store", "--quiet", message, &self.commit];
        // A press that was ended on the way may have stored it, this one's Git too.
        is_listed() || run_git_write(turn, top, &store).is_ok_and(|run| run.success) || is_listed()
    }

    /// Takes away the ref by which Git holds the same edits, where a setting has it set them aside and it
    /// could not put them back. No list shows that ref, and Git refuses every later merge beside it. Only
    /// for edits that are back or [kept](Self::keep).
    fn forget_the_same_set_aside(&self, turn: &Turn, top: &Path) {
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
        let seen = run_git(top, &["rev-parse", "--verify", "-q", GITS_OWN]);
        let Some(seen) = seen.ok().filter(|run| run.success) else {
            return;
        };
        let seen = seen.stdout.trim();
        let gits = set_aside(seen);
        if gits.iter().all(Option::is_some) && gits == set_aside(&self.commit) {
            // Only while it is the one looked at: another program may have set edits aside since.
            let gone = ["update-ref", "--no-deref", "-d", GITS_OWN, seen];
            if !run_git_write(turn, top, &gone).is_ok_and(|run| run.success) {
                log::warn!("the edits Git set aside twice are still under its own name");
            }
        }
    }
}

/// Where the edits are once Git gave a merge up.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Settled {
    /// At their places, as they were.
    Back,
    /// On the list of stashes.
    Listed,
    /// In the commit alone.
    InCommit,
}

/// What presses that were cut off left, of a Pull or a merge.
#[derive(Debug, Default)]
pub struct LeftBefore {
    pub kept: Vec<KeptText>,
    /// Edits that are not in the folder, and are on the list of stashes now.
    pub stashes: Vec<String>,
    /// Those that could not be put there.
    pub commits: Vec<String>,
}

/// Asked first by each act that holds edits, whose every answer carries what it finds.
pub fn left_before(turn: &Turn, top: &Path) -> Result<LeftBefore, String> {
    let mut left = LeftBefore::default();
    let where_are = |commit: &str| {
        let commit = commit.trim();
        let object = format!("{commit}^{{commit}}");
        let is_there = |run: &GitRun| run.success;
        let asked = run_git(top, &["rev-parse", "--verify", "-q", &object]);
        if !valid_hash(commit) || !asked.as_ref().map_or(true, is_there) {
            return NotedEdits::Unknown;
        }
        let edits = SeenEdits {
            commit: commit.to_string(),
        };
        match edits.settle(turn, top) {
            Settled::Back => {}
            Settled::Listed => left.stashes.push(edits.commit),
            Settled::InCommit => {
                left.commits.push(edits.commit);
                return NotedEdits::InCommit;
            }
        }
        NotedEdits::Found
    };
    left.kept = second_names::left_before(top, where_are, |trees| {
        // What cannot be looked at now is looked at next time.
        left_of(top, trees).map_or(true, |left| !left.is_empty())
    })?;
    Ok(left)
}

/// The noted commits whose edits are not in the folder. Nothing is changed: the next press puts them on
/// the list of stashes.
pub fn noted_aside(top: &Path) -> Result<Vec<String>, String> {
    let mut aside = Vec::new();
    for commit in Noted::read(top)?.edits {
        let commit = commit.trim().to_string();
        let object = format!("{commit}^{{commit}}");
        if valid_hash(&commit) && run_git(top, &["rev-parse", "--verify", "-q", &object])?.success {
            let edits = SeenEdits { commit };
            if !edits.are_back(top)? {
                aside.push(edits.commit);
            }
        }
    }
    Ok(aside)
}

/// The commits on the list of stashes, the newest first.
pub(crate) fn listed_stashes(top: &Path) -> Result<Vec<String>, String> {
    let any = ["rev-parse", "--verify", "-q", "refs/stash"];
    if !run_git(top, &any)?.success {
        return Ok(Vec::new());
    }
    let list = run_git(top, &["log", "-g", "--format=%H", "refs/stash", "--"])?;
    if !list.success {
        return Err(refused_by_git(&git_error_text(&list)));
    }
    Ok(list.stdout.lines().map(String::from).collect())
}

/// Whether a tracked file differs from the last commit, on disk or staged.
fn has_edits(top: &Path) -> Result<bool, String> {
    for staged in [&[][..], &["--cached"]] {
        if !file_names(top, &[&DIFFER[..], staged, &["HEAD", "--"]].concat())?.is_empty() {
            return Ok(true);
        }
    }
    Ok(false)
}
