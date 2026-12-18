//! The notes an answer reads again, through the folder's own confined root.

use std::path::Path;

use confined_files::{VAULT_NOTE_MAX_BYTES, VaultRoot};
use vault_document::Document;

/// Reads notes below a folder; a folder that is gone reads none.
pub(super) struct NoteReader(Option<VaultRoot>);

impl NoteReader {
    pub(super) fn of(root: &Path) -> Self {
        Self(VaultRoot::open(root).ok())
    }

    /// The note's bytes now, or `None` when it is gone, too large or refused.
    pub(super) fn bytes(&self, path: &str) -> Option<Vec<u8>> {
        let file = self.0.as_ref()?.confined_file(Path::new(path))?;
        let stamp = file.stamp().ok()??;
        if stamp.size() > VAULT_NOTE_MAX_BYTES {
            return None;
        }
        Some(file.read_snapshot().ok()??.bytes)
    }

    pub(super) fn document(&self, path: &str) -> Option<Document> {
        self.bytes(path).map(Document::from_bytes)
    }
}
