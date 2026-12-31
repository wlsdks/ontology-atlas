//! The documents of one vault that were answered on the branch beside the default one, and that still
//! say on disk what they said then.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;

use hardened_git::RepoPath;

use super::EvidencePlaces;
use super::folder_history::uncommitted_documents;
use crate::recheck::aside::{Answer, Answers, as_one_name};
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

    pub(crate) fn paths(&self) -> impl Iterator<Item = &String> {
        self.0.keys()
    }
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

/// Those of `paths` that lie in `vault`, as they are named there.
pub(crate) fn below_vault(
    top: &Path,
    vault: &GrantedVault,
    paths: &BTreeSet<String>,
) -> Vec<String> {
    let folder = EvidencePlaces::around(top.to_path_buf(), vault).vault;
    let folder = folder.and_then(|folder| RepoPath::new(&as_one_name(folder.as_str())));
    let below = |path: &String| {
        let path = RepoPath::new(path)?;
        Some(folder.as_ref()?.below(&path)?.to_string())
    };
    paths.iter().filter_map(below).collect()
}
