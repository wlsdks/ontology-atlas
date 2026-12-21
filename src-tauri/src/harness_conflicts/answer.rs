//! What the tab is given: the comparison, with each compared branch named by its worktree, its agent
//! and its commits past the base branch, so a read with no collision still says who works where.

use serde::Serialize;
use worktree_conflicts::{CleanPair, ConflictPair, Conflicts, UntriedPair};

use super::agents::WorktreeAtWork;

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum Answer {
    Read(Read),
    Other(Conflicts),
}

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
/// `Conflicts::Read` field for field, its branch names in `compared` turned into rows.
#[derive(Debug, Serialize)]
#[serde(tag = "state", rename = "read", rename_all = "camelCase")]
pub struct Read {
    read_at_ms: i64,
    base: String,
    branches: usize,
    compared: Vec<ComparedBranch>,
    pairs: Vec<ConflictPair>,
    clean: Vec<CleanPair>,
    untried: Vec<UntriedPair>,
}

/// A branch this read holds a result for, the base branch aside. Workshop's snapshot gives the rest;
/// a branch it has no row for (a detached worktree, a snapshot still running) keeps only its name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComparedBranch {
    branch: String,
    path: Option<String>,
    agent: Option<String>,
    ahead: Option<u32>,
}

impl Answer {
    pub(super) fn new(conflicts: Conflicts, worktrees: &[WorktreeAtWork]) -> Self {
        let Conflicts::Read {
            read_at_ms,
            base,
            branches,
            compared,
            pairs,
            clean,
            untried,
        } = conflicts
        else {
            return Self::Other(conflicts);
        };
        let compared = compared
            .into_iter()
            .filter(|branch| *branch != base)
            .map(|branch| compared_branch(branch, worktrees))
            .collect();
        Self::Read(Read {
            read_at_ms,
            base,
            branches,
            compared,
            pairs,
            clean,
            untried,
        })
    }
}

fn compared_branch(branch: String, worktrees: &[WorktreeAtWork]) -> ComparedBranch {
    let row = worktrees
        .iter()
        .find(|worktree| worktree.branch.as_deref() == Some(branch.as_str()));
    ComparedBranch {
        path: row.map(|row| row.path.clone()),
        agent: row.and_then(|row| row.tool.clone()),
        ahead: row.and_then(|row| row.ahead),
        branch,
    }
}
