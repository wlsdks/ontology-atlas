//! What named commits changed in the code one document cites, so a person can judge whether the
//! document still says what that code does.

use std::path::Path;

use atlas_contract::{Budget, Halt, Late, wire};
use hardened_git::RepoPath;
use source_scan::{DATING_WINDOW_COMMITS, follow_moves};

use super::last_work::{ChangedCode, FinishedWork, Repository, Span, UnreadWork, told};
use super::picked_identity;
use crate::git::asked_commits::AskedCommits;
use crate::git::recheck::cited_code;
use crate::git::runner::hardened_repository;
use crate::vault::GrantedVault;

#[cfg(test)]
mod tests;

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
    vault: &GrantedVault,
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
    vault: &GrantedVault,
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
    let cited = with_later_names(&root, cited);
    let mut changes = Vec::new();
    for commit in commits.names() {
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

/// `cited`, and every name commits gave a file that left the path it is cited by: the list follows it
/// to where it stands, so what changed there is told too. Git that cannot say adds none.
fn with_later_names(root: &Path, mut cited: Vec<RepoPath>) -> Vec<RepoPath> {
    let is_gone = |path: &&RepoPath| !root.join(path.as_str()).exists();
    let gone: Vec<RepoPath> = cited.iter().filter(is_gone).cloned().collect();
    if gone.is_empty() {
        return cited;
    }
    let repository = hardened_repository(root);
    if let Ok(Some(head)) = repository.head()
        && let Ok(moves) = follow_moves(&repository, &head, &gone, DATING_WINDOW_COMMITS)
    {
        cited.extend(moves.into_values().flat_map(|moved| moved.later_names));
    }
    cited
}

/// A document cites a file, or a folder with everything in it.
fn is_cited(file: &ChangedCode, cited: &[RepoPath]) -> bool {
    cited.iter().any(|path| {
        let below = file.path.strip_prefix(path.as_str());
        below.is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
    })
}
