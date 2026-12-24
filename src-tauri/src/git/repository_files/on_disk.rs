//! What stands on disk under a changed file's name, and the stamp that tells it from any other
//! content.
//!
//! The page keeps a stamp beside what it draws, and a commit takes the file only while it still has
//! that stamp. So a stamp is made of the file's bytes: a time can be put back, and two writes can
//! share one.

use std::collections::HashMap;
use std::fs::{self, Metadata};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, PoisonError};

use confined_files::{ConfinedPath, ProbeFolder, VaultRoot, now_nanoseconds, sha256_hex};

use super::listing::{ChangedFile, How, Known, Mode};
use crate::git::document::withheld::is_reached_without_links;
use crate::git::held_files::bytes_of;
use crate::git::runner::hardened_repository;

/// A file is read whole up to this size, and a larger one only hashed.
pub(in super::super) const LARGEST_READ: u64 = 50 * 1024 * 1024;
/// A larger file's hash is kept, and taken again only when its times could hide a write.
const LARGEST_READ_EVERY_TIME: u64 = 1024 * 1024;
/// How far Git looks for a NUL, by which it calls a file binary.
const BINARY_WITHIN: u64 = 8000;
/// Hashes kept at one time; past them they are all taken anew.
const KEPT_HASHES: usize = 2_000;

/// What stands under the name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in super::super) enum OnDisk {
    Nothing,
    File(Facts),
    /// The bytes of its target, which is not followed.
    Link(Vec<u8>),
    /// The commit another repository stands on, `None` when it has none.
    Repository(Option<String>),
    /// A pipe or a device, a name reached through a link, or a file that this
    /// person may not read or that changed all the while.
    Unreadable,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(in super::super) struct Facts {
    pub(in super::super) size: u64,
    pub(in super::super) is_binary: bool,
    /// `None` for one over [`LARGEST_READ`].
    pub(in super::super) lines: Option<usize>,
    sha256: String,
}

/// One look at a file.
#[derive(Debug)]
pub(in super::super) struct Seen {
    pub(in super::super) on_disk: OnDisk,
    /// Equal only for the same content under the same mode, against the same committed content.
    /// It tells nothing of either: the key it is made with is never written down.
    pub(in super::super) stamp: String,
    /// The bytes, where the caller asked for them and the file is no larger than it said.
    pub(in super::super) bytes: Option<Vec<u8>>,
}

/// What stands under the name of `file` in the repository at `repo_root`, with its bytes when
/// there are at most `keep` of them.
pub(in super::super) fn look_at(repo_root: &Path, file: &ChangedFile, keep: u64) -> Seen {
    let place = repo_root.join(&file.path);
    let found = fs::symlink_metadata(&place);
    let mut bytes = None;
    let on_disk = match &found {
        Err(error) if is_nothing_there(error) => OnDisk::Nothing,
        Ok(_) if !is_reached_without_links(repo_root, &place) => OnDisk::Unreadable,
        Ok(found) if found.is_symlink() => fs::read_link(&place).map_or(OnDisk::Unreadable, |to| {
            OnDisk::Link(bytes_of(to.as_os_str()))
        }),
        Ok(found) if found.is_dir() && file.is_repository() => {
            OnDisk::Repository(commit_of(&place))
        }
        // The file is gone, and what the folder holds has rows of its own.
        Ok(found) if found.is_dir() => OnDisk::Nothing,
        Ok(found) if found.is_file() => match read(repo_root, file, found, keep) {
            Some((facts, kept)) => {
                bytes = kept;
                OnDisk::File(facts)
            }
            None => OnDisk::Unreadable,
        },
        Err(_) | Ok(_) => OnDisk::Unreadable,
    };
    let stamp = stamp(file, &on_disk, found.as_ref().ok());
    Seen {
        on_disk,
        stamp,
        bytes,
    }
}

fn is_nothing_there(error: &std::io::Error) -> bool {
    use std::io::ErrorKind::{NotADirectory, NotFound};
    matches!(error.kind(), NotFound | NotADirectory)
}

/// The commit another repository stands on. A folder with no `.git` would answer for this one.
fn commit_of(place: &Path) -> Option<String> {
    fs::symlink_metadata(place.join(".git")).ok()?;
    let head = hardened_repository(place).head().ok()??;
    Some(head.as_str().to_string())
}

fn stamp(file: &ChangedFile, on_disk: &OnDisk, metadata: Option<&Metadata>) -> String {
    static KEY: LazyLock<String> =
        LazyLock::new(|| format!("{}{}", uuid::Uuid::new_v4(), uuid::Uuid::new_v4()));
    let content = match on_disk {
        OnDisk::Nothing => "nothing".to_string(),
        OnDisk::File(facts) => format!("file {}", facts.sha256),
        OnDisk::Link(target) => format!("link {}", sha256_hex(target)),
        OnDisk::Repository(Some(commit)) => format!("repository {commit}"),
        // Nobody can say that it is the same the next time.
        OnDisk::Repository(None) | OnDisk::Unreadable => format!("unlike {}", uuid::Uuid::new_v4()),
    };
    // Git names the mode of a file it holds, as its settings read it; of a new one the disk does.
    let mode = match file.known {
        Known::New => metadata.map_or(file.disk_mode, mode_of),
        _ => file.disk_mode,
    };
    let conflict = file.how == How::Conflict;
    let committed = (&file.old_mode, &file.old_id, &file.old_path);
    let whole = format!("{} {content} {mode:?} {conflict} {committed:?}", *KEY);
    let mut stamp = sha256_hex(whole.as_bytes());
    stamp.truncate(32);
    stamp
}

#[cfg(unix)]
fn mode_of(metadata: &Metadata) -> Mode {
    use std::os::unix::fs::PermissionsExt;
    if metadata.is_symlink() {
        Mode::Link
    } else if metadata.permissions().mode() & 0o100 != 0 {
        Mode::Program
    } else {
        Mode::File
    }
}

#[cfg(not(unix))]
fn mode_of(metadata: &Metadata) -> Mode {
    if metadata.is_symlink() {
        Mode::Link
    } else {
        Mode::File
    }
}

/// The hashes of large files, by place, with the times they were taken under.
static HASHES: LazyLock<Mutex<HashMap<PathBuf, (ExactTimes, Facts)>>> =
    LazyLock::new(Mutex::default);

fn read(
    repo_root: &Path,
    file: &ChangedFile,
    found: &Metadata,
    keep: u64,
) -> Option<(Facts, Option<Vec<u8>>)> {
    let place = repo_root.join(&file.path);
    #[expect(clippy::disallowed_methods, reason = "the repository around the vault")]
    let root = VaultRoot::open(repo_root).ok()?;
    let confined = root.confined_file(Path::new(&file.path))?;
    let size = found.len();
    if size <= LARGEST_READ_EVERY_TIME || size <= keep {
        let bytes = confined.read_snapshot().ok()??.bytes;
        let facts = facts_of(&bytes);
        let kept = (facts.size <= keep).then_some(bytes);
        return Some((facts, kept));
    }
    let times = ExactTimes::of(found, now_nanoseconds());
    let kept = |hashes: &HashMap<PathBuf, (ExactTimes, Facts)>| {
        let (taken_under, facts) = hashes.get(&place)?;
        (Some(taken_under) == times.as_ref()).then(|| facts.clone())
    };
    if let Some(facts) = kept(&HASHES.lock().unwrap_or_else(PoisonError::into_inner)) {
        return Some((facts, None));
    }
    let facts = if size <= LARGEST_READ {
        facts_of(&confined.read_snapshot().ok()??.bytes)
    } else {
        hashed(repo_root, &file.path, &confined)?
    };
    let after = fs::symlink_metadata(&place).ok()?;
    if let Some(times) = times.filter(|times| times.are_still_those_of(&after)) {
        let mut hashes = HASHES.lock().unwrap_or_else(PoisonError::into_inner);
        if hashes.len() >= KEPT_HASHES {
            hashes.clear();
        }
        hashes.insert(place, (times, facts.clone()));
    }
    Some((facts, None))
}

#[expect(
    clippy::naive_bytecount,
    reason = "a hash of the same bytes takes far longer than this count"
)]
fn facts_of(bytes: &[u8]) -> Facts {
    let ends = bytes.iter().filter(|byte| **byte == b'\n').count();
    let is_open = bytes.last().is_some_and(|last| *last != b'\n');
    let start = usize::try_from(BINARY_WITHIN).unwrap_or(usize::MAX);
    Facts {
        size: u64::try_from(bytes.len()).unwrap_or(u64::MAX),
        is_binary: bytes.iter().take(start).any(|byte| *byte == 0),
        lines: Some(ends + usize::from(is_open)),
        sha256: sha256_hex(bytes),
    }
}

/// A file too large to hold: no more than a buffer of it is read at a time.
fn hashed(repo_root: &Path, name: &str, confined: &ConfinedPath) -> Option<Facts> {
    let start = ProbeFolder::open(repo_root)
        .and_then(|folder| folder.read_prefix(name, BINARY_WITHIN))
        .ok()?;
    let hash = confined.hash_snapshot().ok()??;
    Some(Facts {
        size: hash.stamp.size(),
        is_binary: start.contains(&0),
        lines: None,
        sha256: hash.sha256,
    })
}

/// The times of a file which prove, when they are equal later, that nobody wrote it since.
///
/// The change time is the one a program cannot put back, and it proves nothing where the disk
/// counts it in coarse steps or keeps none of its own, nor right after a write. A disk like that
/// (FAT, exFAT, an old network share) shows a change time in whole steps of 10 ms; there, and on
/// Windows, whose change time the standard library does not give, a file is read every time.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct ExactTimes {
    size: u64,
    changed_ns: i128,
    identity: (u64, u64),
}

#[cfg(unix)]
impl ExactTimes {
    pub(super) fn of(metadata: &Metadata, now_ns: i128) -> Option<Self> {
        use std::os::unix::fs::MetadataExt;
        const COARSEST_STEP: i64 = 10_000_000;
        let changed_ns =
            i128::from(metadata.ctime()) * 1_000_000_000 + i128::from(metadata.ctime_nsec());
        let is_exact = metadata.ctime_nsec() % COARSEST_STEP != 0;
        (is_exact && confined_files::is_settled_at(changed_ns, now_ns)).then(|| Self {
            size: metadata.len(),
            changed_ns,
            identity: (metadata.dev(), metadata.ino()),
        })
    }
}

#[cfg(not(unix))]
impl ExactTimes {
    pub(super) fn of(_metadata: &Metadata, _now_ns: i128) -> Option<Self> {
        None
    }
}

impl ExactTimes {
    fn are_still_those_of(&self, metadata: &Metadata) -> bool {
        Self::of(metadata, now_nanoseconds()).as_ref() == Some(self)
    }
}
