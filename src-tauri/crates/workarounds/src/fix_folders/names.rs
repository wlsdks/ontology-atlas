//! What a path an agent names may stand for: the file a name opens, a name that may hold a secret, a
//! computer a path may reach.

use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf, Prefix};

use agent_file_scan::read_scope::is_denied_name;
use turn_judge::{SECRET_FRAGMENTS, SECRET_WORDS};

/// `name` as a file system may open it, to compare with the names that always ask; None when that
/// cannot be told, and the name asks. Windows opens `.claude.` and `.claude ` as `.claude`, and
/// `.claude::$INDEX_ALLOCATION` or `.git:x` as that folder or a stream of it: the name is cut at
/// `:` and loses trailing dots and spaces, and compares in ASCII lower case. A case-folding file
/// system opens a name holding a letter that folds to ASCII as the ASCII one (APFS opens `.agentſ`
/// as `.agents`), so such a name asks, as does a dot-name holding any character beyond ASCII.
pub fn comparable_name(name: &str) -> Option<String> {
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
pub fn ordinary_name(name: &str) -> bool {
    let Some(lower) = comparable_name(name) else {
        return false;
    };
    !lower.ends_with(".git")
        && !CREDENTIAL_NAMES.contains(&lower.as_str())
        && !is_denied_name(&lower)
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

pub fn is_hidden_or_control(c: char) -> bool {
    c.is_control()
        || matches!(c, '\u{00AD}' | '\u{061C}' | '\u{180E}' | '\u{200B}'..='\u{200F}'
            | '\u{2028}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{FEFF}')
}

/// A file (not folder) name holding one of these words, split at `.`, `-`, `_` and spaces:
/// `prod.env`, `deploy_key`, `github-token.txt`. A folder such as `tokens/` may hold design tokens.
pub fn secret_word_in_file_name(name: &str) -> bool {
    comparable_name(name).is_none_or(|lower| {
        lower
            .split(['.', '-', '_', ' '])
            .any(|word| SECRET_WORDS.contains(&word))
    })
}

/// Whether `path` may lead to a computer that none of `roots` is on: any Windows path that starts with
/// neither a drive nor the share of a root's computer, as a device path (`\\.\UNC\…`) names a share too.
/// Asked before the disk is: looking there signs the person in to a computer the agent named.
pub fn may_reach_another_computer<'a>(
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
pub fn resolve_for_comparison(path: &Path) -> Option<PathBuf> {
    let mut rest: Vec<std::ffi::OsString> = Vec::new();
    let mut cursor = path;
    loop {
        if let Ok(canonical) = confined_files::verbatim::canonicalize(cursor) {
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

#[cfg(all(test, windows))]
mod tests;
