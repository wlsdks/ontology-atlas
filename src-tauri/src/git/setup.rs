#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use std::path::Path;

use serde::Serialize;

use super::changes::get_porcelain_status;
use super::classify::{classified_error_string, classify_git_error, git_error_text};
use super::repo::{find_repo_root, get_current_branch, holds_git_data, vault_pathspec};
use super::runner::{GitVersion, git_version, run_git_write};
use crate::coded_error::coded;
use crate::vault::scope::validate_vault_dir;

#[cfg(test)]
mod tests;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitInitResult {
    /// False with a reason if it was already a repository.
    initialized: bool,
    /// "already" or null (just started).
    reason: Option<String>,
    repo_root: String,
    /// Read via `git symbolic-ref`, which works before the first commit.
    branch: Option<String>,
    changed_count: usize,
}

/// Only on a direct user press. It only inits: no add, commit, push, remote or
/// user setup, and an existing repository is left alone (`reason: "already"`).
#[tauri::command(async)]
pub fn git_init(vault_path: String) -> Result<GitInitResult, String> {
    crate::blocking::in_place(|| {
        let vault_dir = validate_vault_dir(&vault_path)?;

        // Inside a repo already: never create a nested one.
        if let Some(root) = find_repo_root(&vault_dir)? {
            let pathspec = vault_pathspec(&root, &vault_dir);
            let changed = get_porcelain_status(&root, &pathspec)?.len();
            return Ok(GitInitResult {
                initialized: false,
                reason: Some("already".into()),
                repo_root: root.to_string_lossy().into_owned(),
                branch: get_current_branch(&root)?,
                changed_count: changed,
            });
        }

        init_repository(&vault_dir, &vault_dir)
    })
}

/// Runs `git init` in `folder` and nothing else, then reads the new repository as the vault sees
/// it. The caller has already refused a folder inside a work tree; one that holds Git's own data is
/// refused here, for every caller.
pub(super) fn init_repository(folder: &Path, vault_dir: &Path) -> Result<GitInitResult, String> {
    if holds_git_data(folder)? {
        return Err(coded("git-holds-its-data", ""));
    }
    let out = run_git_write(folder, &["init"])?;
    if !out.success {
        let info = classify_git_error(&git_error_text(&out), "init");
        return Err(classified_error_string(&info));
    }

    // The history is started, so a read that gets no answer from here on is no failure of it; the
    // page asks for the status again. Re-read for the canonical path (symlinks, /var).
    let root = match find_repo_root(vault_dir) {
        Ok(Some(root)) => root,
        Ok(None) => return Err(coded("git-init-repo-missing", "")),
        Err(_) => folder.to_path_buf(),
    };
    let pathspec = vault_pathspec(&root, vault_dir);
    let changed = get_porcelain_status(&root, &pathspec).map_or(0, |rows| rows.len());

    Ok(GitInitResult {
        initialized: true,
        reason: None,
        repo_root: root.to_string_lossy().into_owned(),
        branch: get_current_branch(&root).ok().flatten(),
        changed_count: changed,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitProbe {
    installed: bool,
    /// Shown to the user as is.
    version: Option<String>,
    /// Selects platform install guidance.
    platform: String,
}

fn host_platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

/// Read-only detection so the UI can pick platform install guidance; it installs
/// nothing. A `git` that does not answer in time says neither, and is an error.
#[tauri::command(async)]
pub fn git_probe() -> Result<GitProbe, String> {
    crate::blocking::in_place(|| {
        let (installed, version) = match git_version()? {
            GitVersion::Said(version) => (true, Some(version)),
            GitVersion::Unsaid => (true, None),
            GitVersion::NoGit => (false, None),
        };
        Ok(GitProbe {
            installed,
            version,
            platform: host_platform().to_string(),
        })
    })
}
