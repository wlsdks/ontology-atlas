//! Where a program of this computer is found by its name. An app started from the Dock has almost no
//! `PATH`, so the folders people's tools are installed in are searched too.

use std::ffi::{OsStr, OsString};
use std::path::{Component, Path, PathBuf};

/// What the search asks of the disk, injected so tests judge without a real one.
#[derive(Clone, Copy)]
pub struct Disk<'a> {
    pub is_executable: &'a dyn Fn(&Path) -> bool,
    /// Empty when absent.
    pub list_dir: &'a dyn Fn(&Path) -> Vec<String>,
    /// Used only for nvm's default-version file.
    pub read_text: &'a dyn Fn(&Path) -> Option<String>,
}

/// The three questions of a [`Disk`], in its order.
pub type RealDisk = (
    fn(&Path) -> bool,
    fn(&Path) -> Vec<String>,
    fn(&Path) -> Option<String>,
);

/// The answers of this computer's disk.
#[must_use]
pub fn real_disk() -> RealDisk {
    let is_executable = |path: &Path| -> bool {
        let Ok(meta) = std::fs::metadata(path) else {
            return false;
        };
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            meta.is_file() && meta.permissions().mode() & 0o111 != 0
        }
        #[cfg(not(unix))]
        {
            meta.is_file()
        }
    };
    let list_dir = |path: &Path| -> Vec<String> {
        let Ok(entries) = std::fs::read_dir(path) else {
            return Vec::new();
        };
        entries
            .filter_map(std::result::Result::ok)
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect()
    };
    // Reads only nvm's one-line `alias/default`, not arbitrary files.
    let read_text = |path: &Path| -> Option<String> {
        let meta = std::fs::metadata(path).ok()?;
        if !meta.is_file() || meta.len() > 4096 {
            return None;
        }
        std::fs::read_to_string(path).ok()
    };

    (is_executable, list_dir, read_text)
}

/// Where npm puts the programs of a project's packages. Whoever wrote the project chose them, so
/// one named `claude` or `node` there must never answer for the person's own.
#[must_use]
pub fn is_node_modules_bin(entry: &Path) -> bool {
    let mut tail = entry.components().rev();
    matches!(tail.next(), Some(Component::Normal(last)) if last == ".bin")
        && matches!(tail.next(), Some(Component::Normal(parent)) if parent == "node_modules")
}

/// The user's default version first, then numeric descending: version directories
/// hold stale global CLIs the user's shell would never run.
fn nvm_bin_dirs(home: &Path, disk: &Disk<'_>) -> Vec<PathBuf> {
    let root = home.join(".nvm");
    let versions = root.join("versions").join("node");
    let mut found: Vec<(Vec<u64>, String, PathBuf)> = (disk.list_dir)(&versions)
        .into_iter()
        .filter_map(|name| {
            let parts = parse_version(&name)?;
            let dir = versions.join(&name).join("bin");
            Some((parts, name, dir))
        })
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0));

    // An exact version or a prefix (`lts/*`, `24`) both match.
    let default = (disk.read_text)(&root.join("alias").join("default"))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(default) = default {
        let wanted = parse_version(&default);
        if let Some(at) = found.iter().position(|(parts, name, _)| {
            name == &default
                || name.trim_start_matches('v') == default.trim_start_matches('v')
                || wanted.as_ref().is_some_and(|w| parts.starts_with(w))
        }) {
            let chosen = found.remove(at);
            found.insert(0, chosen);
        }
    }

    found.into_iter().map(|(_, _, dir)| dir).collect()
}

fn parse_version(name: &str) -> Option<Vec<u64>> {
    let trimmed = name.strip_prefix('v').unwrap_or(name);
    let parts: Vec<u64> = trimmed
        .split('.')
        .map(|p| p.parse::<u64>().ok())
        .collect::<Option<Vec<u64>>>()?;
    if parts.is_empty() { None } else { Some(parts) }
}

/// Order is a contract: the inherited `PATH` first; well-known locations only fill gaps. A
/// project's `node_modules/.bin` on that `PATH` is never searched.
#[must_use]
pub fn program_folders(
    home: Option<&Path>,
    path_env: Option<&OsStr>,
    disk: &Disk<'_>,
) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    let push = |dir: PathBuf, dirs: &mut Vec<PathBuf>| {
        if !dirs.contains(&dir) {
            dirs.push(dir);
        }
    };

    if let Some(path) = path_env {
        for entry in std::env::split_paths(path) {
            if entry.has_root() && !is_node_modules_bin(&entry) {
                push(entry, &mut dirs);
            }
        }
    }

    #[cfg(windows)]
    {
        // Windows: the npm global shim and standard install path only.
        if let Some(appdata) = std::env::var_os("APPDATA") {
            push(PathBuf::from(appdata).join("npm"), &mut dirs);
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            push(
                PathBuf::from(local).join("Programs").join("nodejs"),
                &mut dirs,
            );
        }
    }

    #[cfg(not(windows))]
    for dir in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
        push(PathBuf::from(dir), &mut dirs);
    }

    if let Some(home) = home {
        // Single-purpose directories first.
        for rel in [
            ".local/bin", // the default location of the official claude install script
            ".bun/bin",
            ".volta/bin",
            ".asdf/shims",
            ".local/share/mise/shims",
            ".npm-global/bin",
            ".yarn/bin",
        ] {
            push(home.join(rel), &mut dirs);
        }
        // nvm version directories last: they hold stale global CLIs.
        for dir in nvm_bin_dirs(home, disk) {
            push(dir, &mut dirs);
        }
    }

    dirs
}

/// `None` when not found; a guessed path fails later with an unreadable error.
#[must_use]
pub fn find_program(name: &str, dirs: &[PathBuf], disk: &Disk<'_>) -> Option<PathBuf> {
    #[cfg(windows)]
    let names: Vec<String> = ["", ".cmd", ".exe", ".bat"]
        .iter()
        .map(|ext| format!("{name}{ext}"))
        .collect();
    #[cfg(not(windows))]
    let names: Vec<String> = vec![name.to_string()];

    for dir in dirs {
        for candidate in &names {
            let path = dir.join(candidate);
            if (disk.is_executable)(&path) {
                return Some(path);
            }
        }
    }
    None
}

/// One PATH serves Git in every vault and repository, so no project's
/// `node_modules/.bin` may stand in it: a `git-*` or `ssh` planted there would run.
/// Empty only when no entry survives; the caller then leaves PATH alone.
#[must_use]
pub fn path_without_relative_or_node_modules_bin(dirs: &[PathBuf]) -> OsString {
    joined_without_unjoinable(
        dirs.iter()
            .filter(|entry| entry.is_absolute() && !is_node_modules_bin(entry)),
    )
}

/// An entry holding the separator (a home folder named `a:b`) cannot stand in a PATH.
/// It is dropped alone: failing the whole join would leave an empty PATH, and an
/// empty PATH makes the child search its working folder, which may be the vault.
#[must_use]
pub fn joined_without_unjoinable<'a>(dirs: impl Iterator<Item = &'a PathBuf>) -> OsString {
    let kept: Vec<&PathBuf> = dirs
        .filter(|entry| std::env::join_paths([entry]).is_ok())
        .collect();
    std::env::join_paths(kept).unwrap_or_default()
}

#[cfg(test)]
mod tests;
