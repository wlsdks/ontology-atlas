//! What named commits changed in the code one document cites, so a person can judge whether the
//! document still says what that code does.

use std::path::Path;

use atlas_contract::{Budget, Definite, Halt, Late, PageType, WireInput, wire};
use hardened_git::RepoPath;
use serde::Deserialize;

use super::last_work::{ChangedCode, FinishedWork, Repository, Span, UnreadWork, told};
use super::{picked_identity, valid_hash};
use crate::git::recheck::cited_code;

#[cfg(test)]
mod tests;

/// Commits one read tells of.
const MOST_COMMITS: usize = 12;

/// Commits asked about together, each by its full name, so none reads as an option or a range.
#[derive(Debug, Deserialize, PageType)]
#[serde(try_from = "Vec<String>")]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub(crate) struct AskedCommits(Vec<String>);

impl TryFrom<Vec<String>> for AskedCommits {
    type Error = String;

    fn try_from(names: Vec<String>) -> Result<Self, Self::Error> {
        if names.len() > MOST_COMMITS {
            return Err(format!("more than {MOST_COMMITS} commits"));
        }
        if !names.iter().all(|name| valid_hash(name)) {
            return Err("not a full commit name".into());
        }
        Ok(Self(names))
    }
}

impl WireInput for AskedCommits {}
impl Definite for AskedCommits {}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum EvidenceChanges {
    /// Each commit with the cited files it changed, in the order asked; one that changed none is
    /// left out.
    Found {
        changes: Vec<FinishedWork>,
    },
    Unread {
        why: UnreadWork,
    },
}

/// `document` is a path of the vault, `source` the connected folder its code is in, or `None` for
/// the repository around the vault.
pub(crate) fn evidence_changes_of(
    vault: &Path,
    document: &str,
    source: Option<&str>,
    commits: &AskedCommits,
    budget: &Budget,
) -> Result<EvidenceChanges, Late> {
    match read(vault, document, source, commits, budget) {
        Ok(changes) => Ok(EvidenceChanges::Found { changes }),
        Err(Halt::Refused(why)) => Ok(EvidenceChanges::Unread { why }),
        Err(Halt::Late) => Err(Late),
    }
}

fn read(
    vault: &Path,
    document: &str,
    source: Option<&str>,
    commits: &AskedCommits,
    budget: &Budget,
) -> Result<Vec<FinishedWork>, Halt<UnreadWork>> {
    let unreadable = || Halt::Refused(UnreadWork::Unreadable);
    let (root, cited) = cited_code(&vault.to_string_lossy(), document, source)
        .map_err(|_| unreadable())?
        .ok_or(Halt::Refused(UnreadWork::CodeUnreached))?;
    let cited: Vec<RepoPath> = cited
        .iter()
        .filter_map(|path| RepoPath::new(path))
        .collect();
    let mut changes = Vec::new();
    for commit in &commits.0 {
        let identity = picked_identity(&root.to_string_lossy())
            .map_err(|refusal| Halt::Refused(UnreadWork::from(&refusal)))?;
        let repository = Repository {
            root: &identity.root,
            budget,
        };
        let named = repository.commits(&["--no-walk", commit])?.pop();
        let named = named.ok_or_else(unreadable)?;
        repository.refuse_cut(named.parent.as_deref())?;
        let mut files = repository.changed_files(named.parent.as_deref(), commit)?;
        files.retain(|file| is_cited(file, &cited));
        if files.is_empty() {
            continue;
        }
        let span = Span {
            base: named.parent,
            tip: commit.clone(),
            branch: None,
            commits_ahead: None,
        };
        let asked = format!("evidence\0{document}");
        changes.push(told(identity, span, named.commit, files, 0, &asked)?);
    }
    Ok(changes)
}

/// A document cites a file, or a folder with everything in it.
fn is_cited(file: &ChangedCode, cited: &[RepoPath]) -> bool {
    cited.iter().any(|path| {
        let below = file.path.strip_prefix(path.as_str());
        below.is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
    })
}
