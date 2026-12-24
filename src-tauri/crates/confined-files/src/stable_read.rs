//! A vault file read as one snapshot: its bytes, and the facts of the very file those bytes came
//! from.
//!
//! A call that opens a file, reads it, and then asks the path for its modification time can pair
//! bytes with a time that belongs to a later version, because an editor wrote in between. Here the
//! file is opened once and asked for its facts on the open handle before and after the read; the
//! facts must be equal, or the read starts again (at most [`MAX_ATTEMPTS`] times in all).
//!
//! The open never blocks (`O_NONBLOCK` on Unix), and what is not a regular file (a pipe, a device,
//! a folder) is reported as absent, so a pipe planted under a name ending in `.md` cannot hang a
//! read that lists the vault.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

use crate::memory_folder::{HeldFile, held_at, held_file};
use crate::modified_time::ModifiedTime;
use crate::os_error::OsErrorCode;
use crate::plain_file::{self, FileFacts};
use crate::source_snapshot::{hex_digest, sha256_of_stream};

/// How many times a file that changes while it is read is read again before the read gives up.
pub const MAX_ATTEMPTS: usize = 3;

/// The facts of a file that tell whether it is still the version that was read. Equal stamps of
/// one path mean the same device, inode, size and times; a file written and renamed in place
/// changes at least one of them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct FileStamp {
    size: u64,
    modified_ns: i128,
    changed_ns: i128,
    identity: (u64, u64),
}

impl FileStamp {
    pub(crate) fn of(facts: FileFacts) -> Self {
        Self {
            size: facts.size,
            modified_ns: facts.modified_ns,
            changed_ns: facts.changed_ns,
            identity: facts.identity,
        }
    }

    /// The stamp of whatever stands at `path` on the disk: a folder or a link has one of its own, and
    /// no link is followed.
    pub fn of_name(path: &Path) -> io::Result<Self> {
        plain_file::facts_of_name(path).map(Self::of)
    }

    /// The stamp of a file held in memory (`memory_folder.rs`): settled at its own time, and a new
    /// identity for each write, as a file written anew on disk gets.
    pub(crate) fn held(size: u64, modified_ns: i128, identity: (u64, u64)) -> Self {
        Self {
            size,
            modified_ns,
            changed_ns: modified_ns,
            identity,
        }
    }

    pub fn size(self) -> u64 {
        self.size
    }

    /// Which file this is, whatever it holds: the same for each of its names, and for no other file
    /// while it stands.
    pub fn identity(self) -> (u64, u64) {
        self.identity
    }

    /// This version without the time at which its names or rights last changed: deleting one name
    /// of a file moves that time for every other.
    #[must_use]
    pub fn of_its_content(self) -> Self {
        Self {
            changed_ns: 0,
            ..self
        }
    }

    /// The modification time of this version, as Node reports `mtimeMs`.
    pub fn modified_time(self) -> ModifiedTime {
        ModifiedTime::from_nanoseconds(self.modified_ns)
    }

    /// The modification time in whole milliseconds, rounded down, as the app's WebView receives a
    /// file's `lastModified`: an exact integer, where [`Self::modified_time`] is Node's double. A
    /// time past what 64 bits hold is the nearest they do, as [`crate::epoch_milliseconds`] says.
    pub fn modified_whole_milliseconds(self) -> i64 {
        let milliseconds = self.modified_ns.div_euclid(1_000_000);
        i64::try_from(milliseconds).unwrap_or(if milliseconds < 0 { i64::MIN } else { i64::MAX })
    }

    /// Whether the file was already settled (see [`crate::SETTLE_NANOSECONDS`]) at `read_at_ns`,
    /// the moment taken before it was read or stamped, by the later of its own times: only then
    /// does a later stamp that equals this one prove the file was not written since.
    pub fn is_settled_at(self, read_at_ns: i128) -> bool {
        crate::settle_rule::is_settled_at(self.modified_ns.max(self.changed_ns), read_at_ns)
    }
}

/// The bytes of a file and the stamp of the version they belong to.
#[derive(Debug)]
pub struct FileSnapshot {
    pub bytes: Vec<u8>,
    pub stamp: FileStamp,
}

/// The hash of a file's bytes, which were not kept, and the stamp of the version they belong to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileHash {
    /// In lower-case hexadecimal, as [`crate::sha256_hex`] gives it.
    pub sha256: String,
    pub stamp: FileStamp,
}

/// The first and the last bytes of a file, which overlap when it is short.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileEnds {
    pub start: Vec<u8>,
    pub end: Vec<u8>,
}

/// What [`crate::ConfinedPath::hash_snapshot_if`] answers for a file that is there.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HashedIf {
    Hashed(FileHash),
    /// Its ends were refused, so the rest of it was never read.
    Refused,
}

/// Why a file could not be read as a snapshot.
#[derive(Debug, thiserror::Error)]
pub enum StableReadError {
    /// The operating system refused: a link that loops, a permission, a locked file.
    #[error("{0}")]
    Io(#[from] io::Error),
    /// The file changed during each of the [`MAX_ATTEMPTS`] reads.
    #[error("the file kept changing while it was read")]
    Unstable,
}

/// The file the stamp of `path` now says, or `None` when nothing regular is there. This is the
/// cheap question a cache asks before it trusts what it kept.
pub(crate) fn stamp_of(path: &Path) -> Result<Option<FileStamp>, StableReadError> {
    match held_file(path) {
        HeldFile::OnDisk => {}
        HeldFile::Missing => return Ok(None),
        HeldFile::File(file) => return Ok(Some(file.stamp)),
    }
    match plain_file::facts_at(path) {
        Ok(facts) => Ok(facts.regular.then(|| FileStamp::of(facts))),
        Err(error) if OsErrorCode::of(&error) == OsErrorCode::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

/// [`stamp_of`] for each path, in order. Consecutive paths in one folder share one look at the
/// folder, which is what makes asking about every file of a large vault cheap.
pub(crate) fn stamps_of(paths: &[&Path]) -> Vec<Result<Option<FileStamp>, StableReadError>> {
    if paths.first().is_some_and(|path| held_at(path).is_some()) {
        return paths.iter().map(|path| stamp_of(path)).collect();
    }
    plain_file::facts_of_paths(paths)
        .into_iter()
        .map(|facts| match facts {
            Ok(facts) => Ok(facts.regular.then(|| FileStamp::of(facts))),
            Err(error) if OsErrorCode::of(&error) == OsErrorCode::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        })
        .collect()
}

/// The bytes of `path` as one version. `after_read` is called with the attempt number between the
/// read and the second look; a test parks a racing edit there.
pub(crate) fn read_stable(
    path: &Path,
    after_read: &dyn Fn(usize),
) -> Result<Option<FileSnapshot>, StableReadError> {
    match held_file(path) {
        HeldFile::OnDisk => {}
        HeldFile::Missing => return Ok(None),
        HeldFile::File(file) => {
            return Ok(Some(FileSnapshot {
                bytes: file.bytes.to_vec(),
                stamp: file.stamp,
            }));
        }
    }
    let read = read_one_version(path, after_read, |file, size| {
        // A file that grows while it is read is read again; the hint is only a start.
        let hint = usize::try_from(size).map_or(0, |size| size.min(1 << 24));
        let mut bytes = Vec::with_capacity(hint);
        file.read_to_end(&mut bytes)?;
        let length = bytes.len() as u64;
        Ok((bytes, length))
    })?;
    Ok(read.map(|(bytes, stamp)| FileSnapshot { bytes, stamp }))
}

/// The hash of `path` as one version, whatever its size, when `accepts` takes up to `length` bytes of
/// each end of that version. The ends are read first: a refused file costs no more than they do, and
/// of any file no more than a buffer is held.
pub(crate) fn hash_stable_if(
    path: &Path,
    length: usize,
    accepts: &dyn Fn(&FileEnds) -> bool,
) -> Result<Option<HashedIf>, StableReadError> {
    match held_file(path) {
        HeldFile::OnDisk => {}
        HeldFile::Missing => return Ok(None),
        HeldFile::File(file) => {
            let kept = length.min(file.bytes.len());
            let (start, _) = file.bytes.split_at(kept);
            let (_, end) = file.bytes.split_at(file.bytes.len() - kept);
            let ends = FileEnds {
                start: start.to_vec(),
                end: end.to_vec(),
            };
            return Ok(Some(if accepts(&ends) {
                HashedIf::Hashed(FileHash {
                    sha256: crate::source_snapshot::sha256_hex(&file.bytes),
                    stamp: file.stamp,
                })
            } else {
                HashedIf::Refused
            }));
        }
    }
    let read = read_one_version(path, &|_| {}, |file, size| {
        let kept = size.min(length as u64);
        let mut ends = FileEnds {
            start: Vec::new(),
            end: Vec::new(),
        };
        (&mut *file).take(kept).read_to_end(&mut ends.start)?;
        file.seek(SeekFrom::Start(size - kept))?;
        (&mut *file).take(kept).read_to_end(&mut ends.end)?;
        if !accepts(&ends) {
            return Ok((None, size));
        }
        file.seek(SeekFrom::Start(0))?;
        let (digest, hashed) = sha256_of_stream(&mut file.take(size.saturating_add(1)))?;
        Ok((Some(digest), hashed))
    })?;
    Ok(read.map(|(digest, stamp)| match digest {
        Some(digest) => HashedIf::Hashed(FileHash {
            sha256: hex_digest(&digest),
            stamp,
        }),
        None => HashedIf::Refused,
    }))
}

/// Calls `read` with the open file and its size until two looks at that file agree, the length
/// `read` returns is the file's and the path still names it.
fn read_one_version<T>(
    path: &Path,
    after_read: &dyn Fn(usize),
    read: impl Fn(&mut File, u64) -> io::Result<(T, u64)>,
) -> Result<Option<(T, FileStamp)>, StableReadError> {
    for attempt in 0..MAX_ATTEMPTS {
        let mut file = match plain_file::open_following(path) {
            Ok(file) => file,
            Err(error) if OsErrorCode::of(&error) == OsErrorCode::NotFound => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        let before = plain_file::facts_of(&file)?;
        if !before.regular {
            return Ok(None);
        }
        let (kept, length) = read(&mut file, before.size)?;
        after_read(attempt);
        let after = FileStamp::of(plain_file::facts_of(&file)?);
        // The name must still lead to the file that was read. On Unix a file that loses its name
        // changes its own times, but on Windows a handle to a file replaced by a rename keeps them.
        if FileStamp::of(before) == after && length == after.size && stamp_of(path)? == Some(after)
        {
            return Ok(Some((kept, after)));
        }
    }
    Err(StableReadError::Unstable)
}

#[cfg(test)]
mod tests {
    use super::FileStamp;

    #[test]
    fn a_time_past_64_bits_of_milliseconds_is_the_nearest_they_hold() {
        for (modified_ns, milliseconds) in [
            (1_999_999, 1),
            (-1, -1),
            (i128::from(i64::MAX) * 1_000_000 + 999_999, i64::MAX),
            (i128::MAX, i64::MAX),
            (i128::MIN, i64::MIN),
        ] {
            let stamp = FileStamp::held(0, modified_ns, (0, 0));
            assert_eq!(stamp.modified_whole_milliseconds(), milliseconds);
        }
    }
}
