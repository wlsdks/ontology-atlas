use super::AcpSessions;
use std::path::{Path, PathBuf};

use turn_judge::Placed;
use workarounds::fix_folders::inside_fix_roots;
use workarounds::fix_folders::names::{
    is_hidden_or_control, may_reach_another_computer, ordinary_name, resolve_for_comparison,
    secret_word_in_file_name,
};

pub(super) use connected_code::harness_source::connected_code_folder;

/// Judged by the absolute `toolCall.rawInput.file_path`, not the title, whose
/// wording varies. No path means ask.
pub(crate) fn place_in_vault(vault_root: &Path, file_path: Option<&str>) -> Placed {
    let Some(raw) = file_path else {
        return Placed::Elsewhere;
    };
    let raw = Path::new(raw);
    // `..` below a missing directory survives resolution and would compare as written.
    if raw
        .components()
        .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return Placed::Elsewhere;
    }
    // The root must be the absolute directory `acp_start` verified; empty or `/` would
    // open the whole gate.
    if !vault_root.is_absolute() || !raw.is_absolute() {
        return Placed::Elsewhere;
    }
    let Ok(root) = confined_files::verbatim::canonicalize(vault_root) else {
        return Placed::Elsewhere;
    };
    // A root replaced by a link after start is refused: the boundary never moves mid-session.
    if root != vault_root || !root.is_dir() || root.parent().is_none() {
        return Placed::Elsewhere;
    }
    if may_reach_another_computer(raw, [root.as_path()]) {
        return Placed::Elsewhere;
    }
    let Some(resolved) = resolve_for_comparison(raw) else {
        return Placed::Elsewhere;
    };
    let Ok(below_root) = resolved.strip_prefix(&root) else {
        return Placed::Elsewhere;
    };
    // Judged after links resolve: `docs/x -> ../.git/config` lands in a dot folder.
    let hidden = below_root
        .components()
        .any(|part| part.as_os_str().to_string_lossy().starts_with('.'));
    if hidden {
        Placed::HiddenInVault
    } else {
        Placed::InVault
    }
}

/// Whether `file_path` is an existing regular file or folder in the vault's code folder once links
/// resolve, unpadded, with no `*.git`, credential or secret-looking component below it. A folder passes so a
/// search can run there; the screen passes only reads and searches, and a write still asks.
pub(crate) fn inside_code_folder(source_root: &Path, file_path: Option<&str>) -> bool {
    let Some(text) = file_path else {
        return false;
    };
    // The agent's tool trims a path before opening it, so a padded path names another file.
    if text != text.trim() || text.chars().any(is_hidden_or_control) {
        return false;
    }
    let raw = Path::new(text);
    if !raw.is_absolute()
        || !source_root.is_absolute()
        || raw
            .components()
            .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return false;
    }
    if may_reach_another_computer(raw, [source_root]) {
        return false;
    }
    let Some(resolved) = resolve_for_comparison(raw) else {
        return false;
    };
    let Ok(meta) = std::fs::metadata(&resolved) else {
        return false;
    };
    let Ok(below) = resolved.strip_prefix(source_root).map(Path::to_path_buf) else {
        return false;
    };
    let Some(names) = below
        .components()
        .map(|part| match part {
            std::path::Component::Normal(name) => name.to_str(),
            _ => None,
        })
        .collect::<Option<Vec<&str>>>()
    else {
        return false;
    };
    if meta.is_dir() {
        return names.iter().all(|name| ordinary_name(name));
    }
    let Some((file_name, folders)) = names.split_last() else {
        return false;
    };
    meta.is_file()
        && folders.iter().all(|name| ordinary_name(name))
        && ordinary_name(file_name)
        && !secret_word_in_file_name(file_name)
}

/// Never reimplemented on the screen: the looser copy would win, and only Rust can
/// resolve links. The root is the one bound to the session at `acp_start`.
pub(super) fn place_in_session(
    sessions: &AcpSessions,
    starts: &workarounds::fix_worktree::FixStarts,
    session_id: &str,
    file_path: Option<&str>,
) -> Placed {
    // A fix session's own rule replaces the vault's: inside the fix's folders or ask.
    match sessions.fix_session(session_id) {
        Ok(Some(fix)) => {
            return match fix.roots(starts) {
                Ok(roots) if inside_fix_roots(&roots, file_path) => Placed::FixWorktree,
                _ => Placed::Elsewhere,
            };
        }
        Ok(None) => {}
        Err(_) => return Placed::Elsewhere,
    }
    let Ok(vault_root) = sessions.vault_root(session_id) else {
        return Placed::Elsewhere;
    };
    let verdict = place_in_vault(&vault_root, file_path);
    if verdict != Placed::Elsewhere {
        return verdict;
    }
    match connected_code_folder(&vault_root) {
        Some(source_root) if inside_code_folder(&source_root, file_path) => Placed::CodeFolder,
        _ => Placed::Elsewhere,
    }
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
    super::shell_lookup::is_read_only_lookup(&code_root, &vault_root, &base, command)
}

#[cfg(test)]
mod tests;
