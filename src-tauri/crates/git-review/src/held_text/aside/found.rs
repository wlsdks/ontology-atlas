//! What an earlier run of Atlas left aside. A repository copied whole can bring a folder of this
//! name along, so nothing here is believed for its name: a link is followed at no level, and only
//! what Atlas itself would have put there is taken up.

use std::fs;
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf, Prefix};

use super::{Act, Aside, FILES, FOLDER, IN_USE};

/// The longest `.git` file that is read.
const LONGEST_POINTER: u64 = 4096;
/// No system takes a longer path.
const LONGEST_PLACE: u64 = 128 * 1024;

/// The Git folder of the worktree at `repo_root`, which no clone brings and no `git add` looks
/// into. A linked worktree and a submodule name theirs in a file.
pub(super) fn git_dir(repo_root: &Path) -> io::Result<PathBuf> {
    let place = repo_root.join(".git");
    if fs::metadata(&place)?.is_dir() {
        return Ok(place);
    }
    let pointer = pointer_in(&place)?;
    let named = pointer.trim().strip_prefix("gitdir:").map(str::trim);
    let git_dir = named.map(|named| repo_root.join(named));
    git_dir
        .filter(|git_dir| git_dir.is_dir())
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, ".git"))
}

/// Of a file alone: to open a pipe waits for whoever writes into it.
fn pointer_in(place: &Path) -> io::Result<String> {
    if !fs::metadata(place)?.is_file() {
        return Err(io::ErrorKind::NotFound.into());
    }
    let mut pointer = String::new();
    let file = fs::File::open(place)?;
    file.take(LONGEST_POINTER).read_to_string(&mut pointer)?;
    Ok(pointer)
}

/// The files that a run of Atlas left aside when it ended in the middle of an act. One that a
/// running Atlas is at is none of them, nor is one of another worktree.
pub(super) fn unfinished(repo_root: &Path) -> Vec<Aside> {
    let Ok(git_dir) = git_dir(repo_root) else {
        return Vec::new();
    };
    let entries = fs::read_dir(&git_dir);
    let entries = entries.into_iter().flatten().flatten();
    entries
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let act = act_in(&name)?;
            let folder = entry.path();
            if !is_folder(&folder) {
                return None;
            }
            let in_use = folder.join(IN_USE);
            // No link and no device, which opening could wait for.
            fs::symlink_metadata(&in_use)
                .ok()?
                .is_file()
                .then_some(())?;
            let mut in_use = fs::File::open(in_use).ok()?;
            in_use.try_lock().ok()?;
            match files_in(&folder) {
                Holds::One(_) if !is_of(&mut in_use, repo_root, &git_dir) => {
                    log::warn!("git: a file of another worktree is aside in the Git folder");
                    None
                }
                Holds::One(was_at) => {
                    Some(Aside::in_folder(repo_root, folder, was_at, act, in_use))
                }
                Holds::Nothing => {
                    drop(in_use);
                    // It ended before the file was in it, or after it was out.
                    let _ = fs::remove_dir_all(&folder);
                    None
                }
                Holds::Foreign => {
                    log::warn!("git: a folder that Atlas did not make stands in the Git folder");
                    None
                }
            }
        })
        .collect()
}

/// Whether the file was taken out of the worktree at `repo_root`: it says so, or no worktree of this
/// Git folder stands any more where it says, as after a move or in a copy.
fn is_of(in_use: &mut fs::File, repo_root: &Path, git_dir: &Path) -> bool {
    let mut noted = Vec::new();
    if in_use.take(LONGEST_PLACE).read_to_end(&mut noted).is_err() {
        return false;
    }
    if noted.is_empty() {
        // A power cut took the words. The folder that holds the Git folder itself is no guess, nor
        // is the one that Git's own record of a linked worktree names.
        let place = repo_root.join(".git");
        let linked = pointer_in(&git_dir.join("gitdir"));
        let linked = linked.map(|linked| git_dir.join(linked.trim()));
        return is_folder(&place)
            || linked.is_ok_and(|it| is_on_a_disk_of_this_computer(&it) && is_same(&it, &place));
    }
    let noted = place_of(noted);
    if noted == repo_root {
        return true;
    }
    if !is_on_a_disk_of_this_computer(&noted) {
        return false;
    }
    match self::git_dir(&noted) {
        Ok(other) => is_same(&noted, repo_root) || !is_same(&other, git_dir),
        Err(error) => error.kind() == io::ErrorKind::NotFound,
    }
}

fn is_same(one: &Path, other: &Path) -> bool {
    let real = [one, other].map(confined_files::verbatim::canonicalize);
    matches!(real, [Ok(one), Ok(other)] if one == other)
}

fn place_of(noted: Vec<u8>) -> PathBuf {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStringExt;
        std::ffi::OsString::from_vec(noted).into()
    }
    #[cfg(not(unix))]
    String::from_utf8_lossy(&noted).into_owned().into()
}

/// Whoever planted the words could name a computer of theirs, and to look there signs in to it.
fn is_on_a_disk_of_this_computer(place: &Path) -> bool {
    match place.components().next() {
        Some(Component::RootDir) => true,
        Some(Component::Prefix(prefix)) => {
            matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
        }
        _ => false,
    }
}

/// The act that a folder's name says, when it is one that [`Aside::take`] gives.
fn act_in(name: &str) -> Option<Act> {
    let (act, id) = name.strip_prefix(FOLDER)?.split_once('-')?;
    let is_id = id.len() == 32 && id.bytes().all(|byte| byte.is_ascii_hexdigit());
    Act::of_mark(act).filter(|_| is_id)
}

fn is_folder(place: &Path) -> bool {
    fs::symlink_metadata(place).is_ok_and(|found| found.is_dir())
}

pub(super) enum Holds {
    Nothing,
    /// The one file, by its path from the top of the repository.
    One(String),
    /// Something that Atlas puts in no such folder.
    Foreign,
}

/// What the folder of a file aside holds: folders with one entry each, down to a file or a link.
/// The link is the file itself then, and is never followed.
pub(super) fn files_in(folder: &Path) -> Holds {
    let mut at = folder.join(FILES);
    match fs::symlink_metadata(&at) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Holds::Nothing,
        Ok(found) if found.is_dir() => {}
        _ => return Holds::Foreign,
    }
    let mut path: Vec<String> = Vec::new();
    loop {
        let Ok(mut entries) = fs::read_dir(&at) else {
            return Holds::Foreign;
        };
        let entry = match (entries.next(), entries.next()) {
            (None, _) => return Holds::Nothing,
            (Some(Ok(entry)), None) => entry,
            _ => return Holds::Foreign,
        };
        let (Ok(name), Ok(kind)) = (entry.file_name().into_string(), entry.file_type()) else {
            return Holds::Foreign;
        };
        if is_git_folder(&name) {
            return Holds::Foreign;
        }
        path.push(name);
        at = entry.path();
        if kind.is_file() || kind.is_symlink() {
            return Holds::One(path.join("/"));
        }
        if !kind.is_dir() {
            return Holds::Foreign;
        }
    }
}

/// Whether some disk takes `name` for `.git`: macOS leaves characters out that print nothing, and
/// Windows the dots and spaces at the end, and knows a short name.
fn is_git_folder(name: &str) -> bool {
    let prints = |it: &char| !matches!(it, '\u{200c}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{206a}'..='\u{206f}' | '\u{feff}');
    let name: String = name.chars().filter(prints).collect();
    let name = name.to_lowercase();
    let name = name.split(':').next().unwrap_or_default();
    let name = name.trim_end_matches(['.', ' ']);
    name == ".git" || name.starts_with("git~")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_git_folder_is_known_by_every_name_a_disk_takes_for_it() {
        for name in [
            ".git",
            ".GIT",
            ".g\u{200c}it",
            ".git. .",
            ".git::$INDEX_ALLOCATION",
            "GIT~1",
        ] {
            assert!(is_git_folder(name), "{name}");
        }
        for name in [".gitignore", ".github", "git", "a.git"] {
            assert!(!is_git_folder(name), "{name}");
        }
    }

    #[test]
    fn no_other_computer_is_asked_whose_a_file_is() {
        let here = std::env::temp_dir();
        assert!(is_on_a_disk_of_this_computer(&here));
        for place in ["", "somewhere", "../beside"] {
            assert!(!is_on_a_disk_of_this_computer(Path::new(place)), "{place}");
        }
        #[cfg(windows)]
        for place in [
            r"\\other\share\work",
            r"\\?\UNC\other\share\work",
            r"\\.\pipe\x",
        ] {
            assert!(!is_on_a_disk_of_this_computer(Path::new(place)), "{place}");
        }
    }

    #[test]
    fn a_folder_is_an_acts_by_its_whole_name() {
        let id = "0123456789abcdef0123456789abcdef";
        assert_eq!(act_in(&format!("{FOLDER}side-{id}")), Some(Act::Side));
        for name in [
            format!("{FOLDER}side"),
            format!("{FOLDER}other-{id}"),
            format!("{FOLDER}side-{id}0"),
            format!("x{FOLDER}side-{id}"),
        ] {
            assert_eq!(act_in(&name), None, "{name}");
        }
    }
}
