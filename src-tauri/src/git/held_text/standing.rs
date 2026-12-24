//! What stands at a file's place, as it can be held and written again, and as an act left it.

use std::fmt;
use std::fs::{self, Permissions};
use std::path::{Path, PathBuf};

use confined_files::{VaultRoot, sha256_hex};

use super::MOST_HELD;
use crate::git::document::withheld::{FileOnDisk, is_reached_without_links, read_without_links};
use crate::git::held_files::bytes_of;

/// All of a file that is written again.
pub(in super::super) enum Standing {
    Nothing,
    File {
        bytes: Vec<u8>,
        permissions: Permissions,
    },
    /// Its target, which is not followed.
    Link(PathBuf),
}

/// Never the text: what is printed can end in a log.
impl fmt::Debug for Standing {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "Standing({} bytes)", self.len())
    }
}

impl Standing {
    /// What stands at `path` of the repository; `None` for what cannot be held: more than the store
    /// takes, a folder, a device, a name behind a link, and a file that cannot be read.
    pub(in super::super) fn read(repo_root: &Path, path: &str) -> Option<Self> {
        let place = repo_root.join(path);
        let found = match fs::symlink_metadata(&place) {
            Ok(found) => found,
            Err(error) if is_nothing_there(&error) => return Some(Self::Nothing),
            Err(_) => return None,
        };
        if !is_reached_without_links(repo_root, &place) {
            return None;
        }
        if found.is_symlink() {
            return fs::read_link(&place).ok().map(Self::Link);
        }
        let most = u64::try_from(MOST_HELD).unwrap_or(u64::MAX);
        match read_without_links(repo_root, &place, most) {
            FileOnDisk::Read(bytes) => Some(Self::File {
                bytes,
                permissions: found.permissions(),
            }),
            _ => None,
        }
    }

    /// The bytes of the store it takes.
    pub(in super::super) fn len(&self) -> usize {
        match self {
            Self::Nothing => 0,
            Self::File { bytes, .. } => bytes.len(),
            Self::Link(target) => target.as_os_str().len(),
        }
    }
}

fn is_nothing_there(error: &std::io::Error) -> bool {
    use std::io::ErrorKind::{NotADirectory, NotFound};
    matches!(error.kind(), NotFound | NotADirectory)
}

/// What an act left at a file's place. Put back writes over nothing else.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in super::super) enum Left {
    Nothing,
    /// A digest of the content, the kind and whether it can be run.
    Something(String),
    /// Nobody can say, so whatever stands there is somebody's.
    Unknown,
}

impl Left {
    /// What stands at `path` of the repository now.
    pub(in super::super) fn read(repo_root: &Path, path: &str) -> Self {
        let place = repo_root.join(path);
        let found = match fs::symlink_metadata(&place) {
            Ok(found) => found,
            Err(error) if is_nothing_there(&error) => return Self::Nothing,
            Err(_) => return Self::Unknown,
        };
        if !is_reached_without_links(repo_root, &place) {
            return Self::Unknown;
        }
        if found.is_symlink() {
            return fs::read_link(&place).map_or(Self::Unknown, |target| {
                Self::Something(format!(
                    "link {}",
                    sha256_hex(&bytes_of(target.as_os_str()))
                ))
            });
        }
        if !found.is_file() {
            return Self::Unknown;
        }
        #[expect(clippy::disallowed_methods, reason = "the repository around the vault")]
        let confined = VaultRoot::open(repo_root)
            .ok()
            .and_then(|root| root.confined_file(Path::new(path)));
        let hash = confined.and_then(|file| file.hash_snapshot().ok().flatten());
        hash.map_or(Self::Unknown, |hash| {
            let can_run = can_run(&found.permissions());
            Self::Something(format!("file {can_run} {}", hash.sha256))
        })
    }

    /// Whether it is a plain file that holds exactly `bytes`.
    pub(in super::super) fn has_text(&self, bytes: &[u8]) -> bool {
        let Self::Something(told) = self else {
            return false;
        };
        let hash = sha256_hex(bytes);
        [true, false]
            .map(|can_run| format!("file {can_run} {hash}"))
            .contains(told)
    }

    /// Whether `now` is what the act left.
    pub(in super::super) fn is_still(&self, now: &Self) -> bool {
        *self != Self::Unknown && self == now
    }
}

#[cfg(unix)]
fn can_run(permissions: &Permissions) -> bool {
    use std::os::unix::fs::PermissionsExt;
    permissions.mode() & 0o100 != 0
}

#[cfg(not(unix))]
fn can_run(_permissions: &Permissions) -> bool {
    false
}
