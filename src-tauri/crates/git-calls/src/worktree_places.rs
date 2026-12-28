//! Where a checkout's Git folder and its worktrees lie, by the small files Git keeps there alone: it
//! starts no program and writes nothing.

use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// Administrative files hold one path or one line; anything larger is not Git's.
const ADMIN_FILE_CAP_BYTES: u64 = 4 * 1024;
pub const MAIN_CHECKOUT_ID: &str = "main";
/// Of a linked worktree whose record is a folder named as the main checkout's id. No folder's name
/// holds a `/`, and joined to the folder of the records it still leads to its own.
const LINKED_MAIN_ID: &str = "main/";

/// The id of the linked worktree whose record is the folder `record` of `<common>/worktrees`: that
/// name, but where it would be the main checkout's.
pub fn linked_id(record: String) -> String {
    if record == MAIN_CHECKOUT_ID {
        LINKED_MAIN_ID.to_string()
    } else {
        record
    }
}

/// Whether [`linked_id`] could have given `id`, so that it names one folder and leads out of none.
pub fn is_linked_id(id: &str) -> bool {
    id == LINKED_MAIN_ID
        || !matches!(id, "" | "." | ".." | MAIN_CHECKOUT_ID) && !id.contains(['/', '\\'])
}

/// The main checkout and each linked worktree Git records that lies under it or names this
/// repository's record in its own `.git` file, as the worktree read admits them: a stray record
/// cannot bring another project's session onto the page. Reads Git's small administrative files;
/// spawns no process.
pub fn worktree_folders(root: &Path) -> Vec<(PathBuf, String)> {
    let Some(common) = common_dir(root) else {
        return vec![];
    };
    // A bare repository has no main checkout: its parent is any folder of the person's.
    let main =
        main_folder(&common).map(|folder| resolve_as_far_as_it_exists(&folder.to_string_lossy()));
    let mut linked = admin_ids_by_worktree(&common)
        .into_iter()
        .filter(|(folder, id)| {
            main.as_ref().is_some_and(|main| folder.starts_with(main))
                || points_back(folder, &common, id)
        })
        .collect::<Vec<_>>();
    // Git's records have no order of their own, and a caller may show the first.
    linked.sort();
    main.map(|main| (main, MAIN_CHECKOUT_ID.to_string()))
        .into_iter()
        .chain(linked)
        .collect()
}

/// The Git folder of the checkout at `root` alone, where its `HEAD` and the log of it lie: the
/// common directory in the main checkout, and a linked worktree's own record.
pub fn checkout_dir(root: &Path) -> Option<PathBuf> {
    let common = common_dir(root)?;
    let Some(pointer) = read_admin_file(&root.join(".git")) else {
        return Some(common);
    };
    let record = root.join(pointer.trim().strip_prefix("gitdir:")?.trim());
    confined_files::verbatim::canonicalize(record).ok()
}

/// `.git` is the common directory in the main checkout; in a linked worktree it is a file naming
/// that worktree's record, whose `commondir` leads back.
pub fn common_dir(root: &Path) -> Option<PathBuf> {
    let dot_git = root.join(".git");
    let meta = std::fs::symlink_metadata(&dot_git).ok()?;
    if meta.is_dir() {
        return is_git_directory(&dot_git).then_some(dot_git);
    }
    let pointer = read_admin_file(&dot_git)?;
    let record = root.join(pointer.trim().strip_prefix("gitdir:")?.trim());
    let common = read_admin_file(&record.join("commondir"))?;
    let common = confined_files::verbatim::canonicalize(record.join(common.trim())).ok()?;
    is_git_directory(&common).then_some(common)
}

/// Git's own test for a repository folder: a `HEAD` file beside `objects` and `refs`. A folder
/// that fails it is no repository, and Git run inside would climb to an enclosing one.
fn is_git_directory(dir: &Path) -> bool {
    let is = |name: &str, dir_expected: bool| {
        std::fs::symlink_metadata(dir.join(name)).is_ok_and(|meta| {
            if dir_expected {
                meta.is_dir()
            } else {
                meta.is_file()
            }
        })
    };
    is("HEAD", false) && is("objects", true) && is("refs", true)
}

/// The main checkout is the folder holding the common `.git` directory; a bare repository has none.
pub fn main_folder(common: &Path) -> Option<PathBuf> {
    if common.file_name()? != ".git" {
        return None;
    }
    common.parent().map(Path::to_path_buf)
}

/// `<common>/worktrees/<id>/gitdir` names `<worktree>/.git`; this maps each worktree back to its id.
pub fn admin_ids_by_worktree(common_dir: &Path) -> HashMap<PathBuf, String> {
    let Ok(entries) = std::fs::read_dir(common_dir.join("worktrees")) else {
        return HashMap::new();
    };
    entries
        .flatten()
        // Git makes a folder; a link could lead to another repository's record.
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .filter_map(|entry| {
            let id = linked_id(entry.file_name().to_string_lossy().into_owned());
            let gitdir = read_admin_file(&entry.path().join("gitdir"))?;
            let worktree = Path::new(gitdir.trim())
                .parent()?
                .to_string_lossy()
                .into_owned();
            Some((resolve_as_far_as_it_exists(&worktree), id))
        })
        .collect()
}

/// A worktree outside the chosen folder counts only when its `.git` file names this repository's
/// record for it, so a stray record cannot pull an unrelated folder onto the screen.
pub fn points_back(worktree: &Path, common_dir: &Path, id: &str) -> bool {
    let Some(text) = read_admin_file(&worktree.join(".git")) else {
        return false;
    };
    let Some(target) = text.trim().strip_prefix("gitdir:") else {
        return false;
    };
    let expected = common_dir.join("worktrees").join(id);
    resolve_as_far_as_it_exists(target.trim())
        == resolve_as_far_as_it_exists(&expected.to_string_lossy())
}

/// The canonical path, or for a folder that is gone, its nearest existing ancestor's canonical
/// path with the rest joined on, so a removed worktree compares in the same spelling as live ones
/// (Windows canonical paths are `\\?\C:\...`, Git's listing `C:/...`).
pub fn resolve_as_far_as_it_exists(path: &str) -> PathBuf {
    let path = PathBuf::from(path);
    if let Ok(canonical) = confined_files::verbatim::canonicalize(&path) {
        return canonical;
    }
    let mut rest = Vec::new();
    let mut current = path.as_path();
    while let Some(parent) = current.parent() {
        rest.extend(current.file_name());
        if let Ok(canonical) = confined_files::verbatim::canonicalize(parent) {
            return rest
                .iter()
                .rev()
                .fold(canonical, |joined, part| joined.join(part));
        }
        current = parent;
    }
    path
}

pub fn modified(path: &Path) -> Option<SystemTime> {
    std::fs::symlink_metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
}

/// Reads a small file without following a link at its last component.
pub fn read_admin_file(path: &Path) -> Option<String> {
    let file = open_regular_no_follow(path)?;
    let mut text = String::new();
    file.take(ADMIN_FILE_CAP_BYTES + 1)
        .read_to_string(&mut text)
        .ok()?;
    (text.len() as u64 <= ADMIN_FILE_CAP_BYTES).then_some(text)
}

/// A regular file, opened without waiting: a pipe planted where Git keeps a file blocks a plain
/// open until something writes to it, and the read would never return.
pub fn open_regular_no_follow(path: &Path) -> Option<File> {
    let file = open_no_follow(path).ok()?;
    file.metadata().ok()?.is_file().then_some(file)
}

#[cfg(unix)]
fn open_no_follow(path: &Path) -> std::io::Result<File> {
    use std::os::unix::fs::OpenOptionsExt;
    OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
}

#[cfg(not(unix))]
fn open_no_follow(path: &Path) -> std::io::Result<File> {
    if std::fs::symlink_metadata(path)?.file_type().is_symlink() {
        return Err(std::io::Error::other("symlink"));
    }
    OpenOptions::new().read(true).open(path)
}
