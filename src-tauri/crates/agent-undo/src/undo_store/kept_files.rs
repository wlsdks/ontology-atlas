//! The store's two files beside its records and copies: the vault it is of, and the last scan of
//! it. Another build may have written either (`docs/architecture/detail/persistence.md` 2.1).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use confined_files::{prune_earlier_file, prune_other_formats};

use super::write_json;
use crate::durable_write::write_durably;
use crate::undo_error::UndoError;
use crate::vault_scan::VaultScan;

const ROOT_FILE: &str = "vault-root";
const SCAN_FILE: &str = "vault-scan.json";
const SCANS_FOLDER: &str = "vault-scan";
/// The scan's format, and the name of its folder.
const SCAN_FORMAT: u32 = 1;

pub(super) enum RecordedRoot {
    Absent,
    /// The path of the vault whose key names the store's folder: all this build writes.
    Own(PathBuf),
    Newer,
}

impl RecordedRoot {
    pub(super) fn read(store: &Path) -> io::Result<Self> {
        let bytes = match fs::read(store.join(ROOT_FILE)) {
            Ok(bytes) if bytes.is_empty() => return Ok(Self::Absent),
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Self::Absent),
            Err(error) => return Err(error),
        };
        let root = String::from_utf8(bytes).ok().map(PathBuf::from);
        Ok(root
            .filter(|root| {
                store
                    .file_name()
                    .is_some_and(|key| key == vault_index::vault_key(root).as_str())
            })
            .map_or(Self::Newer, Self::Own))
    }

    pub(super) fn write(store: &Path, root: &Path) -> io::Result<()> {
        write_durably(&store.join(ROOT_FILE), root.to_string_lossy().as_bytes())
    }
}

/// The last scan, in the folder of its format. Builds before format folders kept theirs beside
/// it, in the same format.
pub(super) struct ScanFile {
    own: PathBuf,
    earlier: PathBuf,
}

impl ScanFile {
    pub(super) fn of(store: &Path) -> Self {
        Self {
            own: store
                .join(SCANS_FOLDER)
                .join(SCAN_FORMAT.to_string())
                .join(SCAN_FILE),
            earlier: store.join(SCAN_FILE),
        }
    }

    pub(super) fn folder(&self) -> &Path {
        self.own.parent().unwrap_or(&self.own)
    }

    /// The scan written last, this build's or an earlier one's: an older one is no baseline for a
    /// turn the other build began.
    pub(super) fn read(&self) -> Option<VaultScan> {
        let written = |path: &Path| {
            fs::metadata(path)
                .and_then(|metadata| metadata.modified())
                .ok()
        };
        let last = if written(&self.earlier) > written(&self.own) {
            &self.earlier
        } else {
            &self.own
        };
        serde_json::from_slice(&fs::read(last).ok()?).ok()
    }

    pub(super) fn write(&self, scan: &VaultScan) -> Result<(), UndoError> {
        write_json(&self.own, scan)
    }

    pub(super) fn prune_other_builds(&self) {
        let now = SystemTime::now();
        prune_earlier_file(&self.earlier, now);
        if let Some(formats) = self.folder().parent() {
            prune_other_formats(formats, SCAN_FORMAT, &[SCAN_FILE], now);
        }
    }
}
