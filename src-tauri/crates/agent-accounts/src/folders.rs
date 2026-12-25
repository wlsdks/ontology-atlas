//! Which folders may hold an account. Only names are looked at.

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use confined_files::ProbeFolder;

/// Claude Code writes its own state here on its first run in a folder. Without it the folder is
/// another program's, as `~/.claude-mem`, and a question to the tool would write its state there.
const STATE_FILE: &str = ".claude.json";

const FOLDER_PREFIX: &str = ".claude-";

/// Whether Claude Code ran in `folder` before. The file is not opened.
pub fn is_an_account_folder(folder: &Path) -> bool {
    ProbeFolder::open(folder).is_ok_and(|folder| folder.has_file(STATE_FILE))
}

/// None where the disk does not say.
pub(crate) fn made_at(folder: &Path) -> Option<SystemTime> {
    ProbeFolder::open(folder).ok()?.made_at()
}

/// The folders named `~/.claude-*`, by name.
pub(crate) fn found_folders(home: &Path) -> Vec<PathBuf> {
    let entries = ProbeFolder::open(home).and_then(|home| home.list(""));
    let mut folders: Vec<PathBuf> = entries
        .unwrap_or_default()
        .into_iter()
        .filter(|entry| entry.name.starts_with(FOLDER_PREFIX))
        .map(|entry| home.join(entry.name))
        .collect();
    folders.sort();
    folders
}
