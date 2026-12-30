//! A branch whose work a person throws away. Its commits are named by the act log alone from there on.

use std::path::{Path, PathBuf};

use act_door::Turn;
use git_calls::base_line::{base_line, is_integration_name};
use git_calls::repo::valid_hash;
use git_calls::runner::run_git;

use crate::branch_names::require_allowed;
use crate::git_answers::{commit_of, is_made};
use crate::switching::branch_settings;
use crate::switching::elsewhere::opened_in;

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
    /// Another checkout than the task's own has it, or gives it back once its rebase ends.
    pub open_in: Option<PathBuf>,
}

/// `None` where there is no such branch. An `Err` where Git did not say. `own` is the folder that goes too.
pub fn stands(top: &Path, branch: &str, own: &Path) -> Result<Option<Stands>, Untold> {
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
        is_base: is_integration_name(branch)
            || base_line(&read).is_some_and(|base| base.branch == branch),
        open_in: opened_in(top, branch, Some(own)).map_err(|_| Untold)?,
        at,
    }))
}

/// How many commits up to `commit` no branch and no tag has.
pub fn on_no_branch(top: &Path, commit: &str) -> Result<usize, Untold> {
    if !valid_hash(commit) {
        return Err(Untold);
    }
    let asked = [
        "rev-list",
        "--count",
        commit,
        "--not",
        "--branches",
        "--remotes",
        "--tags",
    ];
    let out = run_git(top, &asked).ok().filter(|out| out.success);
    out.and_then(|out| out.stdout.trim().parse().ok())
        .ok_or(Untold)
}

/// Deletes `branch` while it still points at `at` and no checkout has it or a rebase of it, with what Git keeps of its
/// name. Whether it is gone.
pub fn end(turn: &Turn, top: &Path, branch: &str, at: &str) -> bool {
    let reference = format!("refs/heads/{branch}");
    let is_free = || matches!(opened_in(top, branch, None), Ok(None));
    if !valid_hash(at) || require_allowed(branch).is_err() || !is_free() {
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
    use crate::test_support::{Planted, run_in};

    fn commit(repo: &Planted, name: &str) {
        repo.git(&["commit", "-q", "--allow-empty", "-m", name]);
    }

    fn seen(repo: &Planted, branch: &str) -> Result<Option<Stands>, Untold> {
        stands(&repo.work, branch, Path::new("/no/folder/of/it"))
    }

    #[test]
    fn a_branch_that_a_rebase_holds_is_open_and_stays() {
        let repo = Planted::new("ending-rebase", &[("a.md", "a\n")]);
        let base = repo.git(&["branch", "--show-current"]).trim().to_owned();
        let write = |text: &str| {
            std::fs::write(repo.work.join("a.md"), text).unwrap();
            repo.git(&["commit", "-qam", text]);
        };
        repo.git(&["switch", "-qc", "work/x"]);
        write("ours");
        repo.git(&["switch", "-q", &base]);
        write("theirs");
        let free = seen(&repo, "work/x").unwrap().unwrap();
        assert_eq!(free.open_in, None);
        let rebase = run_in(&repo.work, &["rebase", "-q", &base, "work/x"]);
        assert!(!rebase.status.success(), "it stops on the conflict");
        let held = seen(&repo, "work/x").unwrap().unwrap();
        assert!(held.open_in.is_some(), "HEAD is on no branch meanwhile");
        assert!(!end(&a_turn(), &repo.work, "work/x", &free.at));
        repo.git(&["rebase", "--abort"]);
    }

    #[test]
    fn a_long_lived_branch_is_base_by_its_name_and_a_commit_no_branch_has_is_counted() {
        let repo = Planted::new("ending-base", &[("a.md", "a\n")]);
        repo.git(&["branch", "develop"]);
        assert!(seen(&repo, "develop").unwrap().unwrap().is_base);
        repo.git(&["switch", "-qc", "work/x"]);
        commit(&repo, "one");
        let at = repo.git(&["rev-parse", "HEAD"]).trim().to_owned();
        assert_eq!(on_no_branch(&repo.work, &at), Ok(0));
        repo.git(&["switch", "-q", "develop"]);
        repo.git(&["branch", "-qD", "work/x"]);
        assert_eq!(on_no_branch(&repo.work, &at), Ok(1));
        assert_eq!(on_no_branch(&repo.work, "--all"), Err(Untold));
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
        let found = seen(&repo, "work/한-일").unwrap().unwrap();
        assert_eq!((found.only_here, found.is_base), (2, false));
        assert!(seen(&repo, &base).unwrap().unwrap().is_base);
        assert_eq!(seen(&repo, "nobody"), Ok(None));

        let ends = |at: &str| end(&a_turn(), &repo.work, "work/한-일", at);
        assert!(!ends(&found.at), "a worktree is on it");
        repo.git(&["switch", "-q", &base]);
        let earlier = repo.git(&["rev-parse", "other"]);
        assert!(!ends(earlier.trim()), "something was committed since");
        repo.git(&["config", "branch.work/한-일.remote", "origin"]);
        assert!(ends(&found.at));
        assert_eq!(seen(&repo, "work/한-일"), Ok(None));
        let config = std::fs::read_to_string(repo.work.join(".git/config")).unwrap();
        assert!(!config.contains("work/"), "{config}");
    }
}
