//! The store's two files beside its records and copies: the vault it is of, and the last scan of
//! it. Another build may have written either (`docs/architecture/detail/persistence.md` 2.1).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use confined_files::{prune_other_formats, reads_as_newer, set_aside};

use super::write_json;
use crate::durable_write::write_durably;
use crate::undo_error::UndoError;
use crate::vault_scan::VaultScan;

pub(super) const ROOT_FILE: &str = "vault-root";
const SCAN_FILE: &str = "vault-scan.json";
/// The format of the vault's path as plain text. A later one must be an object whose `format` is
/// its number: that alone reads here as a newer Atlas's.
const ROOT_FORMAT: u32 = 1;
/// The format of the scan at [`SCAN_FILE`]. A later one goes in the folder of its number inside
/// [`OTHER_SCANS`] and must move the format of the open turn's mark with it: this build would else
/// tell what a turn cut short changed from its own older scan.
const SCAN_FORMAT: u32 = 1;
const OTHER_SCANS: &str = "vault-scan";

pub(super) enum RecordedRoot {
    Absent,
    /// The path of the vault whose key names the store's folder: all this build writes.
    Own(PathBuf),
    Newer,
    /// Neither: cut short by a crash, or edited by hand.
    Damaged(Vec<u8>),
}

impl RecordedRoot {
    pub(super) fn read(store: &Path) -> io::Result<Self> {
        let bytes = match fs::read(store.join(ROOT_FILE)) {
            Ok(bytes) if bytes.is_empty() => return Ok(Self::Absent),
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Self::Absent),
            Err(error) => return Err(error),
        };
        let root = str::from_utf8(&bytes).ok().map(Path::new).filter(|root| {
            store
                .file_name()
                .is_some_and(|key| key == vault_index::vault_key(root).as_str())
        });
        if let Some(root) = root {
            return Ok(Self::Own(root.into()));
        }
        Ok(if reads_as_newer(&*bytes, "format", ROOT_FORMAT)? {
            Self::Newer
        } else {
            Self::Damaged(bytes)
        })
    }

    /// Records `root` over what this build may replace; what is damaged is set aside first.
    pub(super) fn write(store: &Path, root: &Path) -> Result<(), UndoError> {
        let file = store.join(ROOT_FILE);
        let text = root.to_string_lossy();
        match Self::read(store)? {
            Self::Newer => return Err(UndoError::WrittenByNewerAtlas),
            // A path that is no UTF-8 is recorded in a form its key does not match.
            Self::Damaged(bytes) if bytes != text.as_bytes() => {
                set_aside(&file)?;
            }
            Self::Absent | Self::Own(_) | Self::Damaged(_) => {}
        }
        write_durably(&file, text.as_bytes())?;
        Ok(())
    }
}

pub(super) fn read_scan(store: &Path) -> Option<VaultScan> {
    serde_json::from_slice(&fs::read(store.join(SCAN_FILE)).ok()?).ok()
}

pub(super) fn write_scan(store: &Path, scan: &VaultScan) -> Result<(), UndoError> {
    write_json(&store.join(SCAN_FILE), scan)
}

pub(super) fn prune_other_scans(store: &Path, now: SystemTime) {
    prune_other_formats(&store.join(OTHER_SCANS), SCAN_FORMAT, &[SCAN_FILE], now);
}
