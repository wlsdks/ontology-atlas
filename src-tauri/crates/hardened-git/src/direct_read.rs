//! Reading a repository's own files without `git`, for the question most of them answer with "no":
//! whether the config names a program, and whether the index records another repository.
//!
//! `git status` starts a `git` in every submodule, and asking `git` three things about each first
//! would take longer than that. Whatever these readers do not know to the last byte they leave to
//! `git`, by answering `None`.

use std::fs;
use std::path::Path;

use crate::pre_read::read_up_to;

/// The whole file, empty when there is none; `None` when it cannot be read, is no plain file, or
/// is larger than `limit`.
pub(crate) fn read_whole(path: &Path, limit: u64) -> Option<Vec<u8>> {
    match fs::metadata(path) {
        // Opening a named pipe waits for a writer that may never come.
        Ok(found) if !found.is_file() => return None,
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            // A link to nothing is found and cannot be read.
            return fs::symlink_metadata(path).is_err().then(Vec::new);
        }
        Err(_) => return None,
    }
    let (text, over) = read_up_to(fs::File::open(path).ok()?, limit);
    (!over).then_some(text)
}

/// A `HEAD` `git` takes for one: it names a branch, or holds an object's name.
fn is_head(text: &[u8]) -> bool {
    text.starts_with(b"ref: refs/")
        || text
            .get(..40)
            .is_some_and(|name| name.iter().all(u8::is_ascii_hexdigit))
}

/// Whether `git` is sure to take this folder for a repository. False says nothing: `git` may look
/// past it to the repository around it, whose config is then the one that counts. It does so for a
/// `HEAD` that is a link to anything but a name below `refs/`.
pub(crate) fn is_surely_a_repository(git_dir: &Path) -> bool {
    // `.` inside a folder can be looked at only where the folder may be searched, as `git` asks.
    let is_open_folder = |name: &str| fs::metadata(git_dir.join(name).join(".")).is_ok();
    fs::symlink_metadata(git_dir.join("commondir")).is_err()
        && is_open_folder("objects")
        && is_open_folder("refs")
        && fs::symlink_metadata(git_dir.join("HEAD")).is_ok_and(|head| head.is_file())
        && read_whole(&git_dir.join("HEAD"), 4096).is_some_and(|text| is_head(&text))
}

/// What an index starts with: its mark, its version and how many entries follow.
const HEADER: usize = 12;
/// What an entry holds before the object it names: times, device, inode, mode, owner and size.
const STAT: usize = 40;
const MODE: usize = 24;
const OBJECT: usize = 20;
const FLAGS: usize = 2;
/// The bits of an entry's flags that say how long its path is; all set for "up to the zero".
const PATH_LENGTH: u16 = 0x0fff;
const HAS_MORE_FLAGS: u16 = 0x4000;
/// The bits of a mode that say what kind of entry it is, and the kind of a recorded repository.
const KIND: u32 = 0o170_000;
const REPOSITORY_KIND: u32 = 0o160_000;

pub(crate) fn is_repository_mode(mode: u32) -> bool {
    mode & KIND == REPOSITORY_KIND
}

fn number<const N: usize>(bytes: &[u8], at: usize) -> Option<[u8; N]> {
    bytes.get(at..at.checked_add(N)?)?.try_into().ok()
}

/// Parts of an index that record no entry: trees known from before, a resolved merge, untracked
/// files and the file monitor's answer.
const KNOWN_PARTS: [&[u8]; 4] = [b"TREE", b"REUC", b"UNTR", b"FSMN"];

/// Whether an index whose object names are SHA-1 records another repository. `None` where it says
/// so in a way only `git` follows: entries in another file, folders kept as one entry, or a second
/// account of where the entries are.
pub(crate) fn records_a_repository(index: &[u8]) -> Option<bool> {
    if index.is_empty() {
        return Some(false);
    }
    let version = u32::from_be_bytes(number(index, 4)?);
    let count = u32::from_be_bytes(number(index, 8)?);
    if !index.starts_with(b"DIRC") || !(2..=4).contains(&version) {
        return None;
    }
    let mut at = HEADER;
    let mut path_length = 0_usize;
    let mut found = false;
    for _ in 0..count {
        let mode = u32::from_be_bytes(number(index, at.checked_add(MODE)?)?);
        found |= is_repository_mode(mode);
        let mut name = at + STAT + OBJECT;
        let flags = u16::from_be_bytes(number(index, name)?);
        name += FLAGS;
        if flags & HAS_MORE_FLAGS != 0 {
            name += FLAGS;
        }
        let kept = if version == 4 {
            let (dropped, after) = variable_number(index, name)?;
            name = after;
            path_length.checked_sub(dropped)?
        } else {
            0
        };
        path_length = if flags & PATH_LENGTH == PATH_LENGTH {
            let written = index.get(name..)?.iter().position(|byte| *byte == 0)?;
            kept.checked_add(written)?
        } else {
            usize::from(flags & PATH_LENGTH)
        };
        let end = name.checked_add(path_length.checked_sub(kept)?)?;
        at = if version == 4 {
            end.checked_add(1)?
        } else {
            // Padded with one to eight zeros, so that the next entry starts at a multiple of eight.
            at + ((end - at) / 8 + 1) * 8
        };
    }
    // What follows the entries: parts with a mark, a size and that many bytes, then a checksum.
    let mut rest = index.get(at..)?;
    while rest.len() > OBJECT {
        if !KNOWN_PARTS.iter().any(|mark| rest.starts_with(mark)) {
            return None;
        }
        let size = usize::try_from(u32::from_be_bytes(number(rest, 4)?)).ok()?;
        rest = rest.get(size.checked_add(8)?..)?;
    }
    // `git` looks for this one from the end of the file, wherever the entries end.
    let second_list = index.windows(4).any(|mark| mark == b"EOIE");
    (!second_list).then_some(found)
}

/// The number of bytes an entry of version 4 drops from the path before it, and where that number
/// ends. Each byte holds seven bits, and all but the last have the eighth set.
fn variable_number(bytes: &[u8], mut at: usize) -> Option<(usize, usize)> {
    let mut value = 0_usize;
    loop {
        let byte = *bytes.get(at)?;
        at += 1;
        value = value.checked_add(usize::from(byte & 0x7f))?;
        if byte & 0x80 == 0 {
            return Some((value, at));
        }
        value = value.checked_add(1)?.checked_mul(0x80)?;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn git(repo: &Path, args: &[&str]) {
        let done = std::process::Command::new("git")
            .args(["-c", "core.autocrlf=false", "-c", "user.name=t"])
            .args(["-c", "user.email=t@example.invalid"])
            .args(args)
            .current_dir(repo)
            .status();
        assert!(done.expect("git").success(), "{args:?}");
    }

    /// Every version, a path longer than its length field, entries with more flags, paths that
    /// share a start and paths of every length modulo eight.
    #[test]
    fn an_index_is_read_as_git_wrote_it() {
        let folder = tempfile::tempdir().expect("folder");
        let repo = folder.path();
        git(repo, &["init", "-q"]);
        let index = || fs::read(repo.join(".git/index")).expect("index");
        let object = "0123456789012345678901234567890123456789";
        let record = |mode: &str, path: &str| {
            let entry = format!("{mode},{object},{path}");
            git(repo, &["update-index", "--add", "--cacheinfo", &entry]);
        };
        let long = format!("long/{}", "x".repeat(5000));
        for length in 1..20 {
            record("100644", &format!("shared/{}", "a".repeat(length)));
        }
        record("100644", &long);
        fs::write(repo.join("meant"), "").expect("file");
        for version in ["2", "3", "4"] {
            git(repo, &["update-index", "--index-version", version]);
            for more_flags in [false, true] {
                if more_flags {
                    git(repo, &["add", "--intent-to-add", "meant"]);
                }
                assert_eq!(records_a_repository(&index()), Some(false), "{version}");
                record("160000", "zz/last");
                assert_eq!(records_a_repository(&index()), Some(true), "{version}");
                git(repo, &["update-index", "--force-remove", "zz/last"]);
                git(repo, &["update-index", "--force-remove", "meant"]);
            }
        }
    }

    #[test]
    fn an_index_only_git_can_follow_is_left_to_git() {
        let folder = tempfile::tempdir().expect("folder");
        let repo = folder.path();
        git(repo, &["init", "-q"]);
        fs::write(repo.join("file"), "x").expect("file");
        git(repo, &["add", "file"]);
        let read = || records_a_repository(&fs::read(repo.join(".git/index")).expect("index"));
        assert_eq!(read(), Some(false));
        git(
            repo,
            &[
                "-c",
                "index.recordEndOfIndexEntries=true",
                "update-index",
                "--force-write-index",
            ],
        );
        assert_eq!(read(), None, "a second account of the entries");
        // `git` would take that mark for one wherever it stands, inside a path as well.
        git(repo, &["update-index", "--force-write-index"]);
        assert_eq!(read(), Some(false));
        fs::write(repo.join("EOIE"), "x").expect("file");
        git(repo, &["add", "EOIE"]);
        assert_eq!(read(), None, "the mark of one");
        git(repo, &["update-index", "--split-index"]);
        assert_eq!(read(), None, "entries in another file");
        for broken in [
            &b"DIRC"[..],
            b"DIRC\0\0\0\x05\0\0\0\0",
            b"DIRC\0\0\0\x02\0\0\0\x01",
        ] {
            assert_eq!(records_a_repository(broken), None);
        }
        assert_eq!(records_a_repository(b""), Some(false), "no index yet");
    }

    /// What `git` takes for a repository is what it says of the folder itself.
    #[test]
    fn a_folder_is_surely_a_repository_only_where_git_agrees() {
        let folder = tempfile::tempdir().expect("folder");
        git(folder.path(), &["init", "-q"]);
        let git_dir = folder.path().join(".git");
        assert!(is_surely_a_repository(&git_dir));
        for (file, text) in [("HEAD", "elsewhere"), ("commondir", "..")] {
            let before = fs::read(git_dir.join(file)).ok();
            fs::write(git_dir.join(file), text).expect("write");
            assert!(!is_surely_a_repository(&git_dir), "{file}");
            match before {
                Some(text) => fs::write(git_dir.join(file), text).expect("restore"),
                None => fs::remove_file(git_dir.join(file)).expect("restore"),
            }
        }
        assert!(is_surely_a_repository(&git_dir));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let objects = git_dir.join("objects");
            let set = |mode| fs::set_permissions(&objects, fs::Permissions::from_mode(mode));
            set(0o600).expect("chmod");
            let closed = fs::metadata(objects.join("pack")).is_err();
            let sure = is_surely_a_repository(&git_dir);
            set(0o755).expect("chmod");
            assert!(!closed || !sure, "a folder that may not be searched");
        }
        fs::rename(git_dir.join("refs"), git_dir.join("was-refs")).expect("rename");
        assert!(!is_surely_a_repository(&git_dir));
    }
}
