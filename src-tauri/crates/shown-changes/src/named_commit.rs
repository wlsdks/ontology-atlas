//! A commit by its name, and a file or a document in one.

use std::path::Path;

use crate::classify::refused_by_git;
use atlas_contract::coded_error::coded;

use super::runner::run_git;

/// A commit this computer holds. An id that names a file or a folder is none: `git show` prints
/// such an object whole, whatever path it is asked for.
#[derive(Debug, Clone)]
pub struct NamedCommit {
    pub hash: String,
    /// `None` for a first commit, and for one whose parent a shallow clone left out.
    pub first_parent: Option<String>,
    pub is_merge: bool,
}

/// What `git stash` keeps beside the change itself.
pub(crate) struct StashParts {
    /// The commit that holds what was staged.
    pub(crate) index: String,
    untracked: Option<NamedCommit>,
}

impl NamedCommit {
    /// `parents` as `%P` gives them.
    pub fn new(hash: &str, parents: &str) -> Self {
        let mut parents = parents.split_whitespace().map(str::to_string);
        Self {
            hash: hash.to_string(),
            first_parent: parents.next(),
            is_merge: parents.next().is_some(),
        }
    }

    /// Of a stash made with its untracked files, the commit that holds those alone: `git stash` keeps
    /// them beside its change, as a third parent without a parent. `None` for any other commit.
    pub fn untracked_in_stash(&self, repo_root: &Path) -> Result<Option<Self>, String> {
        let parts = self.stash_parts(repo_root)?;
        Ok(parts.and_then(|parts| parts.untracked))
    }

    /// `None` for a commit that no stash is shaped like: its second parent stands on the first alone.
    /// A merge of one commit is such a one too, and its second parent holds what it does.
    pub(crate) fn stash_parts(&self, repo_root: &Path) -> Result<Option<StashParts>, String> {
        if !self.is_merge {
            return Ok(None);
        }
        let parents = format!("{}^@", self.hash);
        let args = ["log", "--no-walk=unsorted", "--format=%H%x00%P%x00%s"];
        let out = run_git(
            repo_root,
            &[&args[..], &["--end-of-options", &parents, "--"]].concat(),
        )?;
        if !out.success {
            return Err(refused_by_git(&out.stderr));
        }
        let rows: Vec<Vec<&str>> = out
            .stdout
            .lines()
            .map(|row| row.split('\0').collect())
            .collect();
        let (index, untracked) = match rows.as_slice() {
            [_, index] => (index, None),
            [_, index, untracked] => (index, Some(untracked)),
            _ => return Ok(None),
        };
        let [index, base, _] = index.as_slice() else {
            return Ok(None);
        };
        if Some(*base) != self.first_parent.as_deref() {
            return Ok(None);
        }
        let untracked = untracked.and_then(|untracked| match untracked.as_slice() {
            [hash, "", said] if said.starts_with("untracked files on ") => {
                Some(Self::new(hash, ""))
            }
            _ => None,
        });
        Ok(Some(StashParts {
            index: (*index).to_string(),
            untracked,
        }))
    }

    /// `name` is hexadecimal or `HEAD`: the caller checked it.
    pub fn read(repo_root: &Path, name: &str) -> Result<Self, String> {
        let commit = format!("{name}^{{commit}}");
        let args = ["log", "--no-walk", "--format=%H %P", "--end-of-options"];
        let out = run_git(repo_root, &[&args[..], &[&commit, "--"]].concat())?;
        match out.stdout.trim_end().split_once(' ') {
            Some((hash, parents)) if out.success => Ok(Self::new(hash, parents)),
            None if out.success => Ok(Self::new(out.stdout.trim_end(), "")),
            _ => Err(coded("restore-source-missing", "")),
        }
    }
}

/// Whether `commit` holds a plain file at `path`, not a link, a folder or another repository;
/// `None` when it holds nothing there.
pub fn is_file_at(repo_root: &Path, commit: &str, path: &str) -> Result<Option<bool>, String> {
    let list = ["ls-tree", "--full-tree", "-z", commit, "--", path];
    let listed = run_git(repo_root, &list)?;
    if !listed.success {
        return Err(refused_by_git(&listed.stderr));
    }
    Ok((!listed.stdout.is_empty()).then(|| listed.stdout.starts_with("100")))
}

/// Repository-relative as the screen holds it: forward slashes, no `..`, empty or
/// dot segments, and inside the vault pathspec. Anything else is refused.
pub fn vault_document_path(relative_path: &str, vault_spec: &str) -> Result<String, String> {
    let trimmed = relative_path.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Err(coded("restore-path-invalid", ""));
    }
    let mut parts = Vec::new();
    for segment in trimmed.split('/') {
        if segment.is_empty() || segment == "." || segment == ".." {
            return Err(coded("restore-path-invalid", ""));
        }
        parts.push(segment);
    }
    let normalized = parts.join("/");
    if !is_inside(&normalized, vault_spec) {
        return Err(coded("restore-path-invalid", ""));
    }
    Ok(normalized)
}

/// Whether a repository-relative name lies in the folder `vault_spec` names.
pub fn is_inside(path: &str, vault_spec: &str) -> bool {
    vault_spec == "."
        || path
            .strip_prefix(vault_spec)
            .is_some_and(|rest| rest.starts_with('/'))
}
