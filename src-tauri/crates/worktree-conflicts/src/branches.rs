//! What a branch changed: the files its commits touched since it left the base branch, and the
//! files the base branch touched since then. A rename is two names, the old one deleted.

use std::collections::BTreeMap;

use hardened_git::CommitId;

use crate::git::Git;

/// A changed file, by the bytes of its path.
pub(crate) type Changes = BTreeMap<Vec<u8>, Change>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Change {
    /// The blob before the change; all zeros for an added file.
    pub(crate) before: String,
    pub(crate) deleted: bool,
}

/// What two commits decide, so it holds until one of them moves.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BranchChanges {
    /// Whether the branch has commits the base branch lacks.
    pub(crate) has_own_commits: bool,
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
        by_branch,
        by_base,
        committed_at_ms,
        short_head,
    })
}

/// The commit's time in milliseconds and its short hash.
pub(crate) fn commit_facts(git: &Git, commit: &CommitId) -> Option<(i64, String)> {
    let printed = git.text(&["log", "-1", "--format=%ct %h", commit.as_str(), "--"])?;
    let (seconds, short) = printed.trim().split_once(' ')?;
    Some((seconds.parse::<i64>().ok()? * 1000, short.to_string()))
}

fn changed_between(git: &Git, from: &CommitId, to: &CommitId) -> Option<Changes> {
    let printed = git.bytes(&[
        "diff",
        "--raw",
        "--no-abbrev",
        "--no-renames",
        "--ignore-submodules=none",
        "-z",
        from.as_str(),
        to.as_str(),
    ])?;
    // `:<mode> <mode> <blob> <blob> <letter>`, then the path.
    let mut fields = printed.split(|byte| *byte == 0);
    let mut changes = Changes::new();
    while let (Some(facts), Some(path)) = (fields.next(), fields.next()) {
        let facts = String::from_utf8_lossy(facts);
        let mut facts = facts.split(' ').skip(2);
        let change = Change {
            before: facts.next()?.to_string(),
            deleted: facts.nth(1)? == "D",
        };
        changes.insert(path.to_vec(), change);
    }
    Some(changes)
}

fn every_file(git: &Git, commit: &CommitId) -> Option<Changes> {
    let printed = git.bytes(&["ls-tree", "-r", "-z", "--name-only", commit.as_str()])?;
    let added = Change {
        before: String::new(),
        deleted: false,
    };
    Some(
        printed
            .split(|byte| *byte == 0)
            .filter(|path| !path.is_empty())
            .map(|path| (path.to_vec(), added.clone()))
            .collect(),
    )
}
