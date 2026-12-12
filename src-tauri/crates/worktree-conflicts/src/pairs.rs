//! Which two branches are worth a trial merge, and what a pair's row says: the rules that need no
//! Git.

use std::collections::BTreeSet;

use hardened_git::CommitId;

use crate::branches::{BranchChanges, Changes};
use crate::detail::NamedFile;
use crate::payload::{ConflictPair, ConflictSide};
use crate::worktrees::{Folder, Worktree};

/// A branch with no commit for this long and no agent at work is left out of the count, as
/// Workshop calls it untouched.
const QUIET_MS: i64 = 7 * 24 * 60 * 60 * 1000;

/// A branch open in a worktree, with commits the base branch lacks.
pub(crate) struct Branch {
    pub(crate) worktree: Worktree,
    pub(crate) head: CommitId,
    pub(crate) changes: BranchChanges,
    /// `None` when the worktree's folder could not be read.
    pub(crate) folder: Option<Folder>,
    pub(crate) agent: Option<String>,
}

impl Branch {
    pub(crate) fn name(&self) -> String {
        match &self.worktree.branch {
            Some(branch) => branch.clone(),
            None => {
                let folder = self.worktree.path.file_name().unwrap_or_default();
                format!("{} {}", folder.to_string_lossy(), self.changes.short_head)
            }
        }
    }

    /// Two detached worktrees may share a folder name and a commit, so a path tells them apart.
    pub(crate) fn key(&self) -> String {
        match &self.worktree.branch {
            Some(branch) => branch.clone(),
            None => self.worktree.shown_path(),
        }
    }

    fn uncommitted(&self) -> Option<&BTreeSet<Vec<u8>>> {
        self.folder.as_ref().map(|folder| &folder.uncommitted)
    }

    pub(crate) fn is_quiet(&self, now_ms: i64) -> bool {
        self.agent.is_none() && now_ms - self.changes.committed_at_ms >= QUIET_MS
    }

    pub(crate) fn side(&self, files: &BTreeSet<&Vec<u8>>) -> ConflictSide {
        let uncommitted =
            |names: &BTreeSet<Vec<u8>>| files.iter().filter(|name| names.contains(**name)).count();
        ConflictSide {
            branch: self.name(),
            path: Some(self.worktree.shown_path()),
            head: self.changes.short_head.clone(),
            committed_at_ms: self.changes.committed_at_ms,
            agent: self.agent.clone(),
            in_progress: self
                .folder
                .as_ref()
                .is_some_and(|folder| folder.in_progress),
            uncommitted_files: self.uncommitted().map_or(0, uncommitted),
        }
    }
}

/// The other side of a pair.
#[derive(Clone, Copy)]
pub(crate) enum Other<'a> {
    Branch(&'a Branch),
    Base,
}

/// What two sides have in common.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Shared<'a> {
    Nothing,
    /// Both committed a change to these files.
    Committed(Vec<&'a Vec<u8>>),
    /// Only a change not committed yet brings the two together, on the named branch.
    Uncommitted(Vec<&'a Vec<u8>>, String),
}

fn both<'a>(a: &'a Changes, b: &Changes) -> Vec<&'a Vec<u8>> {
    a.keys().filter(|path| b.contains_key(*path)).collect()
}

/// O(changed files of both sides).
pub(crate) fn shared<'a>(a: &'a Branch, other: Other<'a>) -> Shared<'a> {
    let committed_b = match other {
        Other::Branch(b) => &b.changes.by_branch,
        Other::Base => &a.changes.by_base,
    };
    let committed_a = &a.changes.by_branch;
    let committed = both(committed_a, committed_b);
    if !committed.is_empty() {
        return Shared::Committed(committed);
    }
    static NONE: BTreeSet<Vec<u8>> = BTreeSet::new();
    let pending_a = a.uncommitted().unwrap_or(&NONE);
    let pending_b = match other {
        Other::Branch(b) => b.uncommitted().unwrap_or(&NONE),
        Other::Base => &NONE,
    };
    let changed_by_b =
        |path: &&Vec<u8>| committed_b.contains_key(*path) || pending_b.contains(*path);
    let from_a: Vec<_> = pending_a.iter().filter(changed_by_b).collect();
    let from_b = pending_b
        .iter()
        .filter(|path| committed_a.contains_key(*path));
    let holder = match other {
        Other::Branch(b) if from_a.is_empty() => b.name(),
        _ => a.name(),
    };
    let files: BTreeSet<_> = from_a.into_iter().chain(from_b).collect();
    if files.is_empty() {
        return Shared::Nothing;
    }
    Shared::Uncommitted(files.into_iter().collect(), holder)
}

/// Whether the collision on `path` is one side's with the base branch, carried here because the
/// other side already took the base branch in. The pair with the base branch tells it, so every
/// up-to-date branch does not repeat it.
pub(crate) fn belongs_to_base(a: &Branch, b: &Branch, path: &Vec<u8>) -> bool {
    let only_one = |one: &Branch, two: &Branch| {
        one.changes.by_branch.contains_key(path)
            && !two.changes.by_branch.contains_key(path)
            && one.changes.by_base.contains_key(path)
    };
    only_one(a, b) || only_one(b, a)
}

/// Live pairs before quiet ones, then the most files, then the newest commit.
pub(crate) fn order(pairs: &mut [ConflictPair]) {
    let newest = |pair: &ConflictPair| {
        if pair.b_is_base {
            pair.a.committed_at_ms
        } else {
            pair.a.committed_at_ms.max(pair.b.committed_at_ms)
        }
    };
    pairs.sort_by(|one, two| {
        let quiet = !one.quiet.is_empty();
        quiet
            .cmp(&!two.quiet.is_empty())
            .then(two.files.len().cmp(&one.files.len()))
            .then(newest(two).cmp(&newest(one)))
            .then(one.id.cmp(&two.id))
    });
}

/// The files a pair's uncommitted changes are counted among.
pub(crate) fn files_of_pair<'a>(
    shared: &[&'a Vec<u8>],
    files: &[&'a NamedFile],
) -> BTreeSet<&'a Vec<u8>> {
    shared
        .iter()
        .copied()
        .chain(files.iter().map(|file| &file.path))
        .collect()
}
