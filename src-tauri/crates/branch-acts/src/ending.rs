//! A branch whose work a person throws away. Its commits are named by the act log alone from there on.

use std::path::Path;

use act_door::Turn;
use git_calls::base_line::base_line;
use git_calls::repo::valid_hash;
use git_calls::runner::run_git;

use crate::branch_names::require_allowed;
use crate::git_answers::{commit_of, is_made};
use crate::switching::branch_settings;
use crate::switching::elsewhere::require_not_open;

/// Git did not say.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Untold;

/// A branch as it stands, and what goes with it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stands {
    pub at: String,
    /// Commits that no other branch and no tag has. A squashed merge leaves them here alone.
    pub only_here: usize,
    /// Work is merged into it, so it stays.
    pub is_base: bool,
}

/// `None` where there is no such branch. An `Err` where Git did not say.
pub fn stands(top: &Path, branch: &str) -> Result<Option<Stands>, Untold> {
    require_allowed(branch).map_err(|_| Untold)?;
    let reference = format!("refs/heads/{branch}");
    let Some(at) = commit_of(top, &reference).map_err(|_| Untold)? else {
        return Ok(None);
    };
    let read = |args: &[&str]| {
        let out = run_git(top, args).ok().filter(|out| out.success)?;
        Some(out.stdout)
    };
    let but_this = format!("--exclude={branch}");
    let others = [&but_this, "--branches", "--remotes", "--tags"];
    let asked = [&["rev-list", "--count", at.as_str(), "--not"], &others[..]].concat();
    let count = read(&asked).and_then(|count| count.trim().parse().ok());
    Ok(Some(Stands {
        only_here: count.ok_or(Untold)?,
        is_base: base_line(&read).is_some_and(|base| base.branch == branch),
        at,
    }))
}

/// Deletes `branch` while it still points at `at` and no worktree is on it, with what Git keeps of its
/// name. Whether it is gone.
pub fn end(turn: &Turn, top: &Path, branch: &str, at: &str) -> bool {
    let reference = format!("refs/heads/{branch}");
    if !valid_hash(at) || require_allowed(branch).is_err() || require_not_open(top, branch).is_err()
    {
        return false;
    }
    // That asked of the other worktrees alone.
    let open_here = run_git(top, &["symbolic-ref", "--quiet", "HEAD"]);
    if open_here.is_ok_and(|open| open.stdout.trim() == reference) {
        return false;
    }
    if is_made(
        turn,
        top,
        &["update-ref", "--no-deref", "-d", &reference, at],
    ) != Some(true)
    {
        return false;
    }
    if branch_settings(top, branch).is_ok_and(|kept| !kept.is_empty()) {
        // The branch is gone either way.
        let section = format!("branch.{branch}");
        is_made(
            turn,
            top,
            &["config", "--local", "--remove-section", &section],
        );
    }
    true
}

#[cfg(test)]
mod tests {
    use git_calls::test_git::a_turn;

    use super::*;
    use crate::test_support::Planted;

    fn commit(repo: &Planted, name: &str) {
        repo.git(&["commit", "-q", "--allow-empty", "-m", name]);
    }

    #[test]
    fn it_counts_what_only_this_branch_has_and_goes_only_from_where_it_was_seen() {
        let repo = Planted::new("ending", &[("a.md", "a\n")]);
        let base = repo.git(&["branch", "--show-current"]).trim().to_owned();
        repo.git(&["switch", "-qc", "work/한-일"]);
        commit(&repo, "one");
        repo.git(&["branch", "other"]);
        commit(&repo, "two");
        commit(&repo, "three");
        let seen = stands(&repo.work, "work/한-일").unwrap().unwrap();
        assert_eq!((seen.only_here, seen.is_base), (2, false));
        assert!(stands(&repo.work, &base).unwrap().unwrap().is_base);
        assert_eq!(stands(&repo.work, "nobody"), Ok(None));

        let ends = |at: &str| end(&a_turn(), &repo.work, "work/한-일", at);
        assert!(!ends(&seen.at), "a worktree is on it");
        repo.git(&["switch", "-q", &base]);
        let earlier = repo.git(&["rev-parse", "other"]);
        assert!(!ends(earlier.trim()), "something was committed since");
        repo.git(&["config", "branch.work/한-일.remote", "origin"]);
        assert!(ends(&seen.at));
        assert_eq!(stands(&repo.work, "work/한-일"), Ok(None));
        let config = std::fs::read_to_string(repo.work.join(".git/config")).unwrap();
        assert!(!config.contains("work/"), "{config}");
    }
}
