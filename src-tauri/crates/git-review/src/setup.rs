use std::path::Path;

use act_door::Turn;
use serde::Serialize;

use super::classify::{classified_error_string, classify_git_error, git_error_text};
use super::repo::{find_repo_root, get_current_branch, holds_git_data, vault_pathspec};
use super::repository_commit::running::Doing;
use super::runner::{GitVersion, git_version, run_git_write};
use super::turn::in_turn;
use atlas_contract::coded_error::coded;
use granted_vault::GrantedVault;
use shown_changes::changes::get_porcelain_status;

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
#[tauri::command]
pub async fn git_init(vault_path: String) -> Result<GitInitResult, String> {
    in_turn(vault_path, Doing::Settings, init).await
}

pub(super) fn init(turn: &Turn, vault: &GrantedVault) -> Result<GitInitResult, String> {
    // Inside a repo already: never create a nested one.
    if let Some(root) = find_repo_root(vault)? {
        let pathspec = vault_pathspec(&root, vault);
        let changed = get_porcelain_status(&root, &pathspec)?.len();
        return Ok(GitInitResult {
            initialized: false,
            reason: Some("already".into()),
            repo_root: root.to_string_lossy().into_owned(),
            branch: get_current_branch(&root)?,
            changed_count: changed,
        });
    }

    init_repository(turn, vault, vault)
}

/// Runs `git init` in `folder` and nothing else, then reads the new repository as the vault sees
/// it. The caller has already refused a folder inside a work tree; one that holds Git's own data is
/// refused here, for every caller.
pub(super) fn init_repository(
    turn: &Turn,
    folder: &Path,
    vault_dir: &Path,
) -> Result<GitInitResult, String> {
    if holds_git_data(folder)? {
        return Err(coded("git-holds-its-data", ""));
    }
    let out = run_git_write(turn, folder, &["init"])?;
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
    actor_kit::blocking::in_place(|| {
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
