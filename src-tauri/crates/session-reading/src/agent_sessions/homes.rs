//! Where Claude Code keeps a session's files: the config homes this app can see, and the folder
//! name it gives a working folder under `projects/`. A folder name is only a hint, since two
//! working folders can share one; the session's own `cwd` decides.

use std::path::{Path, PathBuf};

use agent_accounts::Accounts;
use uuid::Uuid;

#[cfg(target_os = "macos")]
use machine_calls::terminal_profiles::terminal_profile_homes;

/// Claude Code cuts a longer folder name and adds a hash of the whole.
const FOLDER_NAME_MAX: usize = 200;
/// Entries of `projects/` looked at for one cut name.
const PROJECT_LISTING_CAP: usize = 4096;

/// `~/.claude`, `CLAUDE_CONFIG_DIR` when this app's environment names an absolute one, the folders of
/// the person's accounts and of the tasks' ones, and each terminal profile's `home`, in that order,
/// each once.
pub fn config_homes() -> Vec<PathBuf> {
    let Some(home) = machine_calls::home::home_folder() else {
        return vec![];
    };
    let mut homes = vec![home.join(".claude")];
    if let Some(configured) = std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from)
        && configured.is_absolute()
    {
        homes.push(configured);
    }
    homes.extend(Accounts::of_the_app().folders());
    #[cfg(target_os = "macos")]
    homes.extend(terminal_profile_homes(&home));
    let mut seen = std::collections::HashSet::new();
    homes.retain(|path| seen.insert(path.clone()));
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

/// Those of `sessions` whose conversation of a working folder one of `homes` holds. No file is opened.
pub(crate) fn conversations_held(homes: &[PathBuf], cwd: &Path, sessions: &[Uuid]) -> Vec<Uuid> {
    let folders = project_folders(homes, &cwd.to_string_lossy());
    let is_held = |session: &&Uuid| {
        folders.iter().any(|folder| {
            let file = std::fs::symlink_metadata(folder.join(format!("{session}.jsonl")));
            file.is_ok_and(|file| file.is_file())
        })
    };
    sessions.iter().filter(is_held).copied().collect()
}

/// Whether the config home `home` holds one of these conversations of a working folder.
pub fn holds_conversation(home: &Path, cwd: &Path, sessions: &[Uuid]) -> bool {
    !conversations_held(&[home.to_path_buf()], cwd, sessions).is_empty()
}

/// The conversations of a working folder that the config home `home` holds, each with its file. None is opened.
pub fn conversations_in(home: &Path, cwd: &Path) -> Vec<(Uuid, PathBuf)> {
    let folders = project_folders(&[home.to_path_buf()], &cwd.to_string_lossy());
    let entries = folders
        .iter()
        .filter_map(|folder| std::fs::read_dir(folder).ok());
    let files = entries.flatten().filter_map(Result::ok);
    files
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .filter_map(|entry| {
            let name = entry.file_name();
            let id = name.to_str()?.strip_suffix(".jsonl")?.parse().ok()?;
            Some((id, entry.path()))
        })
        .collect()
}

/// A folder that is itself no link.
pub(crate) fn is_real_folder(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_holds_the_conversation_of_its_own_working_folder_and_no_other() {
        let home = crate::test_folder::TestFolder::new("account-conversation");
        let (one, other) = (Uuid::new_v4(), Uuid::new_v4());
        let cwd = Path::new("/code/shop-worktrees/fix");
        let project = home.join("projects/-code-shop-worktrees-fix");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(project.join(format!("{one}.jsonl")), "").unwrap();
        assert!(holds_conversation(&home, cwd, &[other, one]));
        assert!(!holds_conversation(&home, cwd, &[other]));
        std::fs::write(project.join("notes.jsonl"), "").unwrap();
        let file = project.join(format!("{one}.jsonl"));
        assert_eq!(conversations_in(&home, cwd), [(one, file)]);
        let homes = [home.join("no-home"), home.to_path_buf()];
        assert_eq!(conversations_held(&homes, cwd, &[other, one]), [one]);
        let elsewhere = Path::new("/code/shop-worktrees/other");
        assert!(!holds_conversation(&home, elsewhere, &[one]));
    }

    #[test]
    fn the_folders_of_tasks_accounts_are_homes_too() {
        let folder = "/of/an/account/that/left/the/list";
        Accounts::of_the_app().is_of_a_task(folder);
        assert!(config_homes().contains(&PathBuf::from(folder)));
    }
}
