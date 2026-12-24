use super::{AcpSessions, fix_scope};
use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf, Prefix};

use crate::vault::GrantedVault;

/// Judged by the absolute `toolCall.rawInput.file_path`, not the title, whose
/// wording varies. No path means ask.
pub(crate) fn permission_verdict(vault_root: &Path, file_path: Option<&str>) -> PermissionVerdict {
    let Some(raw) = file_path else {
        return PermissionVerdict::Ask;
    };
    let raw = Path::new(raw);
    // `..` below a missing directory survives resolution and would compare as written.
    if raw
        .components()
        .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return PermissionVerdict::Ask;
    }
    // The root must be the absolute directory `acp_start` verified; empty or `/` would
    // open the whole gate.
    if !vault_root.is_absolute() || !raw.is_absolute() {
        return PermissionVerdict::Ask;
    }
    let Ok(root) = crate::verbatim::canonicalize(vault_root) else {
        return PermissionVerdict::Ask;
    };
    // A root replaced by a link after start is refused: the boundary never moves mid-session.
    if root != vault_root || !root.is_dir() || root.parent().is_none() {
        return PermissionVerdict::Ask;
    }
    if may_reach_another_computer(raw, [root.as_path()]) {
        return PermissionVerdict::Ask;
    }
    let Some(resolved) = resolve_for_comparison(raw) else {
        return PermissionVerdict::Ask;
    };
    let Ok(below_root) = resolved.strip_prefix(&root) else {
        return PermissionVerdict::Ask;
    };
    // Judged after links resolve: `docs/x -> ../.git/config` lands in a dot folder.
    let hidden = below_root
        .components()
        .any(|part| part.as_os_str().to_string_lossy().starts_with('.'));
    if hidden {
        PermissionVerdict::AllowInsideVaultHidden
    } else {
        PermissionVerdict::AllowInsideVault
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

/// `name` as a file system may open it, to compare with the names that always ask; None when that
/// cannot be told, and the name asks. Windows opens `.claude.` and `.claude ` as `.claude`, and
/// `.claude::$INDEX_ALLOCATION` or `.git:x` as that folder or a stream of it: the name is cut at
/// `:` and loses trailing dots and spaces, and compares in ASCII lower case. A case-folding file
/// system opens a name holding a letter that folds to ASCII as the ASCII one (APFS opens `.agentſ`
/// as `.agents`), so such a name asks, as does a dot-name holding any character beyond ASCII.
pub(super) fn comparable_name(name: &str) -> Option<String> {
    if name.chars().any(folds_to_ascii) || (name.starts_with('.') && !name.is_ascii()) {
        return None;
    }
    let opened = name.split(':').next().unwrap_or_default();
    Some(opened.trim_end_matches(['.', ' ']).to_ascii_lowercase())
}

/// A letter case folding can turn into ASCII: `ſ` (s), the Kelvin sign (k), `ı` and `İ` (i), and
/// the Latin ligatures `ﬀ` to `ﬆ`.
fn folds_to_ascii(c: char) -> bool {
    matches!(
        c,
        '\u{017F}' | '\u{212A}' | '\u{0130}' | '\u{0131}' | '\u{FB00}'..='\u{FB06}'
    )
}

/// A name below the code folder the agent may read without a card. Dot folders such as `.github`
/// pass; `.git`, Harness's secret names and the credential folders below do not, however the name
/// spells them (`comparable_name`).
pub(super) fn ordinary_name(name: &str) -> bool {
    let Some(lower) = comparable_name(name) else {
        return false;
    };
    !lower.ends_with(".git")
        && !CREDENTIAL_NAMES.contains(&lower.as_str())
        && !crate::harness_source::scope::is_denied_name(&lower)
        && !SECRET_FRAGMENTS
            .iter()
            .any(|fragment| lower.contains(fragment))
        && !name_match::names_a_secret_elsewhere(name)
}

/// Folders and files that hold registry, cloud, cluster, database or MCP logins, beyond Harness's
/// own list.
const CREDENTIAL_NAMES: &[&str] = &[
    ".docker",
    ".kube",
    ".azure",
    ".gcloud",
    ".config",
    ".hg",
    ".svn",
    ".envrc",
    ".dev.vars",
    ".yarnrc.yml",
    ".terraformrc",
    ".my.cnf",
    ".mcp.json",
];

pub(super) fn is_hidden_or_control(c: char) -> bool {
    c.is_control()
        || matches!(c, '\u{00AD}' | '\u{061C}' | '\u{180E}' | '\u{200B}'..='\u{200F}'
            | '\u{2028}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{FEFF}')
}

/// Wider than Harness's exact names, which back an allow-list there and stand alone here.
const SECRET_FRAGMENTS: &[&str] = &[
    "secret",
    "credential",
    "password",
    "passwd",
    "privatekey",
    "private_key",
    "private-key",
    "apikey",
    "api_key",
    "api-key",
    "serviceaccount",
    "service_account",
    "service-account",
    "id_rsa",
    "id_dsa",
    "id_ecdsa",
    "id_ed25519",
    "tfstate",
    "tfvars",
    "kubeconfig",
    "htpasswd",
    "netrc",
    "npmrc",
    "pgpass",
    "keystore",
    "keychain",
];

/// A file (not folder) name holding one of these words, split at `.`, `-`, `_` and spaces:
/// `prod.env`, `deploy_key`, `github-token.txt`. A folder such as `tokens/` may hold design tokens.
pub(super) fn secret_word_in_file_name(name: &str) -> bool {
    const WORDS: &[&str] = &["env", "token", "tokens", "key", "keys", "private"];
    comparable_name(name).is_none_or(|lower| {
        lower
            .split(['.', '-', '_', ' '])
            .any(|word| WORDS.contains(&word))
    })
}

/// Whether `path` may lead to a computer that none of `roots` is on: any Windows path that starts with
/// neither a drive nor the share of a root's computer, as a device path (`\\.\UNC\…`) names a share too.
/// Asked before the disk is: looking there signs the person in to a computer the agent named.
pub(super) fn may_reach_another_computer<'a>(
    path: &Path,
    roots: impl IntoIterator<Item = &'a Path>,
) -> bool {
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return false;
    };
    if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) {
        return false;
    }
    share_host(path).is_none_or(|host| {
        !roots
            .into_iter()
            .filter_map(share_host)
            .any(|root| root.eq_ignore_ascii_case(host))
    })
}

fn share_host(path: &Path) -> Option<&OsStr> {
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return None;
    };
    match prefix.kind() {
        Prefix::UNC(host, _) | Prefix::VerbatimUNC(host, _) => Some(host),
        _ => None,
    }
}

/// Canonicalizes the deepest existing ancestor and re-appends the rest: a new file
/// cannot be canonicalized (`/var` vs `/private/var`), yet an inside link pointing
/// outside must resolve. None when an entry on the way is there but does not resolve: a link
/// whose target is missing, at the end or in the middle, would be judged where it stands while a
/// write through it lands where it leads, so the caller asks.
///
/// The names re-appended go through `PathBuf::push`, which below Windows's `\\?\` still splits at
/// `/` and drops `.` and `..`: `\\?\D:\fix\docs/.git/config` is judged as `docs\.git\config`.
///
/// This judges the disk as it is at the question. A link put in place after it and before the
/// agent's write still leads that write elsewhere; nothing here can see it.
pub(super) fn resolve_for_comparison(path: &Path) -> Option<PathBuf> {
    let mut rest: Vec<std::ffi::OsString> = Vec::new();
    let mut cursor = path;
    loop {
        if let Ok(canonical) = crate::verbatim::canonicalize(cursor) {
            let mut out = canonical;
            for part in rest.iter().rev() {
                out.push(part);
            }
            return Some(out);
        }
        if std::fs::symlink_metadata(cursor).is_ok() {
            return None;
        }
        match (cursor.file_name(), cursor.parent()) {
            (Some(name), Some(parent)) => {
                rest.push(name.to_os_string());
                cursor = parent;
            }
            // No canonicalizable ancestor: compare as is.
            _ => return Some(path.to_path_buf()),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum PermissionVerdict {
    /// Inside the root, and no component below it starts with `.` once links resolve.
    AllowInsideVault,
    /// Inside the root, but a resolved component below it starts with `.`.
    AllowInsideVaultHidden,
    /// Outside the vault, inside its connected code folder as `inside_code_folder` judges it.
    AllowInsideCodeFolder,
    /// Only for a session started with a fix: inside that fix's own worktree folders as
    /// `fix_scope::inside_fix_roots` judges it.
    AllowInsideFixWorktree,
    Ask,
}

/// Never reimplemented on the screen: the looser copy would win, and only Rust can
/// resolve links. The root is the one bound to the session at `acp_start`.
pub(super) fn permission_verdict_for_session(
    sessions: &AcpSessions,
    starts: &crate::workarounds::fix_worktree::FixStarts,
    session_id: &str,
    file_path: Option<&str>,
) -> PermissionVerdict {
    use {PermissionVerdict, inside_code_folder, permission_verdict};
    // A fix session's own rule replaces the vault's: inside the fix's folders or ask.
    match sessions.fix_session(session_id) {
        Ok(Some(fix)) => {
            return match fix.roots(starts) {
                Ok(roots) if fix_scope::inside_fix_roots(&roots, file_path) => {
                    PermissionVerdict::AllowInsideFixWorktree
                }
                _ => PermissionVerdict::Ask,
            };
        }
        Ok(None) => {}
        Err(_) => return PermissionVerdict::Ask,
    }
    let Ok(vault_root) = sessions.vault_root(session_id) else {
        return PermissionVerdict::Ask;
    };
    let verdict = permission_verdict(&vault_root, file_path);
    if verdict != PermissionVerdict::Ask {
        return verdict;
    }
    match connected_code_folder(&vault_root) {
        Some(source_root) if inside_code_folder(&source_root, file_path) => {
            PermissionVerdict::AllowInsideCodeFolder
        }
        _ => PermissionVerdict::Ask,
    }
}

/// The code folder of the vault's one project binding, after every check a Harness read relies
/// on (`authorized_source_root`); none when it binds more than one. Before any binding (a first map
/// is still being drawn) it is the granted project a `<project>/atlas` vault sits in.
pub(super) fn connected_code_folder(vault_root: &Path) -> Option<PathBuf> {
    let vault = GrantedVault::named(&vault_root.to_string_lossy()).ok()?;
    let projects = bound_projects(&vault);
    match projects.as_slice() {
        [] => crate::vault::project_root(&vault),
        [project] => {
            crate::harness_source::authorized_source_root(&vault.to_string_lossy(), project).ok()
        }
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

pub(super) fn command_reads_inside_project(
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

/// The exact strings `tauri-acp.ts` declares as `AcpPermissionVerdict`.
pub(super) fn verdict_wire_name(verdict: PermissionVerdict) -> &'static str {
    match verdict {
        PermissionVerdict::AllowInsideVault => "allow-inside-vault",
        PermissionVerdict::AllowInsideVaultHidden => "allow-inside-vault-hidden",
        PermissionVerdict::AllowInsideCodeFolder => "allow-inside-code-folder",
        PermissionVerdict::AllowInsideFixWorktree => "allow-inside-fix-worktree",
        PermissionVerdict::Ask => "ask",
    }
}

#[cfg(test)]
mod tests;
