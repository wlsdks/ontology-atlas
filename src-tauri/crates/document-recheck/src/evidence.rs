use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};

use confined_files::{FileStamp, ScanRoots, SourceRoot};
use hardened_git::{GitReadError, GitRunError, RepoPath, Repository};
use source_scan::{
    DATING_WINDOW_COMMITS, Dating, DatingCommit, WantedPath, date_paths, place_folder,
};

pub(super) mod answered_aside;
pub(super) mod checked_code;
pub(super) mod folder_history;
pub(super) mod text;

use self::answered_aside::answered_in;
use super::recheck::aside::answers_here;
use super::repo::{find_repo_root_or_refusal, require_repo_root};
use super::runner::hardened_repository;
use atlas_contract::{Budget, coded_error::coded};
use granted_vault::{BoundSource, GrantedVault};

#[cfg(test)]
mod tests;

#[derive(Debug)]
struct PathLastChange {
    path: String,
    /// A moved file or folder reads `false`.
    exists: bool,
    /// A folder's change time is weaker evidence than a file's.
    is_dir: bool,
    /// `None` when uncommitted or older than the window.
    last_changed_at: Option<String>,
    /// Hash of that commit: a concept document's is where its cited files are re-read.
    last_commit: Option<String>,
}

/// One walk over the history dates every wanted path, not one process per concept.
pub(super) const MAX_EVIDENCE_PATHS: usize = source_scan::MAX_DATED_PATHS;

/// What a path below the repository is, learned without following a link.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RepoEntry {
    /// Anything that is neither a folder nor a link.
    File,
    Folder,
    Gone,
    /// A link, or a path through one. Where it leads may be outside the repository, so it is not
    /// looked at and not called gone, as the MCP server's `change_of` answers.
    Link,
    /// The system refused, or a part is no plain name (a drive, on Windows).
    Unread,
}

/// One `lstat` a part, as `stamp_change` in `granted-vault/src/watch.rs` looks at a changed path.
fn entry_at(repo_root: &Path, path: &RepoPath) -> RepoEntry {
    let mut current = repo_root.to_path_buf();
    let mut found = RepoEntry::Folder;
    for part in path.as_str().split('/').map(Path::new) {
        if found != RepoEntry::Folder {
            return RepoEntry::Gone;
        }
        let plain = |part| matches!(part, Component::Normal(_) | Component::CurDir);
        if !part.components().all(plain) {
            return RepoEntry::Unread;
        }
        current.push(part);
        found = match fs::symlink_metadata(&current).map(|facts| facts.file_type()) {
            Ok(kind) if kind.is_symlink() => return RepoEntry::Link,
            Ok(kind) if kind.is_dir() => RepoEntry::Folder,
            Ok(_) => RepoEntry::File,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return RepoEntry::Gone,
            Err(_) => return RepoEntry::Unread,
        };
    }
    found
}

/// Where the paths of a page stand: the repository, and the vault's place in it.
struct EvidencePlaces {
    repo_root: PathBuf,
    /// `None` for a vault Git cannot name; never the repository's top in its place.
    vault: Option<RepoPath>,
}

impl EvidencePlaces {
    /// Under the vault grant, as every Git read of the page.
    fn of(vault_path: &str) -> Result<Self, String> {
        let vault_dir = GrantedVault::named_or_code(vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        Ok(Self::around(repo_root, &vault_dir))
    }

    fn around(repo_root: PathBuf, vault_dir: &Path) -> Self {
        let vault = place_folder(&repo_root, vault_dir)
            .ok()
            .map(|placed| placed.path);
        Self { repo_root, vault }
    }

    /// A name is checked as written, then placed under the vault, so the vault's own spelling
    /// decides nothing about whether a name is acceptable.
    fn document(&self, raw: &str) -> Option<WantedPath> {
        let named = RepoPath::new(raw)?;
        Some(WantedPath {
            key: raw.to_string(),
            resolved: self.vault.as_ref()?.join(&named),
            dating: Dating::FirstCommitWithPresentBytes,
        })
    }

    fn code(raw: &str) -> Option<WantedPath> {
        Some(WantedPath {
            key: raw.to_string(),
            resolved: RepoPath::new(raw)?,
            dating: Dating::NewestCommit,
        })
    }

    /// One row for each path asked, up to the cap.
    fn changes(
        &self,
        mut wanted: Vec<WantedPath>,
        budget: Budget,
    ) -> Result<Vec<PathLastChange>, String> {
        let mut asked = HashSet::new();
        wanted.retain(|path| asked.insert(path.key.clone()));
        wanted.truncate(MAX_EVIDENCE_PATHS);
        if wanted.is_empty() {
            return Ok(Vec::new());
        }
        let repository =
            hardened_repository(&self.repo_root).stopping_when(move || budget.left().is_err());
        let last = last_changes(&repository, &wanted)?;
        let rows = wanted.iter().zip(last);
        Ok(rows
            .map(|(path, dated)| self.last_change(path, dated.as_ref()))
            .collect())
    }

    fn last_change(&self, path: &WantedPath, dated: Option<&DatingCommit>) -> PathLastChange {
        let entry = entry_at(&self.repo_root, &path.resolved);
        PathLastChange {
            path: path.key.clone(),
            exists: matches!(entry, RepoEntry::File | RepoEntry::Folder | RepoEntry::Link),
            is_dir: entry == RepoEntry::Folder,
            last_changed_at: dated.map(|commit| commit.committed_at.clone()),
            last_commit: dated.map(|commit| commit.commit.as_str().to_string()),
        }
    }
}

/// The commit that last changed a file, and when.
pub struct LastChange {
    pub at: String,
    pub commit: Option<String>,
}

/// When each note of the granted vault the page names last changed, by its path in the vault, or was
/// answered aside since ([`answered_aside`]).
/// `None` says that the vault is in no repository; one Git refuses is an error, as is a history that
/// takes longer than `budget`: its Git is ended then.
pub fn note_dates(
    vault_path: &str,
    notes: &[String],
    budget: &Budget,
) -> Result<Option<HashMap<String, LastChange>>, String> {
    let vault_dir = GrantedVault::named_or_code(vault_path)?;
    let Some(repo_root) = find_repo_root_or_refusal(&vault_dir)? else {
        return Ok(None);
    };
    let answers = answers_here(&repo_root);
    let answered = answered_in(&repo_root, &vault_dir, answers)?;
    budget.left().map_err(|_| "git-read-timeout")?;
    let mut rows = note_changes(
        &EvidencePlaces::around(repo_root, &vault_dir),
        notes,
        *budget,
    )?;
    for row in &mut rows {
        if let Some(answer) = answered.of_path(&row.path) {
            row.last_changed_at = Some(answer.committed_at.clone());
            row.last_commit = Some(answer.commit.clone());
        }
    }
    Ok(Some(dates_of(rows)))
}

/// [`note_dates`] for the files of a connected code folder, under the grant of that folder.
pub fn code_dates(
    connected: &BoundSource,
    files: &[String],
    budget: &Budget,
) -> Result<Option<HashMap<String, LastChange>>, String> {
    let folder = connected.granted()?.into_path();
    match find_repo_root_or_refusal(&folder)? {
        Some(top) if top == folder => code_changes(top, files, *budget).map(dates_of).map(Some),
        _ => Ok(None),
    }
}

fn dates_of(rows: Vec<PathLastChange>) -> HashMap<String, LastChange> {
    let dated = |row: PathLastChange| {
        let commit = row.last_commit;
        row.last_changed_at
            .map(|at| (row.path, LastChange { at, commit }))
    };
    rows.into_iter().filter_map(dated).collect()
}

/// A note of a vault Git cannot name (a line break or a name that is not text) gets no row, as a
/// name Git cannot be asked about gets none.
fn note_changes(
    places: &EvidencePlaces,
    notes: &[String],
    budget: Budget,
) -> Result<Vec<PathLastChange>, String> {
    let wanted = notes.iter().filter_map(|raw| places.document(raw));
    places.changes(wanted.collect(), budget)
}

fn code_changes(
    repo_root: PathBuf,
    files: &[String],
    budget: Budget,
) -> Result<Vec<PathLastChange>, String> {
    let places = EvidencePlaces {
        repo_root,
        vault: None,
    };
    let wanted = files.iter().filter_map(|raw| EvidencePlaces::code(raw));
    places.changes(wanted.collect(), budget)
}

/// Paths one read of a folder looks at, in the order asked; the rest stay undated.
const MAX_ASKED_PATHS: usize = super::kept_dates::MAX_KEPT_PATHS;

fn is_document(path: &WantedPath) -> bool {
    path.dating == Dating::FirstCommitWithPresentBytes
}

/// The cited files as they are on disk, told apart by stamp and never opened.
struct WorkingFiles(Option<SourceRoot>);

impl WorkingFiles {
    fn of(repo_root: &Path) -> Self {
        Self(
            ScanRoots::new(repo_root.to_path_buf(), repo_root.to_path_buf())
                .ok()
                .and_then(|roots| roots.allow(repo_root, "repository").ok()),
        )
    }

    /// `None` for anything but a regular file, and until the file is two seconds old at `taken_at`,
    /// because an equal stamp would prove nothing before that.
    fn stamp_at(&self, path: &RepoPath, taken_at: i128) -> Option<FileStamp> {
        let parts: Vec<&str> = path.as_str().split('/').collect();
        self.0
            .as_ref()?
            .repository_file_stamp(&parts)
            .filter(|stamp| stamp.is_settled_at(taken_at))
    }
}

/// The dating commit of each wanted path, in the order asked. A branch with no commit has no
/// history; a Git that did not answer is an error, never "nothing changed".
fn last_changes(
    repository: &Repository,
    wanted: &[WantedPath],
) -> Result<Vec<Option<DatingCommit>>, String> {
    let Some(head) = repository.head().map_err(unread)? else {
        return Ok(vec![None; wanted.len()]);
    };
    date_paths(repository, Some(&head), wanted, DATING_WINDOW_COMMITS).map_err(unread)
}

fn unread(error: GitReadError) -> String {
    match error {
        GitReadError::Run(GitRunError::Spawn(cause)) => coded("git-not-runnable", cause),
        error => coded("git-command-failed", error),
    }
}
