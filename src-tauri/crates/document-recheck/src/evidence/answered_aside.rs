//! The documents of one vault that were answered on the branch beside the default one, and that still
//! say on disk what they said then.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

use hardened_git::RepoPath;

use super::EvidencePlaces;
use super::folder_history::uncommitted_documents;
use crate::recheck::aside::{Answer, Answers, as_one_name, paths_differing};
use granted_vault::GrantedVault;

/// By path under the vault.
#[derive(Default)]
pub(crate) struct Answered(HashMap<String, Answer>);

impl Answered {
    /// `uncommitted` as [`uncommitted_documents`] gives it: where Git could not say, none is.
    pub(super) fn of(
        top: &Path,
        vault: &GrantedVault,
        answers: Answers,
        uncommitted: Option<&HashSet<String>>,
    ) -> Self {
        let places = EvidencePlaces::around(top.to_path_buf(), vault);
        let (Some(folder), Some(uncommitted)) = (places.vault, uncommitted) else {
            return Self::default();
        };
        let folder = RepoPath::new(&as_one_name(folder.as_str())).unwrap_or(folder);
        let edited: HashSet<_> = uncommitted.iter().map(|path| as_one_name(path)).collect();
        let in_vault = answers.into_iter().filter_map(|(path, answer)| {
            let path = RepoPath::new(&path)?;
            let below = folder.below(&path)?;
            (!edited.contains(below)).then(|| (below.to_string(), answer))
        });
        Self(in_vault.collect())
    }

    pub(crate) fn of_path(&self, path: &str) -> Option<&Answer> {
        self.0.get(&*as_one_name(path))
    }

    /// Those whose answer `is_wanted`, sorted.
    pub(crate) fn paths(&self, is_wanted: impl Fn(&Answer) -> bool) -> Vec<String> {
        let wanted = self.0.iter().filter(|(_, answer)| is_wanted(answer));
        let mut paths: Vec<_> = wanted.map(|(path, _)| path.clone()).collect();
        paths.sort_unstable();
        paths
    }
}

/// By the commit of an answer, the files that are not at `HEAD` as they were when it was given; the
/// documents answered beside it aside, which its commit marked. One run of Git each commit; one Git
/// cannot compare is not here.
pub(super) fn changed_since_answers(
    top: &Path,
    answers: &Answers,
) -> HashMap<String, Arc<HashSet<String>>> {
    let commits: HashSet<&str> = answers
        .values()
        .map(|answer| answer.commit.as_str())
        .collect();
    let since = commits.into_iter().filter_map(|commit| {
        let mut differing = paths_differing(top, commit, "HEAD")
            .inspect_err(|error| log::warn!("the code since {commit} could not be read: {error}"))
            .ok()?;
        differing.retain(|path| !answers.contains_key(&*as_one_name(path)));
        Some((commit.to_string(), Arc::new(differing)))
    });
    since.collect()
}

/// Those of `answers` that stand for `vault`; Git is asked only when there are any.
pub(crate) fn answered_in(
    top: &Path,
    vault: &GrantedVault,
    answers: Answers,
) -> Result<Answered, String> {
    if answers.is_empty() {
        return Ok(Answered::default());
    }
    let root = crate::repo::text_of(vault)?;
    let places = EvidencePlaces::around(top.to_path_buf(), vault);
    let uncommitted = uncommitted_documents(&places, root);
    Ok(Answered::of(top, vault, answers, uncommitted.as_ref()))
}
