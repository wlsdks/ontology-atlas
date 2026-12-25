//! The Git work tree the open folder lies in, its own top included, which Merged reads when the
//! project records no code folder. Opening the folder already granted it
//! (`src-tauri/crates/granted-vault/src/grants.rs`), so reading it asks for nothing new.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::{Path, PathBuf};

use act_door::Turn;
use serde::Serialize;
use serde_json::Value;

use super::repo::{find_repo_root, holds_git_data};
use super::repository_commit::running::Doing;
use super::runner::run_git;
use super::setup::{GitInitResult, init_repository};
use super::turn::in_turn;
use atlas_contract::coded_error::coded;
use granted_vault::{GrantedVault, is_source_granted, just_start_container};

#[cfg(test)]
mod tests;

const BINDING_FILE: &str = ".ontology-atlas/project-sources.json";

/// What Merged may read for a project that records no code folder, as the page receives it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnclosingRepository {
    /// The work tree to read; none when the person has to choose one.
    root: Option<String>,
    /// The project above the folder when Git tracks none of it, where `git_init_project` starts Git
    /// on the person's press.
    untracked_project: Option<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Enclosing {
    WorkTree(PathBuf),
    UntrackedProject(PathBuf),
    Nothing,
}

#[tauri::command(async)]
pub fn git_enclosing_repository(
    vault_path: String,
    project_slug: String,
) -> Result<EnclosingRepository, String> {
    actor_kit::blocking::in_place(|| {
        let vault = GrantedVault::named_or_code(&vault_path)?;
        let text = |path: PathBuf| Some(path.to_string_lossy().into_owned());
        Ok(match enclosing(&vault, &project_slug) {
            Enclosing::WorkTree(root) => EnclosingRepository {
                root: text(root),
                untracked_project: None,
            },
            Enclosing::UntrackedProject(project) => EnclosingRepository {
                root: None,
                untracked_project: text(project),
            },
            Enclosing::Nothing => EnclosingRepository {
                root: None,
                untracked_project: None,
            },
        })
    })
}

/// Starts Git in the project above an Atlas-made folder, only on the person's press, and only where
/// `enclosing` names that project untracked. The page sends the open folder; Rust takes the granted
/// parent itself. It only inits; nothing is added, committed or configured.
#[tauri::command]
pub async fn git_init_project(
    vault_path: String,
    project_slug: String,
) -> Result<GitInitResult, String> {
    in_turn(vault_path, Doing::Settings, move |turn, vault| {
        init_project(turn, vault, &project_slug)
    })
    .await
}

pub(super) fn init_project(
    turn: &Turn,
    vault: &GrantedVault,
    project_slug: &str,
) -> Result<GitInitResult, String> {
    if binding_stands(vault, project_slug) {
        return Err(coded("git-init-project-unavailable", ""));
    }
    match enclosing(vault, project_slug) {
        Enclosing::UntrackedProject(project) => init_repository(turn, &project, vault),
        _ => Err(coded("git-init-project-unavailable", "")),
    }
}

/// What stands in for a project's binding when it does not stand: the granted work tree the folder
/// lies in, or, with none, the untracked project above an Atlas-made `<project>/atlas`
/// (`project_root`, which also requires its grant).
pub(super) fn enclosing(vault: &GrantedVault, project: &str) -> Enclosing {
    enclosing_beside(vault, project, just_start_container().as_deref())
}

fn enclosing_beside(vault: &GrantedVault, project: &str, container: Option<&Path>) -> Enclosing {
    if !project.is_empty() && binding_stands(vault, project) {
        return Enclosing::Nothing;
    }
    match find_repo_root(vault) {
        Ok(Some(root)) if container != Some(root.as_path()) && is_source_granted(&root) => {
            Enclosing::WorkTree(root)
        }
        Ok(None) => match granted_vault::project_root(vault) {
            Some(project_folder)
                if container != Some(project_folder.as_path())
                    && plainly_untracked(&project_folder) =>
            {
                Enclosing::UntrackedProject(project_folder)
            }
            _ => Enclosing::Nothing,
        },
        _ => Enclosing::Nothing,
    }
}

/// No `.git` entry in it or in any folder above it, and Git finds no work tree around it either.
/// A `.git` Git refuses (dubious ownership, a missing `gitdir:` target, the home folder's own) is
/// history the person has, never a project without Git; starting one inside it would nest them.
/// A bare repository has no `.git` entry, so Git is asked for that too.
fn plainly_untracked(folder: &Path) -> bool {
    confined_files::has_no_git_entry(folder)
        && run_git(folder, &["rev-parse", "--is-inside-work-tree"]).is_ok_and(|out| !out.success)
        && holds_git_data(folder) == Ok(false)
}

/// Whether the binding file keeps its own answer for the project: it records the project, or it
/// cannot be read or parsed, or one of its entries names no project. Atlas never reads another
/// folder in place of one the person connected, nor guesses past a file it cannot read; only a
/// missing file, or one whose entries all name other projects, leaves the project unbound.
fn binding_stands(vault: &GrantedVault, project: &str) -> bool {
    let text = match read_binding_file(vault) {
        Ok(Some(text)) => text,
        Ok(None) => return false,
        Err(()) => return true,
    };
    let Ok(data) = serde_json::from_str::<Value>(&text) else {
        return true;
    };
    if data.get("contractVersion").and_then(Value::as_u64) != Some(1) {
        return true;
    }
    let Some(bindings) = data.get("bindings").and_then(Value::as_array) else {
        return true;
    };
    bindings.iter().any(|binding| {
        binding
            .get("projectSlug")
            .and_then(Value::as_str)
            .is_none_or(|slug| slug == project)
    })
}

/// The binding file's text; `None` when it does not exist.
#[cfg(unix)]
fn read_binding_file(vault: &GrantedVault) -> Result<Option<String>, ()> {
    match vault.read_text(Path::new(BINDING_FILE)) {
        Ok(text) => Ok(Some(text)),
        Err(code) if code == "source_unavailable" => Ok(None),
        Err(_) => Err(()),
    }
}

/// Windows has no confined reader (`GrantedVault::read_text`); the file is read only when it
/// is a plain file, and only to decide whether it records the project.
#[cfg(not(unix))]
fn read_binding_file(vault: &GrantedVault) -> Result<Option<String>, ()> {
    let path = vault.join(BINDING_FILE);
    match std::fs::symlink_metadata(&path) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Ok(metadata) if metadata.is_file() => {
            std::fs::read_to_string(&path).map(Some).map_err(|_| ())
        }
        _ => Err(()),
    }
}
