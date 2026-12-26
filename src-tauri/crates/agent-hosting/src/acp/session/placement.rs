use super::{AcpSessions, fix_scope};
use std::path::{Path, PathBuf};

use granted_vault::asked_paths::shell_lookup::{PlainCommands, is_read_only_lookup};
use granted_vault::asked_paths::{inside_code_folder, place_in_vault};
use turn_judge::Placed;

use granted_vault::GrantedVault;

/// Never reimplemented on the screen: the looser copy would win, and only Rust can
/// resolve links. The root is the one bound to the session at `acp_start`.
pub(super) fn place_in_session(
    sessions: &AcpSessions,
    starts: &workarounds::fix_worktree::FixStarts,
    session_id: &str,
    file_path: Option<&str>,
) -> Placed {
    let (Ok(fix), Ok(folder)) = (
        sessions.fix_session(session_id),
        sessions.vault_root(session_id),
    ) else {
        return Placed::Elsewhere;
    };
    place_in(&folder, fix.as_ref(), starts, file_path)
}

/// Of an agent that was started in `vault_root`, or for a fix, whose own rule replaces the vault's.
pub(super) fn place_in(
    vault_root: &Path,
    fix: Option<&fix_scope::FixSession>,
    starts: &workarounds::fix_worktree::FixStarts,
    file_path: Option<&str>,
) -> Placed {
    if let Some(fix) = fix {
        return match fix.roots(starts) {
            Ok(roots) if fix_scope::inside_fix_roots(&roots, file_path) => Placed::FixWorktree,
            _ => Placed::Elsewhere,
        };
    }
    let verdict = place_in_vault(vault_root, file_path);
    if verdict != Placed::Elsewhere {
        return verdict;
    }
    match connected_code_folder(vault_root) {
        Some(source_root) if inside_code_folder(&source_root, file_path) => Placed::CodeFolder,
        _ => Placed::Elsewhere,
    }
}

/// The code folder of the vault's one project binding, after every check a Harness read relies
/// on (`authorized_source_root`); none when it binds more than one. Before any binding (a first map
/// is still being drawn) it is the granted project a `<project>/atlas` vault sits in.
pub(super) fn connected_code_folder(vault_root: &Path) -> Option<PathBuf> {
    let vault = GrantedVault::named(&vault_root.to_string_lossy()).ok()?;
    let projects = bound_projects(&vault);
    match projects.as_slice() {
        [] => granted_vault::project_root(&vault),
        [project] => connected_code::harness_source::authorized_source_root(
            &vault.to_string_lossy(),
            project,
        )
        .ok(),
        _ => None,
    }
}

/// The distinct project slugs `.ontology-atlas/project-sources.json` binds; empty when it is absent
/// or unreadable.
fn bound_projects(vault: &GrantedVault) -> Vec<String> {
    let Ok(text) = vault.read_text(Path::new(".ontology-atlas/project-sources.json")) else {
        return Vec::new();
    };
    let Ok(data) = serde_json::from_str::<serde_json::Value>(&text) else {
        return Vec::new();
    };
    let mut projects: Vec<String> = data
        .get("bindings")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|binding| Some(binding.get("projectSlug")?.as_str()?.to_string()))
        .collect();
    projects.sort_unstable();
    projects.dedup();
    projects
}

pub(super) fn reads_inside_project(
    sessions: &AcpSessions,
    session_id: &str,
    command: &str,
    cwd: Option<&str>,
) -> bool {
    let Ok(vault_root) = sessions.vault_root(session_id) else {
        return false;
    };
    let code_root = connected_code_folder(&vault_root).unwrap_or_else(|| vault_root.clone());
    let base = cwd.map_or_else(|| vault_root.clone(), PathBuf::from);
    is_read_only_lookup(
        &[&code_root, &vault_root],
        &base,
        command,
        PlainCommands::ThatNeverStartAnother,
    )
}
