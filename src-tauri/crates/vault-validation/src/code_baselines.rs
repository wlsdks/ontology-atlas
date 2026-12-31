//! A map in one repository and its code in another share no commit, so a document's own commit names
//! nothing in the code's history. Its cited files are compared from the commit the code's branch
//! stood at when the document was written.

use std::collections::HashMap;

use answer_format::iso_time::parse_iso;
use hardened_git::{CommitId, GitReadError, Repository};

use crate::evidence_verdict::PathChange;

/// Commits of the code's branch looked through: about 1.3 MB of `git log`, years of merges.
const MAX_BRANCH_COMMITS: usize = 20_000;

/// By the commit that dates a document, the commit of the code's repository it is compared from.
#[derive(Debug, Clone, Default)]
pub struct CodeBaselines(HashMap<String, String>);

impl CodeBaselines {
    /// One walk of the branch that ends at `from` in the code's `repository`, and
    /// O(documents × log commits). A document older than that branch has no baseline.
    pub fn read<'a>(
        repository: &Repository,
        from: &CommitId,
        documents: impl IntoIterator<Item = &'a PathChange>,
    ) -> Result<Self, GitReadError> {
        let mut written: HashMap<&str, i64> = HashMap::new();
        for document in documents {
            let written_at = document.last_changed_at.as_deref().and_then(parse_iso);
            if let (Some(commit), Some(at)) = (document.last_commit.as_deref(), written_at) {
                // Documents checked at one commit came to this branch at different times.
                let first = written.entry(commit).or_insert(at);
                *first = at.min(*first);
            }
        }
        if written.is_empty() {
            return Ok(Self::default());
        }
        let mut earliest = i64::MAX;
        // Newest first; the earliest time so far never rises, also where a clock went back.
        let stood_at: Vec<(CommitId, i64)> = repository
            .branch_commits(from, MAX_BRANCH_COMMITS)?
            .into_iter()
            .filter_map(|(commit, committed_at)| {
                earliest = earliest.min(parse_iso(&committed_at)?);
                Some((commit, earliest))
            })
            .collect();
        let baselines = written.into_iter().filter_map(|(document, written_at)| {
            let at = stood_at.partition_point(|(_, committed_at)| *committed_at > written_at);
            let (commit, _) = stood_at.get(at)?;
            Some((document.to_string(), commit.as_str().to_string()))
        });
        Ok(Self(baselines.collect()))
    }

    pub fn of(&self, document_commit: &str) -> Option<&str> {
        self.0.get(document_commit).map(String::as_str)
    }
}
