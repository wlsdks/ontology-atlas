//! What one place in the folder holds, to the byte.

use std::fs;
use std::io::{self, ErrorKind};
use std::path::Path;
use std::time::SystemTime;

use confined_files::fault_points::perform_read;
use confined_files::{sha256_hex, sha256_hex_of_stream};
use shown_changes::held_files::bytes_of;

/// A file or a link, by the digest of its text or of where it leads.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct FileBytes {
    pub(super) is_link: bool,
    pub(super) is_program: bool,
    pub(super) digest: String,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Stands {
    Nothing,
    File(FileBytes),
    /// A folder, or what is no file at all.
    Other,
}

impl Stands {
    pub(super) fn at(path: &Path) -> io::Result<Self> {
        let found = match fs::symlink_metadata(path) {
            Ok(found) => found,
            Err(error) if is_nothing(&error) => return Ok(Self::Nothing),
            Err(error) => return Err(error),
        };
        let digest = if found.is_symlink() {
            let target = perform_read(path, || fs::read_link(path))?;
            sha256_hex(&bytes_of(target.as_os_str()))
        } else if found.is_file() {
            perform_read(path, || sha256_hex_of_stream(&mut fs::File::open(path)?))?
        } else {
            return Ok(Self::Other);
        };
        Ok(Self::File(FileBytes {
            is_link: found.is_symlink(),
            is_program: !found.is_symlink() && is_program(&found),
            digest,
        }))
    }
}

pub(super) fn is_nothing(error: &io::Error) -> bool {
    matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory)
}

/// What a write to a file changes of it, without a look at its text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Stamp {
    length: u64,
    written: Option<SystemTime>,
    changed: (i64, i64),
}

impl Stamp {
    pub(super) fn of(path: &Path) -> io::Result<Self> {
        let found = fs::symlink_metadata(path)?;
        Ok(Self {
            length: found.len(),
            written: found.modified().ok(),
            changed: changed(&found),
        })
    }
}

#[cfg(unix)]
fn changed(found: &fs::Metadata) -> (i64, i64) {
    use std::os::unix::fs::MetadataExt;
    (found.ctime(), found.ctime_nsec())
}

#[cfg(not(unix))]
fn changed(_: &fs::Metadata) -> (i64, i64) {
    (0, 0)
}

#[cfg(unix)]
fn is_program(found: &fs::Metadata) -> bool {
    use std::os::unix::fs::PermissionsExt;
    found.permissions().mode() & 0o100 != 0
}

#[cfg(not(unix))]
fn is_program(_: &fs::Metadata) -> bool {
    false
}
