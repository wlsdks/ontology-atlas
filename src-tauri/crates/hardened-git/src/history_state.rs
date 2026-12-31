//! What decides the answer of a read of history. Two equal states mean `git log` over any paths
//! answers the same: the commit `HEAD` names, the commits a shallow clone cuts off, the grafts and
//! the replacement refs that rewrite what a commit's parents are. A new commit, a fetch that
//! deepens a shallow clone and a replacement ref each change it; a change in the working tree
//! does not, because history never reads the working tree.

use std::collections::HashSet;
use std::path::Path;

use crate::direct_read::read_whole;
use crate::named_programs::ReadRepository;
use crate::pre_read::Place;
use crate::repository::{CommitId, GitReadError, Repository};
use crate::runner::GitRunError;
use crate::text_files::TEXT_LIMIT;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct HistoryState {
    head: CommitId,
    shallow: Vec<u8>,
    grafts: Vec<u8>,
    replaced: String,
}

/// The bytes of a file of the repository's own folder, none when it is missing.
fn whole_file(path: &Path) -> Result<Vec<u8>, GitReadError> {
    read_whole(path, TEXT_LIMIT).ok_or_else(|| GitReadError::Failed {
        subcommand: "rev-parse".to_string(),
        message: format!("{} could not be read", path.display()),
    })
}

impl HistoryState {
    /// A state read before and written down: its commit and [`Self::rewritten_parents`].
    pub fn new(head: CommitId, shallow: Vec<u8>, grafts: Vec<u8>, replaced: String) -> Self {
        Self {
            head,
            shallow,
            grafts,
            replaced,
        }
    }

    /// What decides beside the commits themselves what a commit's parents are: the cuts of a shallow
    /// clone, the grafts and the replacement refs.
    pub fn rewritten_parents(&self) -> (&[u8], &[u8], &str) {
        (&self.shallow, &self.grafts, &self.replaced)
    }

    /// The commit `HEAD` named, where a walk whose answer is kept under this state starts.
    pub fn head(&self) -> &CommitId {
        &self.head
    }

    /// Whether the two differ in the commit `HEAD` named and in nothing else, so that a commit both
    /// can read has the same parents in both.
    pub fn differs_by_head_alone(&self, other: &Self) -> bool {
        self.head != other.head && self.rewritten_parents() == other.rewritten_parents()
    }
}

impl Repository {
    /// The state of the history this repository can read, from two runs and two small files.
    /// Before the first commit `HEAD` names nothing and the answer is an error: no history was
    /// read, so none may be kept.
    pub fn history_state(&self) -> Result<HistoryState, GitReadError> {
        let located = self.succeeded_read(&[
            "rev-parse",
            "HEAD",
            "--git-path",
            "shallow",
            "--git-path",
            "info/grafts",
        ])?;
        let text = located.stdout_text();
        let mut lines = text.trim_end_matches('\n').split('\n');
        let (Some(head), Some(shallow), Some(grafts), None) =
            (lines.next(), lines.next(), lines.next(), lines.next())
        else {
            return Err(GitReadError::Failed {
                subcommand: "rev-parse".to_string(),
                message: "the history files are not three lines".to_string(),
            });
        };
        let head = CommitId::new(head).ok_or_else(|| GitReadError::Failed {
            subcommand: "rev-parse".to_string(),
            message: "HEAD is not a commit id".to_string(),
        })?;
        let replaced = self
            .succeeded_read(&[
                "for-each-ref",
                "--format=%(refname) %(objectname)",
                "refs/replace",
            ])?
            .stdout_text();
        Ok(HistoryState {
            head,
            shallow: whole_file(&self.folder().join(shallow))?,
            grafts: whole_file(&self.folder().join(grafts))?,
            replaced,
        })
    }

    /// The commits a shallow clone cuts the history at; none in a whole one. `git log` shows such a
    /// commit as if it had added every file it holds, so it says what a file was then and not when
    /// the file became that.
    pub fn shallow_commits(&self) -> Result<HashSet<CommitId>, GitReadError> {
        let environment = self.starting_environment();
        let place = Place::Around(self.folder().to_path_buf());
        let file = ReadRepository::at(&place, &environment)
            .and_then(|read| {
                read.files
                    .map(|files| files.shallow_file(&place, &environment))
                    .transpose()
            })
            .map_err(GitRunError::from)?;
        let Some(file) = file else {
            return Ok(HashSet::new());
        };
        Ok(String::from_utf8_lossy(&whole_file(&file)?)
            .lines()
            .filter_map(CommitId::new)
            .collect())
    }
}
