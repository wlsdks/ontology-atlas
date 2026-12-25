//! Reading a repository's own files without `git`, for the question most of them answer with "no":
//! whether the config names a program, and whether the index records another repository.
//!
//! `git status` starts a `git` in every submodule, and asking `git` three things about each first
//! would take longer than that. Whatever these readers do not know to the last byte they leave to
//! `git`, by answering `None`.

use std::collections::HashSet;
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
/// Among the further flags: the file is meant to be absent from the disk.
const IS_SKIPPED: u16 = 0x4000;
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

/// What an index whose object names are SHA-1 says.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct IndexRead<'a> {
    pub(crate) records_a_repository: bool,
    /// As a sparse checkout does: `git` takes that mark away where it finds the file all the same.
    pub(crate) skips_a_file: bool,
    /// Every folder with a file of the index below it, but the outermost.
    pub(crate) folders: HashSet<Vec<u8>>,
    /// The latest second in which a file, as the index knows it, was changed.
    pub(crate) last_change: u64,
    /// The part on untracked files.
    pub(crate) untracked: Option<&'a [u8]>,
}

/// `None` where the index says so in a way only `git` follows: entries in another file, folders kept
/// as one entry, or a second account of where the entries are.
pub(crate) fn read_index(index: &[u8]) -> Option<IndexRead<'_>> {
    let mut read = IndexRead::default();
    if index.is_empty() {
        return Some(read);
    }
    let version = u32::from_be_bytes(number(index, 4)?);
    let count = u32::from_be_bytes(number(index, 8)?);
    if !index.starts_with(b"DIRC") || !(2..=4).contains(&version) {
        return None;
    }
    let mut at = HEADER;
    let mut path: Vec<u8> = Vec::new();
    let mut last_folder: Vec<u8> = Vec::new();
    for _ in 0..count {
        let changed = u32::from_be_bytes(number(index, at)?);
        read.last_change = read.last_change.max(u64::from(changed));
        let mode = u32::from_be_bytes(number(index, at.checked_add(MODE)?)?);
        read.records_a_repository |= is_repository_mode(mode);
        let mut name = at + STAT + OBJECT;
        let flags = u16::from_be_bytes(number(index, name)?);
        name += FLAGS;
        if flags & HAS_MORE_FLAGS != 0 {
            read.skips_a_file |= u16::from_be_bytes(number(index, name)?) & IS_SKIPPED != 0;
            name += FLAGS;
        }
        let kept = if version == 4 {
            let (dropped, after) = variable_number(index, name)?;
            name = after;
            path.len().checked_sub(dropped)?
        } else {
            0
        };
        let written = if flags & PATH_LENGTH == PATH_LENGTH {
            index.get(name..)?.iter().position(|byte| *byte == 0)?
        } else {
            usize::from(flags & PATH_LENGTH).checked_sub(kept)?
        };
        let end = name.checked_add(written)?;
        path.truncate(kept);
        path.extend(index.get(name..end)?);
        if let Some(folder) = folder_of(&path)
            && folder != last_folder
        {
            last_folder = folder.to_vec();
            let mut above = Some(folder);
            while let Some(folder) = above.filter(|folder| !read.folders.contains(*folder)) {
                read.folders.insert(folder.to_vec());
                above = folder_of(folder);
            }
        }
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
        let end = size.checked_add(8)?;
        if rest.starts_with(b"UNTR") {
            read.untracked = rest.get(8..end);
        }
        rest = rest.get(end..)?;
    }
    // `git` looks for this one from the end of the file, wherever the entries end.
    let second_list = index.windows(4).any(|mark| mark == b"EOIE");
    (!second_list).then_some(read)
}

fn folder_of(path: &[u8]) -> Option<&[u8]> {
    path.get(..path.iter().rposition(|byte| *byte == b'/')?)
}

/// What the part on untracked files holds of a file: times, device, inode, owner and size.
const UNTRACKED_STAT: usize = 36;

/// The folders whose untracked files `git` remembers, but the outermost, and whether one of the names
/// it remembers in them is another repository. `None` where this is not read as it was written
/// (gitformat-index(5), "Untracked cache").
pub(crate) fn remembered_folders(untracked: &[u8]) -> Option<(Vec<Vec<u8>>, bool)> {
    let (places, mut at) = variable_number(untracked, 0)?;
    // Where the memory holds, the two lists of ignored names, flags, and those lists' own names.
    at = at.checked_add(places)?;
    at = at.checked_add(2 * UNTRACKED_STAT + 4 + 2 * OBJECT)?;
    let (_, after) = ended_name(untracked, at)?;
    let (count, mut at) = variable_number(untracked, after)?;
    let mut folders = Vec::new();
    let mut holds_a_repository = false;
    // Each folder above, and how many of those in it are still to come.
    let mut above: Vec<(Vec<u8>, usize)> = Vec::new();
    for _ in 0..count {
        let (names, after) = variable_number(untracked, at)?;
        let (below, after) = variable_number(untracked, after)?;
        let (name, after) = ended_name(untracked, after)?;
        at = after;
        for _ in 0..names {
            let (name, after) = ended_name(untracked, at)?;
            holds_a_repository |= name.ends_with(b"/");
            at = after;
        }
        while above.last().is_some_and(|(_, to_come)| *to_come == 0) {
            above.pop();
        }
        let mut path = Vec::new();
        if let Some((folder, to_come)) = above.last_mut() {
            *to_come -= 1;
            path.clone_from(folder);
            path.extend(name);
            folders.push(path.clone());
            path.push(b'/');
        } else if !folders.is_empty() || !name.is_empty() {
            return None;
        }
        above.push((path, below));
    }
    let is_whole = above.iter().all(|(_, to_come)| *to_come == 0);
    is_whole.then_some((folders, holds_a_repository))
}

/// The name that starts here, and what follows the zero after it.
fn ended_name(bytes: &[u8], at: usize) -> Option<(&[u8], usize)> {
    let rest = bytes.get(at..)?;
    let length = rest.iter().position(|byte| *byte == 0)?;
    Some((rest.get(..length)?, at.checked_add(length)?.checked_add(1)?))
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
                let read = index();
                let read = read_index(&read).expect(version);
                assert!(!read.records_a_repository, "{version}");
                let folders: HashSet<Vec<u8>> = ["long", "shared"].map(Into::into).into();
                assert_eq!(read.folders, folders, "{version}");
                record("160000", "zz/last");
                let read = index();
                assert!(read_index(&read).expect(version).records_a_repository);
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
        let read = || {
            let index = fs::read(repo.join(".git/index")).expect("index");
            read_index(&index).map(|read| read.records_a_repository)
        };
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
            assert_eq!(read_index(broken), None);
        }
        assert_eq!(read_index(b""), Some(IndexRead::default()), "no index yet");
    }

    #[test]
    fn the_folders_git_remembers_are_read_as_it_wrote_them() {
        let folder = tempfile::tempdir().expect("folder");
        let repo = folder.path();
        git(repo, &["init", "-q"]);
        for made in ["a/b/c", "a/d", "e/f/g/h", "empty/in", "kept", "k/l"] {
            fs::create_dir_all(repo.join(made)).expect("folder");
        }
        for file in [
            "a/b/c/one",
            "a/new",
            "e/f/g/h/two",
            "kept/three",
            "kept/new",
        ] {
            fs::write(repo.join(file), "x").expect("file");
        }
        git(repo, &["add", "kept/three", "a/b/c/one"]);
        let remembered = || {
            let all = [
                "-c",
                "status.showUntrackedFiles=all",
                "-c",
                "core.untrackedCache=true",
            ];
            git(repo, &[&all[..], &["status", "-uall"]].concat());
            let index = fs::read(repo.join(".git/index")).expect("index");
            let read = read_index(&index).expect("an index");
            let (folders, holds_one) =
                remembered_folders(read.untracked.expect("a memory")).expect("folders");
            let folders: std::collections::BTreeSet<_> = folders
                .into_iter()
                .map(|name| String::from_utf8(name).expect("text"))
                .collect();
            (folders, holds_one, read.last_change)
        };
        let made = [
            "a", "a/b", "a/b/c", "a/d", "e", "e/f", "e/f/g", "e/f/g/h", "empty", "empty/in", "k",
            "k/l", "kept",
        ];
        let (folders, holds_one, last_change) = remembered();
        assert_eq!(folders, made.map(String::from).into());
        assert!(!holds_one);
        let now = std::time::SystemTime::UNIX_EPOCH
            .elapsed()
            .expect("a clock");
        assert!((now.as_secs() - 60..=now.as_secs()).contains(&last_change));

        git(&repo.join("k/l"), &["init", "-q"]);
        fs::write(repo.join("k/new"), "x").expect("file");
        assert!(remembered().1, "one of the names is a repository");
        assert_eq!(remembered_folders(b""), None);
        assert_eq!(remembered_folders(&[0; 118]), None);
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
