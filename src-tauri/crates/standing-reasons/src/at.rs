//! A repository as one commit holds it.

use std::collections::HashSet;

use hardened_git::{CommitId, GitReadError, Repository};

#[derive(Debug, Clone)]
pub struct At {
    pub(crate) repository: Repository,
    pub(crate) commit: CommitId,
    /// Where a shallow clone cuts the history. Git names such a commit for every line that is older than it, so
    /// what it says is the reason of none of them.
    cut: HashSet<CommitId>,
}

impl At {
    pub fn of(repository: Repository, commit: CommitId) -> Result<Self, GitReadError> {
        repository.can_tell_writers()?;
        Ok(Self {
            cut: repository.shallow_commits()?,
            repository,
            commit,
        })
    }

    pub fn commit(&self) -> &CommitId {
        &self.commit
    }

    pub fn cut(&self) -> &HashSet<CommitId> {
        &self.cut
    }

    pub(crate) fn is_cut(&self, commit: &CommitId) -> bool {
        self.cut.contains(commit)
    }
}
