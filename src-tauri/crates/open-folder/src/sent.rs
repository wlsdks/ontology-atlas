//! A folder given as bytes rather than found on disk: the app's bundled example and the faked app
//! runtime of the browser tests. Its files are held in memory (`confined_files::MemoryFolder`) and
//! nothing of them is written to the computer; the folder is read through the same confined walk
//! as one the person chose, and held by the same [`crate::OpenFolder`].

use std::sync::Arc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use confined_files::{MemoryFileIn, MemoryFolder, VaultRoot};
use serde::Deserialize;

/// One file of a sent folder.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SentFile {
    /// Below the folder, `/`-separated.
    pub relative_path: String,
    pub mtime_ms: i64,
    /// Base64; `None` for a file a batch deleted.
    pub bytes: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum SentError {
    /// A path that would leave the folder, or bytes that are no base64.
    #[error("file-malformed")]
    Malformed,
}

/// The files of a sent folder, held while this is.
#[derive(Debug)]
pub struct SentFolder {
    folder: Arc<MemoryFolder>,
    root: VaultRoot,
}

impl SentFolder {
    /// Holds `files` as a new folder. O(bytes).
    pub fn new(files: &[SentFile]) -> Result<Self, SentError> {
        let folder = MemoryFolder::new(decoded(files)?).map_err(|_| SentError::Malformed)?;
        let root = folder.root();
        Ok(Self { folder, root })
    }

    pub fn root(&self) -> &VaultRoot {
        &self.root
    }

    /// Writes or deletes the files of a batch; their paths are the batch the folder applies. A
    /// refused file refuses the batch before anything changes.
    pub fn write(&self, files: &[SentFile]) -> Result<(), SentError> {
        self.folder
            .write(decoded(files)?)
            .map_err(|_| SentError::Malformed)
    }
}

fn decoded(files: &[SentFile]) -> Result<Vec<MemoryFileIn>, SentError> {
    files
        .iter()
        .map(|file| {
            let bytes = match &file.bytes {
                Some(bytes) => Some(STANDARD.decode(bytes).map_err(|_| SentError::Malformed)?),
                None => None,
            };
            Ok(MemoryFileIn {
                relative: file.relative_path.clone(),
                modified_ms: file.mtime_ms,
                bytes,
            })
        })
        .collect()
}
