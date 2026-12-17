//! A folder given as bytes rather than found on disk: the app's bundled example and the faked app
//! runtime of the browser tests. Its files are written to a private folder removed with it, so they
//! are read through the same confined walk as a folder the person chose, and held by the same
//! [`crate::OpenFolder`].

// The folder written here is this module's own, made by `tempfile` and never one the person chose;
// it is read back only through `confined-files`, as every folder is.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "writes the private folder it made, not a person's vault"
)]

use std::fs::{self, File};
use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use confined_files::VaultRoot;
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
    #[error("write-failed")]
    WriteFailed,
}

/// The private folder a sent folder lives in, removed when this is dropped.
#[derive(Debug)]
pub struct SentFolder {
    dir: tempfile::TempDir,
    root: VaultRoot,
}

impl SentFolder {
    /// Writes `files` to a new private folder. O(bytes).
    pub fn new(files: &[SentFile]) -> Result<Self, SentError> {
        let dir = tempfile::tempdir().map_err(|_| SentError::WriteFailed)?;
        let path = dir
            .path()
            .canonicalize()
            .map_err(|_| SentError::WriteFailed)?;
        for file in files {
            write(&path, file)?;
        }
        let root = VaultRoot::open(&path).map_err(|_| SentError::WriteFailed)?;
        Ok(Self { dir, root })
    }

    pub fn root(&self) -> &VaultRoot {
        &self.root
    }

    /// Writes or deletes the files of a batch; their paths are the batch the folder applies.
    pub fn write(&self, files: &[SentFile]) -> Result<(), SentError> {
        let path = self
            .dir
            .path()
            .canonicalize()
            .map_err(|_| SentError::WriteFailed)?;
        files.iter().try_for_each(|file| write(&path, file))
    }
}

/// `relative` under `root`, or `None` when it names the root itself or leaves it.
fn inside(root: &Path, relative: &str) -> Option<PathBuf> {
    let path = Path::new(relative);
    let is_plain = !relative.contains('\\')
        && path.components().count() > 0
        && path
            .components()
            .all(|part| matches!(part, Component::Normal(_)));
    is_plain.then(|| root.join(path))
}

fn write(root: &Path, file: &SentFile) -> Result<(), SentError> {
    let path = inside(root, &file.relative_path).ok_or(SentError::Malformed)?;
    let Some(bytes) = &file.bytes else {
        return match fs::remove_file(&path) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(SentError::WriteFailed),
            _ => Ok(()),
        };
    };
    let bytes = STANDARD.decode(bytes).map_err(|_| SentError::Malformed)?;
    let written = (|| {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&path, bytes)?;
        let modified = UNIX_EPOCH + Duration::from_millis(file.mtime_ms.max(0).unsigned_abs());
        File::options()
            .write(true)
            .open(&path)?
            .set_modified(modified)
    })();
    written.map_err(|_| SentError::WriteFailed)
}

#[cfg(test)]
mod tests {
    use super::inside;
    use std::path::Path;

    #[test]
    fn only_a_path_inside_the_folder_is_written() {
        let root = Path::new("/held");
        assert_eq!(
            inside(root, "domains/a.md").as_deref(),
            Some(Path::new("/held/domains/a.md"))
        );
        for refused in [
            "",
            "/etc/hosts",
            "../a.md",
            "a/../../b.md",
            "./a.md",
            "a\\b.md",
        ] {
            assert_eq!(inside(root, refused), None, "{refused}");
        }
    }
}
