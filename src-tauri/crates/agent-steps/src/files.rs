//! One file of a worktree, read and written whole.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a file of the worktree is put back with its link or its right to run, after its folder was found behind no link"
)]

use std::fs;
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};

use confined_files::{
    FileStamp, epoch_milliseconds, remove_empty_folder, where_it_leads, write_file_durably_with,
};
use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization as _;

pub const MOST_OF_A_FILE: u64 = 8 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FileKind {
    Plain,
    Executable,
    Link,
}

/// What stands under a name. A link is its target.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Stands {
    NoFile,
    File {
        kind: FileKind,
        bytes: Vec<u8>,
    },
    /// Too large, or the system did not hand it over.
    NotRead {
        kind: FileKind,
    },
}

impl Stands {
    pub(crate) fn file(&self) -> Option<(FileKind, &[u8])> {
        match self {
            Self::File { kind, bytes } => Some((*kind, bytes)),
            Self::NoFile | Self::NotRead { .. } => None,
        }
    }

    pub(crate) fn bytes(&self) -> Option<&[u8]> {
        self.file().map(|(_, bytes)| bytes)
    }
}

fn kind_of(facts: &fs::Metadata) -> FileKind {
    if facts.is_symlink() {
        return FileKind::Link;
    }
    #[cfg(unix)]
    if std::os::unix::fs::PermissionsExt::mode(&facts.permissions()) & 0o100 != 0 {
        return FileKind::Executable;
    }
    FileKind::Plain
}

/// Whether the folder that holds `path` is in the worktree itself, behind no link.
fn lies_in(top: &Path, path: &Path) -> bool {
    let Some(folder) = path.parent() else {
        return false;
    };
    let mut there = folder;
    while fs::symlink_metadata(there).is_err() {
        let Some(above) = there.parent() else {
            return false;
        };
        there = above;
    }
    let Ok(below) = there.strip_prefix(top) else {
        return false;
    };
    let (leads, top) = (where_it_leads(there), where_it_leads(top));
    leads.is_some() && leads == top.map(|top| top.join(below))
}

pub(crate) fn stands(top: &Path, name: &str) -> Stands {
    let path = top.join(name);
    let facts = match fs::symlink_metadata(&path) {
        Ok(facts) if facts.is_dir() => return Stands::NoFile,
        Ok(facts) => facts,
        Err(error)
            if matches!(
                error.kind(),
                io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
            ) =>
        {
            return Stands::NoFile;
        }
        Err(_) => {
            return Stands::NotRead {
                kind: FileKind::Plain,
            };
        }
    };
    let kind = kind_of(&facts);
    if !lies_in(top, &path) || facts.len() > MOST_OF_A_FILE {
        return Stands::NotRead { kind };
    }
    let read = match kind {
        FileKind::Link => {
            fs::read_link(&path).map(|target| target.into_os_string().into_encoded_bytes())
        }
        _ if !facts.is_file() => return Stands::NotRead { kind },
        _ => fs::read(&path),
    };
    match read {
        Ok(bytes) if bytes.len() as u64 <= MOST_OF_A_FILE => Stands::File { kind, bytes },
        Err(error) if error.kind() == io::ErrorKind::NotFound => Stands::NoFile,
        Ok(_) | Err(_) => Stands::NotRead { kind },
    }
}

pub(crate) fn stamp(top: &Path, name: &str) -> Option<FileStamp> {
    FileStamp::of_name(&top.join(name)).ok()
}

pub(crate) fn is_there(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok()
}

/// Whether something stood in the file at `at`, in milliseconds since 1970, under this name or another. A
/// disk that keeps too little of that answers yes rather than no.
pub(crate) fn stood_at(top: &Path, name: &str, at: i64) -> bool {
    let Ok(facts) = fs::symlink_metadata(top.join(name)) else {
        return false;
    };
    let was_made = facts.created().map(epoch_milliseconds);
    // Unix alone has a time that no program can set, and so no new file says that it is old by it.
    let is_older = cfg!(unix) && !changed_since(top, name, at);
    was_made.is_ok_and(|made| made < at) || is_older
}

/// When the file was written, renamed or made last, in milliseconds since 1970, where it is there.
pub(crate) fn changed_at(top: &Path, name: &str) -> Option<i64> {
    let facts = fs::symlink_metadata(top.join(name)).ok()?;
    #[cfg(unix)]
    let at = {
        use std::os::unix::fs::MetadataExt as _;
        Some(facts.ctime() * 1_000 + facts.ctime_nsec() / 1_000_000)
    };
    #[cfg(not(unix))]
    let at = facts.modified().ok().map(epoch_milliseconds);
    at
}

/// Whether the file was written, renamed or made at `at` or later.
pub(crate) fn changed_since(top: &Path, name: &str, at: i64) -> bool {
    // One that is gone tells nothing of when it went.
    changed_at(top, name).is_none_or(|changed| changed >= at)
}

/// Whether nothing under this name was written, renamed or taken away at `at` or later, nor a folder above it. Says
/// no where nobody can tell.
pub(crate) fn is_untouched_since(top: &Path, name: &str, at: i64) -> bool {
    // A file that is gone is told of by the folder it lay in, and one that came with its folder by that.
    let names = Path::new(name).ancestors().filter_map(Path::to_str);
    let mut changes = names.filter_map(|name| changed_at(top, name));
    // Unix alone has a time that no program can set.
    cfg!(unix) && changes.all(|changed| changed < at)
}

/// The topmost folder above the file that was made at `at` or later.
pub(crate) fn folder_made_since(top: &Path, name: &str, at: i64) -> Option<String> {
    folders_of(name).find_map(|folder| {
        let facts = fs::symlink_metadata(top.join(folder)).ok()?;
        let made = epoch_milliseconds(facts.created().ok()?);
        (made >= at).then(|| folder.to_owned())
    })
}

/// The topmost folder above the file that is not there.
pub(crate) fn folder_missing(top: &Path, name: &str) -> Option<String> {
    let is_missing = |folder: &&str| fs::symlink_metadata(top.join(folder)).is_err();
    folders_of(name).find(is_missing).map(str::to_owned)
}

/// Each folder above `name`, the topmost first.
fn folders_of(name: &str) -> impl Iterator<Item = &str> {
    name.match_indices('/').map(|(at, _)| &name[..at])
}

/// Who may read and write the file, as Unix numbers it.
#[cfg(unix)]
pub(crate) fn rights(top: &Path, name: &str) -> Option<u32> {
    let facts = fs::symlink_metadata(top.join(name)).ok()?;
    let mode = std::os::unix::fs::PermissionsExt::mode(&facts.permissions());
    facts.is_file().then_some(mode & 0o777)
}

#[cfg(not(unix))]
pub(crate) fn rights(_: &Path, _: &str) -> Option<u32> {
    None
}

/// The names right in `folder`, `most` at the most.
/// What lies right in a folder, a folder with a slash at its end. A link is none.
pub(crate) fn entries_in(folder: &Path, most: usize) -> Vec<String> {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    let names = entries.map(|entry| {
        let is_folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
        let end = if is_folder { "/" } else { "" };
        format!("{}{end}", entry.file_name().to_string_lossy())
    });
    names.take(most).collect()
}

/// Whether the disk takes `a.txt` and `A.txt` for one name.
pub(crate) fn folds_names(top: &Path) -> bool {
    fs::symlink_metadata(top.join(".GIT")).is_ok()
}

/// How a disk that folds names compares them.
pub(crate) fn folded(name: &str) -> String {
    name.nfc().flat_map(char::to_lowercase).nfc().collect()
}

/// Whether what stands under `name` has a name of another case, and so may be another file to Git.
pub(crate) fn is_spelled_otherwise(top: &Path, name: &str) -> bool {
    if !folds_names(top) {
        return false;
    }
    let mut folder = top.to_path_buf();
    name.split('/').any(|part| {
        let entries = fs::read_dir(&folder);
        folder.push(part);
        let Ok(entries) = entries else {
            return false;
        };
        let names = entries
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().into_owned());
        has_another_case(part, names)
    })
}

/// Whether one of `names` differs from `part` by its case alone, and none is the same.
fn has_another_case(part: &str, names: impl Iterator<Item = String>) -> bool {
    let (wanted, fold): (String, String) = (part.nfc().collect(), folded(part));
    let mut has_another = false;
    for name in names {
        if name.nfc().eq(wanted.chars()) {
            return false;
        }
        has_another |= folded(&name) == fold;
    }
    has_another
}

/// How a file is put, beside what it holds.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Around {
    /// For a file that is made again.
    pub(crate) rights: Option<u32>,
    /// The topmost folder that goes with the file once it is empty.
    pub(crate) made_folder: Option<String>,
}

/// Puts `next` where `now` stands. An error where something else stands there by now, which stays.
pub(crate) fn put(
    top: &Path,
    name: &str,
    now: &Stands,
    next: &Stands,
    around: &Around,
) -> io::Result<()> {
    let path = top.join(name);
    let still = || {
        let is_same = lies_in(top, &path) && stands(top, name) == *now;
        is_same
            .then_some(())
            .ok_or_else(|| io::Error::other("another program changed the file"))
    };
    match next {
        Stands::NotRead { .. } => Err(io::ErrorKind::Unsupported.into()),
        Stands::NoFile => {
            still()?;
            fs::remove_file(&path)?;
            if let Some(made) = &around.made_folder {
                remove_empty_above(&top.join(made), &path);
            }
            Ok(())
        }
        Stands::File {
            kind: FileKind::Link,
            bytes,
        } => {
            still()?;
            make_folder_of(&path)?;
            if *now != Stands::NoFile {
                fs::remove_file(&path)?;
            }
            link(bytes, &path)
        }
        Stands::File { kind, bytes } => {
            still()?;
            make_folder_of(&path)?;
            let mode = mode_for(&path, *kind, around.rights);
            write_file_durably_with(
                &path,
                |file| {
                    set_mode(file, mode)?;
                    file.write_all(bytes)
                },
                still,
            )
            .map(drop)
        }
    }
}

fn make_folder_of(path: &Path) -> io::Result<()> {
    path.parent().map_or(Ok(()), fs::create_dir_all)
}

/// Up to `made` and that as well.
fn remove_empty_above(made: &Path, path: &Path) {
    let mut folder = path.parent().map(PathBuf::from);
    while let Some(empty) = folder.filter(|folder| folder.starts_with(made)) {
        if remove_empty_folder(&empty).is_err() {
            return;
        }
        folder = empty.parent().map(PathBuf::from);
    }
}

#[cfg(unix)]
fn link(target: &[u8], path: &Path) -> io::Result<()> {
    let target = std::os::unix::ffi::OsStrExt::from_bytes(target);
    std::os::unix::fs::symlink::<&std::ffi::OsStr, _>(target, path)
}

#[cfg(not(unix))]
fn link(_: &[u8], _: &Path) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}

/// The rights of the file that stands there, or that stood there before, but for the one to run it.
#[cfg(unix)]
fn mode_for(path: &Path, kind: FileKind, before: Option<u32>) -> u32 {
    let standing = fs::symlink_metadata(path)
        .ok()
        .filter(fs::Metadata::is_file);
    let standing =
        standing.map(|facts| std::os::unix::fs::PermissionsExt::mode(&facts.permissions()));
    let mode = standing.or(before).unwrap_or(0o644) & 0o777;
    if kind == FileKind::Executable {
        // Whoever may read it may run it.
        mode | ((mode & 0o444) >> 2)
    } else {
        mode & !0o111
    }
}

#[cfg(not(unix))]
fn mode_for(_: &Path, _: FileKind, _: Option<u32>) -> u32 {
    0
}

#[cfg(unix)]
fn set_mode(file: &fs::File, mode: u32) -> io::Result<()> {
    file.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(mode))
}

#[cfg(not(unix))]
#[expect(
    clippy::unnecessary_wraps,
    reason = "elsewhere there are rights to set"
)]
fn set_mode(_: &fs::File, _: u32) -> io::Result<()> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn whatever_changes_what_stands_under_a_name_is_seen_by_its_times() {
        let top = tempfile::tempdir().unwrap();
        let top = top.path();
        let text = |name: &str, text: &str| fs::write(top.join(name), text).unwrap();
        for folder in ["in", "other"] {
            fs::create_dir(top.join(folder)).unwrap();
            text(&format!("{folder}/a.txt"), folder);
        }
        text("aside.txt", "aside");
        let now = || epoch_milliseconds(std::time::SystemTime::now());
        let is_seen = |change: &dyn Fn()| {
            std::thread::sleep(std::time::Duration::from_millis(40));
            let at = now() - 20;
            let names = ["in/a.txt", "in/none.txt"];
            assert!(names.iter().all(|name| is_untouched_since(top, name, at)));
            change();
            !is_untouched_since(top, names[0], at)
        };
        let renames = |from: &str, to: &str| fs::rename(top.join(from), top.join(to)).unwrap();
        assert!(is_seen(&|| text("in/a.txt", "more")));
        assert!(is_seen(&|| renames("aside.txt", "in/a.txt")));
        assert!(is_seen(&|| {
            renames("in", "was");
            renames("other", "in");
        }));
        assert!(is_seen(&|| fs::remove_file(top.join("in/a.txt")).unwrap()));
    }

    #[test]
    fn a_name_of_another_case_is_another_and_one_of_other_pieces_is_not() {
        let has = |names: &[&str]| {
            let names = names.iter().map(|name| (*name).to_owned());
            has_another_case("\u{ac00}Ab", names)
        };
        assert!(has(&["\u{ac00}aB", "other"]));
        // The same Korean letter in two pieces, as a Mac may give it.
        assert!(!has(&["\u{1100}\u{1161}Ab"]));
        assert!(!has(&["\u{ac00}aB", "\u{ac00}Ab"]));
        assert!(!has(&["other"]));
        assert_eq!(folded("\u{1100}\u{1161}Ab"), folded("\u{ac00}aB"));
    }
}
