use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};

use confined_files::{FileStamp, ScanRoots, SourceRoot, now_nanoseconds};
use hardened_git::{GitReadError, GitRunError, RepoPath};
use serde::{Deserialize, Serialize};
use source_scan::{
    DATING_WINDOW_COMMITS, Dating, DatingCommit, WantedPath, date_paths, place_folder,
};

pub(crate) mod folder_history;
pub(crate) mod text;

use super::kept_dates::{KeptDates, Walk};
use super::repo::require_repo_root;
use super::runner::{hardened_repository, validate_vault_dir};
use crate::coded_error::coded;

#[cfg(test)]
mod tests;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PathLastChange {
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
pub(crate) const MAX_EVIDENCE_PATHS: usize = source_scan::MAX_DATED_PATHS;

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

/// One `lstat` a part, as `stamp_change` in `vault/watch.rs` looks at a changed path.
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
    /// Under the vault grant, as every Git command of the page.
    fn of(vault_path: &str) -> Result<Self, String> {
        let vault_dir = validate_vault_dir(vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let vault = place_folder(&repo_root, &vault_dir)
            .ok()
            .map(|placed| placed.path);
        Ok(Self { repo_root, vault })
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

/// Date vault-relative documents and repository-relative paths under the vault grant. A document
/// of a vault Git cannot name (a line break or a name that is not text) gets no row, as a name Git
/// cannot be asked about gets none.
#[tauri::command(async)]
pub fn git_paths_last_change(
    vault_path: String,
    repo_paths: Vec<String>,
    vault_paths: Vec<String>,
) -> Result<Vec<PathLastChange>, String> {
    let places = EvidencePlaces::of(&vault_path)?;
    let mut asked: HashSet<&str> = HashSet::new();
    // Documents first: the cap is shared, and implementation paths must not starve
    // concept documents.
    let wanted: Vec<WantedPath> = vault_paths
        .iter()
        .filter_map(|raw| Some((raw, places.document(raw)?)))
        .chain(
            repo_paths
                .iter()
                .filter_map(|raw| Some((raw, EvidencePlaces::code(raw)?))),
        )
        .filter(|(raw, _)| asked.insert(raw))
        .map(|(_, path)| path)
        .take(MAX_EVIDENCE_PATHS)
        .collect();
    if wanted.is_empty() {
        return Ok(Vec::new());
    }

    let last = last_changes(&places.repo_root, &wanted)?;

    Ok(wanted
        .iter()
        .zip(last)
        .map(|(path, dated)| places.last_change(path, dated.as_ref()))
        .collect())
}

/// Paths one [`git_dates_since`] looks at, in the order asked; the rest get no row.
const MAX_ASKED_PATHS: usize = super::kept_dates::MAX_KEPT_PATHS;

/// A cited code file the page holds a row for, and the stamp that row came with.
#[derive(Debug, Deserialize)]
pub struct SeenPath {
    path: String,
    stamp: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatedRow {
    #[serde(flatten)]
    change: PathLastChange,
    /// A concept document, not a cited path: one name can be both, with two dates.
    document: bool,
    /// For a cited path, what its version on disk is. `None` when it was written within two
    /// seconds, so nothing compared with it now may be kept.
    stamp: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatesSince {
    /// Sent back with the next ask; `None` when these rows may not be kept.
    history: Option<String>,
    /// History is not the one the page named, or moved while it was read: there are no rows, and
    /// everything the page holds must be asked again.
    reset: bool,
    rows: Vec<DatedRow>,
}

/// The dates of `vault_paths` and `repo_paths`, read from Git only for paths not yet dated under
/// the present history, and the rows of `seen_repo_paths` whose file on disk is another one now.
#[tauri::command(async)]
pub fn git_dates_since(
    kept: tauri::State<'_, KeptDates>,
    vault_path: String,
    history: Option<String>,
    vault_paths: Vec<String>,
    repo_paths: Vec<String>,
    seen_repo_paths: Vec<SeenPath>,
) -> Result<DatesSince, String> {
    let asked = DatesAsked {
        vault_path,
        history,
        vault_paths,
        repo_paths,
        seen_repo_paths,
    };
    dates_since(&kept, &asked, &|repository, from, wanted| {
        date_paths(repository, Some(from), wanted, DATING_WINDOW_COMMITS)
    })
}

struct DatesAsked {
    vault_path: String,
    history: Option<String>,
    vault_paths: Vec<String>,
    repo_paths: Vec<String>,
    seen_repo_paths: Vec<SeenPath>,
}

fn dates_since(kept: &KeptDates, asked: &DatesAsked, walk: Walk<'_>) -> Result<DatesSince, String> {
    let places = EvidencePlaces::of(&asked.vault_path)?;
    let disk = WorkingFiles::of(&places.repo_root, kept);
    let seen = asked.seen_repo_paths.iter().take(MAX_ASKED_PATHS);
    let written_since = seen.filter_map(|seen| {
        let path = EvidencePlaces::code(&seen.path)?;
        let now = disk.stamp(&path.resolved);
        (now.is_none() || now != seen.stamp).then_some(path)
    });
    let mut named: HashSet<(String, bool)> = HashSet::new();
    let wanted: Vec<WantedPath> = asked
        .vault_paths
        .iter()
        .filter_map(|raw| places.document(raw))
        .chain(
            asked
                .repo_paths
                .iter()
                .filter_map(|raw| EvidencePlaces::code(raw)),
        )
        .chain(written_since)
        .take(MAX_ASKED_PATHS)
        .filter(|path| named.insert((path.key.clone(), is_document(path))))
        .collect();

    let under = kept
        .dates_under(
            &hardened_repository(&places.repo_root),
            asked.history.as_deref(),
            &wanted,
            walk,
        )
        .map_err(|error| coded("git-not-runnable", error))?;
    let Some(under) = under else {
        return Ok(DatesSince {
            history: None,
            reset: true,
            rows: Vec::new(),
        });
    };
    let rows = wanted
        .iter()
        .zip(&under.dates)
        .map(|(path, dated)| {
            let document = is_document(path);
            DatedRow {
                // Stamped before the file is looked at: a write in between gives another stamp.
                stamp: (!document).then(|| disk.stamp(&path.resolved)).flatten(),
                change: places.last_change(path, dated.as_deref()),
                document,
            }
        })
        .collect();
    Ok(DatesSince {
        history: under.history,
        reset: false,
        rows,
    })
}

fn is_document(path: &WantedPath) -> bool {
    path.dating == Dating::FirstCommitWithPresentBytes
}

/// The cited files as they are on disk, told apart by stamp and never opened.
struct WorkingFiles<'a> {
    repo_root: &'a Path,
    files: Option<SourceRoot>,
    kept: &'a KeptDates,
}

impl<'a> WorkingFiles<'a> {
    fn of(repo_root: &'a Path, kept: &'a KeptDates) -> Self {
        let files = ScanRoots::new(repo_root.to_path_buf(), repo_root.to_path_buf())
            .ok()
            .and_then(|roots| roots.allow(repo_root, "repository").ok());
        Self {
            repo_root,
            files,
            kept,
        }
    }

    /// `gone`, `folder` and `link` are whole answers; a file's stamp is opaque, and `None` until the file is
    /// two seconds old, because an equal stamp would prove nothing before that.
    fn stamp(&self, path: &RepoPath) -> Option<String> {
        self.stamp_at(path, now_nanoseconds())
    }

    /// Of a regular file, under the same two seconds.
    fn file_stamp_at(&self, path: &RepoPath, taken_at: i128) -> Option<FileStamp> {
        let parts: Vec<&str> = path.as_str().split('/').collect();
        self.files
            .as_ref()?
            .repository_file_stamp(&parts)
            .filter(|stamp| stamp.is_settled_at(taken_at))
    }

    fn stamp_at(&self, path: &RepoPath, taken_at: i128) -> Option<String> {
        match entry_at(self.repo_root, path) {
            RepoEntry::File => self
                .file_stamp_at(path, taken_at)
                .map(|stamp| self.kept.opaque_stamp(stamp)),
            RepoEntry::Folder => Some("folder".to_string()),
            RepoEntry::Gone => Some("gone".to_string()),
            RepoEntry::Link => Some("link".to_string()),
            RepoEntry::Unread => None,
        }
    }
}

/// The dating commit of each wanted path, in the order asked. A branch with no commit has no
/// history, and a `git log` that cannot finish dates nothing; only a `git` that cannot start
/// is an error.
fn last_changes(
    repo_root: &Path,
    wanted: &[WantedPath],
) -> Result<Vec<Option<DatingCommit>>, String> {
    let repository = hardened_repository(repo_root);
    let undated = || vec![None; wanted.len()];
    let head = match repository.head() {
        Ok(Some(head)) => head,
        Ok(None) => return Ok(undated()),
        Err(error) => return unreadable(error, undated),
    };
    match date_paths(&repository, Some(&head), wanted, DATING_WINDOW_COMMITS) {
        Ok(dated) => Ok(dated),
        Err(error) => unreadable(error, undated),
    }
}

fn unreadable<T>(error: GitReadError, undated: impl FnOnce() -> T) -> Result<T, String> {
    match error {
        GitReadError::Run(GitRunError::Spawn(cause)) => Err(coded("git-not-runnable", cause)),
        _ => Ok(undated()),
    }
}
