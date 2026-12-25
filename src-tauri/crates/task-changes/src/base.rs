//! The commit a task's changes are counted from.
//!
//! It is the commit the branch began at, until the branch takes in more of the main branch, by a merge
//! or a rebase: from then on it is the newest commit of the main branch it has, so that nothing the
//! main branch brought counts as the task's.
//!
//! "Of the main branch" is its line of first parents. Once the task's own branch was merged there, its
//! commits are in the main branch and not on that line, so they still count as the task's. A main
//! branch moved forward to the task's last commit without a merge has them on its line: then nothing
//! is left to tell the two apart, and the task has changed nothing.

use std::path::Path;

use crate::git::{Git, NoAnswer};

/// All that the answer hangs on: the same key has the same base.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BaseKey {
    pub(crate) head: String,
    pub(crate) began_at: Option<String>,
    /// The newest commit of each name the main branch has here and as last fetched.
    pub(crate) main_tips: Vec<String>,
}

impl BaseKey {
    /// `None` when nothing says where the branch began.
    pub(crate) fn base(&self, git: &Git, folder: &Path) -> Result<Option<String>, NoAnswer> {
        let mut of_main: Vec<String> = Vec::new();
        for tip in &self.main_tips {
            let newest = self.newest_of_line(git, folder, tip)?;
            of_main.extend(newest.filter(|commit| !of_main.contains(commit)));
        }
        let Some(began_at) = &self.began_at else {
            return newest_of(git, folder, &of_main);
        };
        if of_main.contains(began_at) {
            return newest_of(git, folder, &of_main);
        }
        // `None` for a commit that Git has cleared away.
        let shared = ["merge-base", began_at, &self.head];
        let shared = match git.ended(folder, &shared, None)? {
            (Some(0), printed) => Some(crate::git::text(&printed).trim().to_string()),
            _ => None,
        };
        let is_still_there = shared.as_ref() == Some(began_at);
        if of_main.is_empty() {
            return Ok(shared);
        }
        if is_still_there {
            of_main.push(began_at.clone());
        }
        newest_of(git, folder, &of_main)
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
}

/// The one of `commits` that has all others in its history. Of several that none has, the first.
fn newest_of(git: &Git, folder: &Path, commits: &[String]) -> Result<Option<String>, NoAnswer> {
    if commits.len() < 2 {
        return Ok(commits.first().cloned());
    }
    let mut asked = vec!["merge-base".to_string(), "--independent".to_string()];
    asked.extend(commits.iter().cloned());
    let newest = git.lines(folder, &asked)?;
    Ok(commits
        .iter()
        .find(|commit| newest.contains(commit))
        .cloned())
}
