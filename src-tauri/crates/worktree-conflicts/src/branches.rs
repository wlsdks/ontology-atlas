//! What a branch changed: the files its commits touched since it left the base branch, and the
//! files the base branch touched since then. A rename is two names, the old one deleted.

use std::collections::BTreeSet;
use std::num::IntErrorKind;

use hardened_git::CommitId;

use crate::git::Git;

/// The changed files, by the bytes of their paths.
pub(crate) type Changes = BTreeSet<Vec<u8>>;

/// What two commits decide, so it holds until one of them moves.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BranchChanges {
    /// Whether the branch has commits the base branch lacks.
    pub(crate) has_own_commits: bool,
    /// Whether the branch has every commit of the base branch, so it merges into it as it is.
    pub(crate) has_the_base: bool,
    pub(crate) by_branch: Changes,
    pub(crate) by_base: Changes,
    pub(crate) committed_at_ms: i64,
    pub(crate) short_head: String,
}

pub(crate) fn branch_changes(git: &Git, base: &CommitId, head: &CommitId) -> Option<BranchChanges> {
    let (committed_at_ms, short_head) = commit_facts(git, head)?;
    let fork = git
        .run(&["merge-base", base.as_str(), head.as_str()], None)
        .ok()?;
    let fork = match fork.code {
        Some(0) => Some(CommitId::new(&fork.stdout_text())?),
        // Two histories with no commit in common: each branch made all of its files.
        Some(1) => None,
        _ => return None,
    };
    let has_own_commits = fork.as_ref() != Some(head);
    let has_the_base = fork.as_ref() == Some(base);
    let since = |tip: &CommitId| match &fork {
        Some(fork) => changed_between(git, fork, tip),
        None => every_file(git, tip),
    };
    let (by_branch, by_base) = if has_own_commits {
        (since(head)?, since(base)?)
    } else {
        Default::default()
    };
    Some(BranchChanges {
        has_own_commits,
        has_the_base,
        by_branch,
        by_base,
        committed_at_ms,
        short_head,
    })
}

/// The commit's time in milliseconds, the last one 64 bits hold for a date past it, and its short
/// hash.
pub(crate) fn commit_facts(git: &Git, commit: &CommitId) -> Option<(i64, String)> {
    let printed = git.text(&["log", "-1", "--format=%ct %h", commit.as_str(), "--"])?;
    let (seconds, short) = printed.trim().split_once(' ')?;
    let seconds = seconds
        .parse::<i64>()
        .or_else(|refused| match refused.kind() {
            IntErrorKind::PosOverflow => Ok(i64::MAX),
            _ => Err(refused),
        });
    Some((seconds.ok()?.saturating_mul(1000), short.to_string()))
}

fn changed_between(git: &Git, from: &CommitId, to: &CommitId) -> Option<Changes> {
    let args = [
        "diff",
        "--name-only",
        "--no-renames",
        "--ignore-submodules=none",
        "-z",
        from.as_str(),
        to.as_str(),
    ];
    Some(paths(&git.bytes(&args)?))
}

fn every_file(git: &Git, commit: &CommitId) -> Option<Changes> {
    let args = ["ls-tree", "-r", "-z", "--name-only", commit.as_str()];
    Some(paths(&git.bytes(&args)?))
}

/// Each ended by a NUL.
fn paths(printed: &[u8]) -> Changes {
    let paths = printed.split(|byte| *byte == 0);
    paths
        .filter(|path| !path.is_empty())
        .map(<[u8]>::to_vec)
        .collect()
}
