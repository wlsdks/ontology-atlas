use super::*;
use std::collections::{HashMap, HashSet};

type Closures<'a> = (
    Box<dyn Fn(&Path) -> bool + 'a>,
    Box<dyn Fn(&Path) -> Vec<String> + 'a>,
    Box<dyn Fn(&Path) -> Option<String> + 'a>,
);

fn disk_with<'a>(
    files: &'a HashSet<PathBuf>,
    dirs: &'a HashMap<PathBuf, Vec<String>>,
) -> Closures<'a> {
    (
        Box::new(move |path| files.contains(path)),
        Box::new(move |path| dirs.get(path).cloned().unwrap_or_default()),
        Box::new(|_| None),
    )
}

#[test]
fn path_entries_come_before_our_guesses() {
    // The user's shell choice beats our guesses.
    let files = HashSet::new();
    let dirs = HashMap::new();
    let (is_exec, list, read) = disk_with(&files, &dirs);
    let disk = Disk {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
    };
    let path = std::env::join_paths([PathBuf::from("/from/path")]).unwrap();
    let out = program_folders(Some(Path::new("/home/me")), Some(&path), &disk);
    assert_eq!(out.first(), Some(&PathBuf::from("/from/path")));
    assert!(out.len() > 1, "well-known locations must be appended");
}

#[test]
fn nvm_versions_are_offered_newest_first() {
    // String sorting would put v9 after v24.
    let files = HashSet::new();
    let mut dirs = HashMap::new();
    dirs.insert(
        PathBuf::from("/home/me/.nvm/versions/node"),
        vec![
            "v9.11.2".into(),
            "v24.16.0".into(),
            "v20.11.1".into(),
            "not-a-version".into(),
        ],
    );
    let (is_exec, list, read) = disk_with(&files, &dirs);
    let disk = Disk {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
    };
    let out = nvm_bin_dirs(Path::new("/home/me"), &disk);
    assert_eq!(
        out,
        vec![
            PathBuf::from("/home/me/.nvm/versions/node/v24.16.0/bin"),
            PathBuf::from("/home/me/.nvm/versions/node/v20.11.1/bin"),
            PathBuf::from("/home/me/.nvm/versions/node/v9.11.2/bin"),
        ],
        "versions sort numerically descending and non-version names are dropped"
    );
}

/// The nvm default beats the newest, or the adapter runs on a different Node.
#[test]
fn the_nvm_default_alias_wins_over_the_newest_version() {
    let files: HashSet<PathBuf> = [
        "/home/me/.nvm/versions/node/v20.11.1/bin/npx",
        "/home/me/.nvm/versions/node/v24.16.0/bin/npx",
    ]
    .iter()
    .map(PathBuf::from)
    .collect();
    let mut dirs = HashMap::new();
    dirs.insert(
        PathBuf::from("/home/me/.nvm/versions/node"),
        vec!["v20.11.1".into(), "v24.16.0".into()],
    );
    let alias = PathBuf::from("/home/me/.nvm/alias/default");
    let is_exec = |p: &Path| files.contains(p);
    let list = |p: &Path| dirs.get(p).cloned().unwrap_or_default();
    let read = |p: &Path| {
        if p == alias.as_path() {
            Some("v20.11.1\n".to_string())
        } else {
            None
        }
    };
    let disk = Disk {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
    };
    let out = nvm_bin_dirs(Path::new("/home/me"), &disk);
    assert_eq!(
        out.first(),
        Some(&PathBuf::from("/home/me/.nvm/versions/node/v20.11.1/bin")),
        "the default version must come first"
    );
}

#[test]
fn a_missing_program_is_none_instead_of_a_guessed_path() {
    let files = HashSet::new();
    let dirs = HashMap::new();
    let (is_exec, list, read) = disk_with(&files, &dirs);
    let disk = Disk {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
    };
    assert_eq!(
        find_program("claude", &[PathBuf::from("/usr/bin")], &disk),
        None
    );
}

/// A `claude` planted in a project's packages is never found, so detection and the sign-in never
/// run it, even when no other one exists.
#[test]
fn a_program_in_a_projects_packages_is_never_found() {
    let package_bin = std::env::temp_dir()
        .join("project")
        .join("node_modules")
        .join(".bin");
    let own_bin = std::env::temp_dir().join("own-bin");
    let disk = Disk {
        is_executable: &|path| path.starts_with(&package_bin),
        list_dir: &|_| Vec::new(),
        read_text: &|_| None,
    };
    let path = std::env::join_paths([&package_bin, &own_bin]).unwrap();
    let dirs = program_folders(None, Some(&path), &disk);
    assert_eq!(dirs.first(), Some(&own_bin));
    assert_eq!(find_program("claude", &dirs, &disk), None);
}

/// Fed directly: `program_folders` already drops rootless entries, so only this
/// clause stops a drive-less Windows entry (`\tools\bin`), which resolves against
/// whatever drive the working folder sits on.
#[test]
fn the_git_search_path_keeps_only_absolute_entries_outside_node_modules_bin() {
    let absolute = std::env::temp_dir().join("atlas-tools").join("bin");
    let mut dirs = vec![
        PathBuf::from("relative").join("bin"),
        std::env::temp_dir()
            .join("project")
            .join("node_modules")
            .join(".bin"),
        absolute.clone(),
    ];
    if cfg!(windows) {
        dirs.insert(0, PathBuf::from(r"\tools\bin"));
    }
    let joined = path_without_relative_or_node_modules_bin(&dirs);
    let entries: Vec<PathBuf> = std::env::split_paths(&joined).collect();
    assert_eq!(entries, vec![absolute]);
}
