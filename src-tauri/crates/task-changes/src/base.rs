//! The commits a task's changes are counted from: what the task did not make itself.
//!
//! It began at one commit. Later it may take in more of the main branch, by a merge, a rebase, a pull
//! or a reset, and what came that way is not the task's. Such a commit is found in three ways, each of
//! which misses what another finds:
//!
//! 1. The newest commit of the main branch's line of first parents that the task has. The task's own
//!    commits are not on that line once it was merged there, so they still count.
//! 2. What the task merged, where the main branch has it. When another task that had merged main is
//!    then taken by a fast-forward, main's earlier commits leave its line of first parents.
//! 3. Where the branch was moved to by anything but a commit, as its reflog says. After a rebase or a
//!    fast-forward the task has main's commits on its own line, as if it had made them.
//!
//! The newest of them all counts. Where several are, none of which has the others, a file is the
//! task's only when it differs from each of them.
//!
//! A reflog that names no commit of main, as one Git has cleared, closes the last way. Then all that
//! the task and the main branch share counts as main's, which may hide what the task did and never
//! shows it another's work. The same goes for a main branch moved forward to the task's own last
//! commit.

use std::collections::HashSet;
use std::path::Path;

use crate::git::{Git, NoAnswer, text};

/// The most moves of a branch that are looked through.
const MOST_MOVES: usize = 1000;

/// All that the answer hangs on: the same key has the same bases.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BaseKey {
    pub(crate) head: String,
    pub(crate) branch: Option<String>,
    pub(crate) began_at: Option<String>,
    /// The newest commit of each name the main branch has here and as last fetched.
    pub(crate) main_tips: Vec<String>,
}

struct Move {
    to: String,
    why: String,
}

impl BaseKey {
    /// None of them has another in its history. Empty when nothing says where the branch began.
    pub(crate) fn bases(&self, git: &Git, folder: &Path) -> Result<Vec<String>, NoAnswer> {
        let began_at = match &self.began_at {
            Some(began_at) if has(git, folder, &self.head, began_at)? => Some(began_at.clone()),
            _ => None,
        };
        if self.main_tips.is_empty() {
            let shared = match (began_at, &self.began_at) {
                (None, Some(gone)) => shared(git, folder, gone, &self.head)?,
                (began_at, _) => began_at,
            };
            return Ok(shared.into_iter().collect());
        }
        let mut found = Vec::new();
        for tip in &self.main_tips {
            found.extend(self.newest_of_line(git, folder, tip)?);
        }
        found.extend(began_at);
        found.extend(self.merged_from_main(git, folder, &found)?);
        found.extend(self.moved_to_main(git, folder)?);
        newest_of(git, folder, found)
    }

    /// The newest commit on the line of first parents of `tip` that the branch has.
    fn newest_of_line(
        &self,
        git: &Git,
        folder: &Path,
        tip: &str,
    ) -> Result<Option<String>, NoAnswer> {
        let not_in_the_branch = [
            "rev-list",
            "--first-parent",
            "--parents",
            tip,
            &format!("^{}", self.head),
        ];
        let line = git.lines(folder, &not_in_the_branch)?;
        let Some(oldest) = line.last() else {
            return Ok(Some(tip.to_string()));
        };
        Ok(oldest.split(' ').nth(1).map(str::to_string))
    }

    /// What the merges on the branch's own line, since the commits `found`, brought from main.
    fn merged_from_main(
        &self,
        git: &Git,
        folder: &Path,
        found: &[String],
    ) -> Result<Vec<String>, NoAnswer> {
        let mut asked = vec!["rev-list", "--first-parent", "--merges", "--parents"];
        asked.push(&self.head);
        let without: Vec<String> = found.iter().map(|commit| format!("^{commit}")).collect();
        asked.extend(without.iter().map(String::as_str));
        let rows = git.lines(folder, &asked)?;
        let mut merged: Vec<String> = rows
            .iter()
            .flat_map(|row| row.split(' ').skip(2))
            .map(str::to_string)
            .collect();
        if merged.is_empty() {
            return Ok(merged);
        }
        let mut not_in_main = vec!["rev-list".to_string()];
        not_in_main.extend(merged.iter().cloned());
        not_in_main.extend(self.main_tips.iter().map(|tip| format!("^{tip}")));
        let not_in_main = git.lines(folder, &not_in_main)?;
        merged.retain(|commit| !not_in_main.contains(commit));
        Ok(merged)
    }

    /// The last commit of the main branch that the task's branch was moved to, its first commit among
    /// them; where the list names none, what it shares with each main branch.
    fn moved_to_main(&self, git: &Git, folder: &Path) -> Result<Vec<String>, NoAnswer> {
        let moves = self.moves(git, folder)?;
        for to in moves.iter().filter_map(Move::brought) {
            if has(git, folder, &self.head, to)? && self.main_has(git, folder, to)? {
                return Ok(vec![to.to_string()]);
            }
        }
        let shared = self
            .main_tips
            .iter()
            .map(|tip| shared(git, folder, tip, &self.head));
        let shared: Result<Vec<Option<String>>, NoAnswer> = shared.collect();
        Ok(shared?.into_iter().flatten().collect())
    }

    /// The newest first; none where Git keeps no list or cannot read it.
    fn moves(&self, git: &Git, folder: &Path) -> Result<Vec<Move>, NoAnswer> {
        let Some(branch) = &self.branch else {
            return Ok(Vec::new());
        };
        let asked = [
            "log",
            "-g",
            &format!("--max-count={MOST_MOVES}"),
            "--format=%H %gs",
            &format!("refs/heads/{branch}"),
            "--",
        ];
        let (Some(0), printed) = git.ended(folder, &asked, None)? else {
            return Ok(Vec::new());
        };
        let rows = text(&printed);
        let moves = rows.lines().filter_map(|row| {
            let (to, why) = row.split_once(' ')?;
            Some(Move {
                to: to.to_string(),
                why: why.to_string(),
            })
        });
        Ok(moves.collect())
    }

    fn main_has(&self, git: &Git, folder: &Path, commit: &str) -> Result<bool, NoAnswer> {
        for tip in &self.main_tips {
            if has(git, folder, tip, commit)? {
                return Ok(true);
            }
        }
        Ok(false)
    }
}

impl Move {
    /// The commit it brought from elsewhere. `None` for what the task made: a commit, one applied
    /// again, or a merge, whose other parent the history names.
    fn brought(&self) -> Option<&str> {
        const MADE: [&str; 4] = ["commit", "cherry-pick", "revert", "am"];
        if self.why.contains("(finish): ") {
            return self.why.rsplit_once(" onto ").map(|(_, onto)| onto);
        }
        let is_made = MADE.iter().any(|made| self.why.starts_with(made));
        (!is_made && !self.why.contains(": Merge made by ")).then_some(&self.to)
    }
}

/// Whether `commit` is in the history of `newer`. One that Git has cleared away is not.
fn has(git: &Git, folder: &Path, newer: &str, commit: &str) -> Result<bool, NoAnswer> {
    let asked = ["merge-base", "--is-ancestor", commit, newer];
    Ok(git.ended(folder, &asked, None)?.0 == Some(0))
}

fn shared(git: &Git, folder: &Path, one: &str, other: &str) -> Result<Option<String>, NoAnswer> {
    let (code, printed) = git.ended(folder, &["merge-base", one, other], None)?;
    Ok((code == Some(0)).then(|| text(&printed).trim().to_string()))
}

/// Those of `commits` that no other has in its history, in their order.
fn newest_of(git: &Git, folder: &Path, commits: Vec<String>) -> Result<Vec<String>, NoAnswer> {
    let mut known = HashSet::new();
    let mut commits = commits;
    commits.retain(|commit| known.insert(commit.clone()));
    if commits.len() < 2 {
        return Ok(commits);
    }
    let mut asked = vec!["merge-base".to_string(), "--independent".to_string()];
    asked.extend(commits.iter().cloned());
    let newest = git.lines(folder, &asked)?;
    commits.retain(|commit| newest.contains(commit));
    Ok(commits)
}
