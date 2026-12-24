//! What named commits changed in the code one document cites, so a person can judge whether the
//! document still says what that code does.

use atlas_contract::{Budget, Halt, Late, wire};
use hardened_git::RepoPath;

use super::last_work::{ChangedCode, FinishedWork, Repository, Span, UnreadWork, told};
use super::picked_identity;
use crate::git::asked_commits::AskedCommits;
use crate::git::recheck::cited_code;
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
            tip: commit.to_string(),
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
