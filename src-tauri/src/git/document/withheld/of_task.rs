//! Whether the text one file of a started task has now came from a secret file since a commit. A
//! [`GuardedChange`] is of commits or of what no commit holds; a task is both, one after the other.
//! No filter runs, the person's own neither, so the disk is compared as it stands.

use std::collections::BTreeSet;
use std::path::Path;
use std::time::Instant;

use hardened_git::CommitId;

use super::super::super::repo::read_head;
use super::super::super::runner::hardened_repository;
use super::raw_diff::{Change, DiffedFile, RENAMES_OVER, TEXTS_GONE, moved_names, read_changes};
use super::{GuardedChange, LOG_OF_FILES, is_secret_name, without_carriage_returns};

pub(crate) struct TextOfTask<'a> {
    pub(crate) worktree: &'a Path,
    pub(crate) since: &'a str,
    /// The name it has and the one it had.
    pub(crate) names: &'a [&'a str],
    /// `None` for a file that is gone.
    pub(crate) text: Option<&'a [u8]>,
    /// The options of `git` that keep every filter from starting.
    pub(crate) filters_off: &'a [String],
    /// No run starts later.
    pub(crate) until: Instant,
}

impl TextOfTask<'_> {
    /// `None` when Git could not tell, or not in time.
    pub(crate) fn came_from_secret(&self) -> Option<bool> {
        let root = self.worktree;
        let head = read_head(root).ok()??;
        let range = format!("{}..{head}", self.since);
        let commits = GuardedChange::between(root, self.since, &head, &range).ok()?;
        if commits.is_unpaired {
            return None;
        }
        let mut secret = commits.withheld;
        if self.is_one_of(&secret) {
            return Some(true);
        }
        // A file staged under a secret name and moved since is in no commit: only the index and the
        // disk differ over it.
        let staged = self.changes(&["diff", "--cached"], &RENAMES_OVER, &[&head])?;
        let unstaged = self.changes(&["diff"], &RENAMES_OVER, &[])?;
        let uncommitted = self.changes(&["diff"], &RENAMES_OVER, &[&head])?;
        for change in [&staged, &unstaged, &uncommitted] {
            let files = change.iter().flat_map(|change| &change.files);
            let files: Vec<DiffedFile> = files.cloned().collect();
            secret.extend(moved_names(&files, &secret));
        }
        if self.is_one_of(&secret) {
            return Some(true);
        }
        let Some(text) = self.text.filter(|text| !text.is_empty()) else {
            return Some(false);
        };
        let of_commits = self.changes(&LOG_OF_FILES, &TEXTS_GONE, &[&range])?;
        let gone: BTreeSet<&str> = [&staged, &unstaged, &uncommitted, &of_commits]
            .into_iter()
            .flatten()
            .flat_map(|change| &change.files)
            .filter(|file| {
                let mut left = file.name_left().into_iter();
                left.any(|name| secret.contains(name) || is_secret_name(name))
            })
            .map(|file| file.old_id.as_str())
            .collect();
        self.is_text_of(&gone, text)
    }

    fn is_one_of(&self, names: &BTreeSet<String>) -> bool {
        self.names.iter().any(|name| names.contains(*name))
    }

    fn changes(&self, args: &[&str], options: &[&str], ends: &[&str]) -> Option<Vec<Change>> {
        if Instant::now() >= self.until {
            return None;
        }
        let filters_off: Vec<&str> = self.filters_off.iter().map(String::as_str).collect();
        let args = [&filters_off, args, options].concat();
        read_changes(self.worktree, &args, ends, &[]).ok()
    }

    /// Whether `text` is one of the texts `gone`, but for carriage returns.
    fn is_text_of(&self, gone: &BTreeSet<&str>, text: &[u8]) -> Option<bool> {
        if gone.is_empty() {
            return Some(false);
        }
        let ids: Option<Vec<CommitId>> = gone.iter().map(|id| CommitId::new(id)).collect();
        let texts = hardened_repository(self.worktree).blobs_by_id(&ids?).ok()?;
        let text = without_carriage_returns(text.to_vec());
        let mut is_one = false;
        for secret in texts {
            is_one |= without_carriage_returns(secret?) == text;
        }
        Some(is_one)
    }
}
