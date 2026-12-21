//! The Git work tree a folder Atlas made inside a project lives in, which Merged reads when that
//! project records no code folder. The app already grants it beside the folder
//! (`src-tauri/src/vault/grants.rs`), so reading it asks for nothing new.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

use super::repo::find_repo_root;
use super::runner::{run_git, validate_vault_dir};
use super::setup::{GitInitResult, init_repository};
use crate::coded_error::coded;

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
pub(crate) enum Enclosing {
    WorkTree(PathBuf),
    UntrackedProject(PathBuf),
    Nothing,
}

#[tauri::command(async)]
pub fn git_enclosing_repository(
    vault_path: String,
    project_slug: String,
) -> Result<EnclosingRepository, String> {
    crate::blocking::in_place(|| {
        let vault = validate_vault_dir(&vault_path)?;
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
#[tauri::command(async)]
pub fn git_init_project(vault_path: String, project_slug: String) -> Result<GitInitResult, String> {
    crate::blocking::in_place(|| {
        let vault = validate_vault_dir(&vault_path)?;
        if binding_stands(&vault, &project_slug) {
            return Err(coded("git-init-project-unavailable", ""));
        }
        match enclosing(&vault, &project_slug) {
            Enclosing::UntrackedProject(project) => init_repository(&project, &vault),
            _ => Err(coded("git-init-project-unavailable", "")),
        }
    })
}

/// The project above an Atlas-made `<project>/atlas` (`project_root`, which also requires its
/// grant), when the project's binding does not stand: the work tree it tops, or the project itself
/// when Git tracks none of it. A folder deeper in a work tree, or the top of one, is not Atlas-made.
pub(crate) fn enclosing(vault: &Path, project: &str) -> Enclosing {
    enclosing_beside(vault, project, just_start_container().as_deref())
}

/// The app's "just start" container (`~/Ontology Atlas`), as the file system resolves it: a folder
/// made there is named by the person, and the container above it holds other folders, never one
/// project.
fn just_start_container() -> Option<PathBuf> {
    let home = crate::home::home_folder()?;
    crate::verbatim::canonicalize(crate::vault::location::default_vault_parent_dir(&home)).ok()
}

fn enclosing_beside(vault: &Path, project: &str, container: Option<&Path>) -> Enclosing {
    if !project.is_empty() && binding_stands(vault, project) {
        return Enclosing::Nothing;
    }
    let Some(project_folder) = crate::vault_agent_tools::project_root(vault) else {
        return Enclosing::Nothing;
    };
    if container == Some(project_folder.as_path()) {
        return Enclosing::Nothing;
    }
    match find_repo_root(vault) {
        Ok(Some(root)) if root == project_folder => Enclosing::WorkTree(root),
        Ok(None) if plainly_untracked(&project_folder) => {
            Enclosing::UntrackedProject(project_folder)
        }
        _ => Enclosing::Nothing,
    }
}

/// No `.git` entry in it or in any folder above it, and Git finds no work tree around it either.
/// A `.git` Git refuses (dubious ownership, a missing `gitdir:` target, the home folder's own) is
/// history the person has, never a project without Git; starting one inside it would nest them.
fn plainly_untracked(folder: &Path) -> bool {
    let no_git_entry = folder.ancestors().all(|folder| {
        matches!(
            std::fs::symlink_metadata(folder.join(".git")),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound
        )
    });
    no_git_entry
        && run_git(folder, &["rev-parse", "--is-inside-work-tree"]).is_ok_and(|out| !out.success)
}
/// Whether the binding file keeps its own answer for the project: it records the project, or it
/// cannot be read or parsed, or one of its entries names no project. Atlas never reads another
/// folder in place of one the person connected, nor guesses past a file it cannot read; only a
/// missing file, or one whose entries all name other projects, leaves the project unbound.
fn binding_stands(vault: &Path, project: &str) -> bool {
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
fn read_binding_file(vault: &Path) -> Result<Option<String>, ()> {
    match crate::gray_area::scope::read_text(vault, Path::new(BINDING_FILE)) {
        Ok(text) => Ok(Some(text)),
        Err(code) if code == "source_unavailable" => Ok(None),
        Err(_) => Err(()),
    }
}

/// Windows has no confined reader (`gray_area::scope::read_text`); the file is read only when it
/// is a plain file, and only to decide whether it records the project.
#[cfg(not(unix))]
fn read_binding_file(vault: &Path) -> Result<Option<String>, ()> {
    let path = vault.join(BINDING_FILE);
    match std::fs::symlink_metadata(&path) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Ok(metadata) if metadata.is_file() => {
            std::fs::read_to_string(&path).map(Some).map_err(|_| ())
        }
        _ => Err(()),
    }
}
