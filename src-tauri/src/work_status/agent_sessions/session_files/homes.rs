//! Where Claude Code keeps a session's files: the config homes this app can see, and the folder
//! name it gives a working folder under `projects/`. A folder name is only a hint, since two
//! working folders can share one; the session's own `cwd` decides.

use std::path::{Path, PathBuf};

/// Where a terminal manager keeps one Claude config folder per profile; a terminal it opens sets
/// `CLAUDE_CONFIG_DIR` to `<profile>/home`, which the app never sees.
const TERMINAL_PROFILE_ROOT: &[&str] =
    &["Library", "Application Support", "orca", "claude-profiles"];
const MAX_TERMINAL_PROFILES: usize = 16;
/// Claude Code cuts a longer folder name and adds a hash of the whole.
const FOLDER_NAME_MAX: usize = 200;
/// Entries of `projects/` looked at for one cut name.
const PROJECT_LISTING_CAP: usize = 4096;

/// `~/.claude`, `CLAUDE_CONFIG_DIR` when this app's environment names an absolute one, and each
/// terminal profile's `home`, in that order, each once.
pub(crate) fn config_homes() -> Vec<PathBuf> {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return vec![];
    };
    let mut homes = vec![home.join(".claude")];
    if let Some(configured) = std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from) {
        if configured.is_absolute() {
            homes.push(configured);
        }
    }
    homes.extend(terminal_profile_homes(&home));
    let mut seen = std::collections::HashSet::new();
    homes.retain(|path| seen.insert(path.clone()));
    homes
}

/// `<root>/<profile>/home` folders that exist, sorted; links are not followed.
fn terminal_profile_homes(home: &Path) -> Vec<PathBuf> {
    let root = TERMINAL_PROFILE_ROOT
        .iter()
        .fold(home.to_path_buf(), |path, part| path.join(part));
    let Ok(entries) = std::fs::read_dir(&root) else {
        return vec![];
    };
    let mut homes: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| entry.path().join("home"))
        .filter(|dir| is_real_folder(dir))
        .collect();
    homes.sort();
    homes.truncate(MAX_TERMINAL_PROFILES);
    homes
}

/// The folder name Claude Code gives a working folder: every UTF-16 unit outside `a-z`, `A-Z` and
/// `0-9` becomes `-`. O(length).
pub(crate) fn folder_name(cwd: &str) -> String {
    let mut name = String::with_capacity(cwd.len());
    for c in cwd.chars() {
        if c.is_ascii_alphanumeric() {
            name.push(c);
        } else {
            name.extend(std::iter::repeat_n('-', c.len_utf16()));
        }
    }
    name
}

/// The `projects/<folder name>` folders in `homes` that may hold the session of `cwd`: real
/// folders, never through a link below a home. A cut name matches every folder that begins with
/// its first 200 characters and a `-`.
pub(crate) fn project_folders(homes: &[PathBuf], cwd: &str) -> Vec<PathBuf> {
    let name = folder_name(cwd);
    let mut folders = vec![];
    for home in homes {
        let projects = home.join("projects");
        if !is_real_folder(&projects) {
            continue;
        }
        if name.len() <= FOLDER_NAME_MAX {
            folders.push(projects.join(&name));
            continue;
        }
        let Some(cut) = name.get(..FOLDER_NAME_MAX) else {
            continue;
        };
        let prefix = format!("{cut}-");
        let Ok(entries) = std::fs::read_dir(&projects) else {
            continue;
        };
        folders.extend(
            entries
                .take(PROJECT_LISTING_CAP)
                .filter_map(Result::ok)
                .filter(|entry| entry.file_name().to_string_lossy().starts_with(&prefix))
                .map(|entry| entry.path()),
        );
    }
    folders.retain(|folder| is_real_folder(folder));
    folders
}

/// A folder that is itself no link.
pub(crate) fn is_real_folder(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir())
}
