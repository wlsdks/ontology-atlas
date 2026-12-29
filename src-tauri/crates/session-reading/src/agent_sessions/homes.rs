//! Where Claude Code keeps a session's files: the config homes this app can see, and the folder
//! name it gives a working folder under `projects/`. A folder name is only a hint, since two
//! working folders can share one; the session's own `cwd` decides.

use std::path::{Component, Path, PathBuf};

use agent_accounts::Accounts;
use confined_files::verbatim;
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

/// The file of a conversation of the working folder `cwd` that one of `homes` holds. It is not opened.
pub fn conversation_file(homes: &[PathBuf], cwd: &Path, session: Uuid) -> Option<PathBuf> {
    let real = verbatim::canonicalize(cwd).ok();
    let named = [Some(cwd), real.as_deref()].into_iter().flatten();
    let folders = named.flat_map(|cwd| project_folders(homes, &cwd.to_string_lossy()));
    let mut files = folders.map(|folder| folder.join(format!("{session}.jsonl")));
    files.find(|file| std::fs::symlink_metadata(file).is_ok_and(|found| found.is_file()))
}

/// The homes whose conversations a program running with the config home `home` finds: its own, and where its
/// `projects` is a link, as terminal programs make for a profile's home, that of `known` it leads to.
fn homes_found_with(known: impl FnOnce() -> Vec<PathBuf>, home: &Path) -> Vec<PathBuf> {
    let own = || vec![home.to_path_buf()];
    if !is_link(&home.join("projects")) {
        return own();
    }
    let projects = |home: &Path| verbatim::canonicalize(home.join("projects")).ok();
    let its = projects(home);
    let leads_to = |one: &PathBuf| one != home && its.is_some() && projects(one) == its;
    let others = known().into_iter().filter(leads_to);
    own().into_iter().chain(others).collect()
}

/// The file of a conversation of the working folder `cwd` that a program running with `home` finds.
pub fn conversation_found_with(home: &Path, cwd: &Path, session: Uuid) -> Option<PathBuf> {
    conversation_file(&homes_found_with(config_homes, home), cwd, session)
}

/// Whether a program running with the config home `home` finds one of these conversations of a working folder.
pub fn holds_conversation(home: &Path, cwd: &Path, sessions: &[Uuid]) -> bool {
    !conversations_held(&homes_found_with(config_homes, home), cwd, sessions).is_empty()
}

/// Whether `file` is where Claude Code keeps a conversation of the working folder `cwd`: right in the folder it
/// has for that one below `projects/`, with no link below its config home. A home that is not `known` is told by
/// the `.claude.json` in it.
pub fn keeps_conversation(known: &[PathBuf], file: &Path, cwd: &Path) -> bool {
    let goes_up = file.components().any(|part| part == Component::ParentDir);
    let folder = file.parent().filter(|_| file.is_absolute() && !goes_up);
    let Some((folder, home)) = folder.and_then(|of| Some((of, of.parent()?.parent()?))) else {
        return false;
    };
    let is_home = known.iter().any(|one| one == home) || {
        let settings = std::fs::symlink_metadata(home.join(".claude.json"));
        settings.is_ok_and(|found| found.is_file())
    };
    // It names the folder it runs in with every link resolved.
    let real = verbatim::canonicalize(cwd).ok();
    let named = [Some(cwd), real.as_deref()].into_iter().flatten();
    let homes = [home.to_path_buf()];
    let mut folders = named.flat_map(|cwd| project_folders(&homes, &cwd.to_string_lossy()));
    is_home && folders.any(|one| one == folder)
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

fn is_link(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_symlink())
}

/// A folder that is itself no link.
pub(crate) fn is_real_folder(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn a_profile_finds_the_conversations_its_link_leads_to_and_none_outside_the_known_homes() {
        let root = crate::test_folder::TestFolder::canonical("linked-conversations");
        let (own, profile) = (root.join("own"), root.join("profile"));
        let folder = own.join("projects/-code-shop");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::create_dir(&profile).unwrap();
        std::os::unix::fs::symlink(own.join("projects"), profile.join("projects")).unwrap();
        let (session, cwd) = (Uuid::new_v4(), Path::new("/code/shop"));
        let file = folder.join(format!("{session}.jsonl"));
        std::fs::write(&file, "").unwrap();
        let found = |known: &[PathBuf]| {
            let homes = homes_found_with(|| known.to_vec(), &profile);
            conversation_file(&homes, cwd, session)
        };
        assert_eq!(found(std::slice::from_ref(&own)), Some(file));
        assert_eq!(found(&[]), None);
    }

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
        let found = |session| conversation_file(&homes, cwd, session);
        let kept = project.join(format!("{one}.jsonl"));
        assert_eq!((found(one), found(other)), (Some(kept), None));
        assert_eq!(conversations_held(&homes, cwd, &[other, one]), [one]);
        let elsewhere = Path::new("/code/shop-worktrees/other");
        assert!(!holds_conversation(&home, elsewhere, &[one]));
    }

    #[test]
    fn a_conversation_is_kept_in_the_folder_of_its_working_folder_in_a_home_and_nowhere_else() {
        let root = crate::test_folder::TestFolder::canonical("where-kept");
        let (known, told, neither) = (root.join("known"), root.join("told"), root.join("neither"));
        let cwd = root.join("work");
        std::fs::create_dir(&cwd).unwrap();
        let name = folder_name(&cwd.to_string_lossy());
        for home in [&known, &told, &neither] {
            std::fs::create_dir_all(home.join("projects").join(&name)).unwrap();
            std::fs::create_dir_all(home.join("projects/-other/sub")).unwrap();
        }
        std::fs::write(told.join(".claude.json"), "{}").unwrap();
        let is_kept = |file: PathBuf| keeps_conversation(std::slice::from_ref(&known), &file, &cwd);
        let own = |home: &Path| home.join("projects").join(&name).join("s.jsonl");
        assert!(is_kept(own(&known)) && is_kept(own(&told)));
        assert!(!is_kept(own(&neither)));
        for elsewhere in [
            "projects/-other/s.jsonl".to_owned(),
            "projects/-other/sub/s.jsonl".to_owned(),
            format!("projects/-other/../{name}/s.jsonl"),
            "s.jsonl".to_owned(),
        ] {
            assert!(!is_kept(known.join(&elsewhere)), "{elsewhere}");
        }
        assert!(!is_kept(PathBuf::from("s.jsonl")));
        #[cfg(unix)]
        {
            let linked = root.join("linked");
            std::os::unix::fs::symlink(&cwd, &linked).unwrap();
            assert!(keeps_conversation(
                std::slice::from_ref(&known),
                &own(&known),
                &linked
            ));
            let project = known.join("projects").join(&name);
            std::fs::remove_dir(&project).unwrap();
            std::os::unix::fs::symlink(told.join("projects").join(&name), &project).unwrap();
            assert!(!is_kept(own(&known)), "its folder is a link");
        }
    }

    #[test]
    fn the_folders_of_tasks_accounts_are_homes_too() {
        let folder = "/of/an/account/that/left/the/list";
        Accounts::of_the_app().is_of_a_task(folder);
        assert!(config_homes().contains(&PathBuf::from(folder)));
    }
}
