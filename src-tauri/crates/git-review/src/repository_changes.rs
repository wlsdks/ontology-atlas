//! The Git screen's Repository tab: every changed file with what may be done to it, and the lines
//! of the files near the screen.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use hardened_git::OperationInProgress;
use serde::{Deserialize, Serialize};

use super::PageIndexes;
use super::repo::{find_repo_root, require_repo_root, unfinished};
use super::repository_files::Listing;
use atlas_contract::coded_error::reveal_failure;
use granted_vault::GrantedVault;
use granted_vault::open_as_text;
use shown_changes::scoped_reads::joined;
use shown_changes::withheld::is_reached_without_links;

mod drawn;
mod hooks;
mod lines;
mod lock;
mod order;
mod patch;
mod rows;
#[cfg(test)]
mod tests;

pub use drawn::{Piece, whole, words_apart};
use hooks::Hooks;
use lines::GitFileLines;
use lock::{Lock, quietly};
use rows::GitChangedRow;

pub use rows::{Kind, binary_kind, is_picture};

/// Rows sent at most, in the order they are drawn; `total` still counts every one.
const MAX_ROWS: usize = 5_000;
/// Files whose lines one call answers.
const MAX_FILES_ASKED: usize = 20;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRepositoryChanges {
    /// `None` when `HEAD` is on no branch.
    branch: Option<String>,
    /// `None` before the first commit.
    head: Option<String>,
    detached: bool,
    /// The first [`MAX_ROWS`], as they are drawn.
    rows: Vec<GitChangedRow>,
    total: usize,
    hooks: Hooks,
    /// What Git was stopped in the middle of.
    operation: Option<&'static str>,
    /// Another Git was writing here, so the rows may be of a moment that is over.
    lock: Option<Lock>,
    took_ms: u64,
}

/// Every changed file of the repository around the open folder, `None` outside one. A read that
/// fails in any part is an error: fewer rows would look like fewer changes.
#[tauri::command(async)]
pub fn git_repository_changes(
    app: tauri::AppHandle,
    vault_path: String,
) -> Result<Option<GitRepositoryChanges>, String> {
    actor_kit::blocking::in_place(|| repository_changes(&vault_path, &PageIndexes::of(&app)))
}

pub fn repository_changes(
    vault_path: &str,
    indexes: &PageIndexes,
) -> Result<Option<GitRepositoryChanges>, String> {
    let started = Instant::now();
    let vault_dir = GrantedVault::named_or_code(vault_path)?;
    let Some(repo_root) = find_repo_root(&vault_dir)? else {
        return Ok(None);
    };
    let ((mut answer, hooks), lock) = quietly(&repo_root, || {
        std::thread::scope(|scope| {
            let hooks = scope.spawn(|| Hooks::read(&repo_root));
            let answer = read(&repo_root, &vault_dir, indexes);
            Ok((answer?, joined(hooks)??))
        })
    })?;
    answer.hooks = hooks;
    answer.lock = lock;
    answer.took_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    Ok(Some(answer))
}

fn read(
    repo_root: &Path,
    vault_dir: &Path,
    indexes: &PageIndexes,
) -> Result<GitRepositoryChanges, String> {
    let operation = unfinished(repo_root)?;
    let mut listing = Listing::shown(repo_root, indexes)?;
    let total = listing.files.len();
    let rows = rows::read(repo_root, vault_dir, &mut listing, operation)?;
    Ok(GitRepositoryChanges {
        detached: listing.branch.is_none(),
        branch: listing.branch,
        head: listing.head,
        rows,
        total,
        hooks: Hooks::default(),
        operation: operation.map(OperationInProgress::name),
        lock: None,
        took_ms: 0,
    })
}

/// How many files `git_repository_changes` would list, or `None` when that is not known now:
/// outside a repository, while another Git writes here, and when the read fails.
#[tauri::command(async)]
pub fn git_changed_file_count(app: tauri::AppHandle, vault_path: String) -> Option<usize> {
    actor_kit::blocking::in_place(|| changed_file_count(&vault_path, &PageIndexes::of(&app)))
}

pub fn changed_file_count(vault_path: &str, indexes: &PageIndexes) -> Option<usize> {
    let vault_dir = GrantedVault::named_or_code(vault_path).ok()?;
    let repo_root = find_repo_root(&vault_dir).ok()??;
    match quietly(&repo_root, || Listing::shown(&repo_root, indexes)) {
        Ok((listing, None)) => Some(listing.files.len()),
        _ => None,
    }
}

/// A file by its name in the change. The name it had before is Git's to say, so a page that sends it
/// too is not asked for it.
#[derive(Debug, Clone, Deserialize)]
pub struct FileAsked {
    pub(super) path: String,
}

/// The changed lines of at most [`MAX_FILES_ASKED`] files in the order they were asked, against the
/// last commit, or of `commit` against its first parent. A file over a thousand changed lines gives
/// none unless it is one of `open`. `None` outside a repository.
#[tauri::command(async)]
pub fn git_file_lines(
    app: tauri::AppHandle,
    vault_path: String,
    commit: Option<String>,
    files: Vec<FileAsked>,
    open: Vec<String>,
) -> Result<Option<Vec<GitFileLines>>, String> {
    actor_kit::blocking::in_place(|| {
        file_lines(&vault_path, commit, files, &open, &PageIndexes::of(&app))
    })
}

pub fn file_lines(
    vault_path: &str,
    commit: Option<String>,
    files: Vec<FileAsked>,
    open: &[String],
    indexes: &PageIndexes,
) -> Result<Option<Vec<GitFileLines>>, String> {
    let vault_dir = GrantedVault::named_or_code(vault_path)?;
    let Some(repo_root) = find_repo_root(&vault_dir)? else {
        return Ok(None);
    };
    let mut paths: Vec<String> = files.into_iter().map(|file| file.path).collect();
    paths.truncate(MAX_FILES_ASKED);
    match commit {
        None => lines::uncommitted(&repo_root, &paths, open, indexes),
        Some(commit) => lines::of_commit(&repo_root, &commit, &paths, open),
    }
    .map(Some)
}

/// Opens the changed file `path`, named from the top of the repository, in the text editor of
/// macOS; elsewhere the file manager shows it in its folder. Never a link, whose end nobody was
/// shown.
#[tauri::command(async)]
pub fn git_open_in_editor(vault_path: String, path: String) -> Result<(), String> {
    actor_kit::blocking::in_place(|| {
        let file = listed_file(&vault_path, &path)?
            .ok_or_else(|| reveal_failure("not a changed plain file".into()))?;
        open_as_text(&file)
    })
}

/// Where the changed file `path` of the repository around the open folder is, for a program that
/// opens it. `None` when Git does not list it, and when it is no plain file or stands behind a link,
/// whose end nobody was shown.
fn listed_file(vault_path: &str, path: &str) -> Result<Option<PathBuf>, String> {
    let vault_dir = GrantedVault::named_or_code(vault_path)?;
    let repo_root = require_repo_root(&vault_dir)?;
    let listing = Listing::read(&repo_root)?;
    if !listing.files.iter().any(|file| file.path == path) {
        return Ok(None);
    }
    let file = repo_root.join(path);
    let is_plain = fs::symlink_metadata(&file).is_ok_and(|found| found.is_file());
    Ok((is_plain && is_reached_without_links(&repo_root, &file)).then_some(file))
}
