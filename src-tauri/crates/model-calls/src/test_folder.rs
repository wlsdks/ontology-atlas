//! A test's own folder in the operating system's temporary area, removed when it is dropped, also
//! when the test panics. It reads as the `PathBuf` it holds, as `granted-vault`'s `test_folder.rs` does.

use std::ops::Deref;
use std::path::{Path, PathBuf};

pub(crate) struct TestFolder {
    path: PathBuf,
    _folder: tempfile::TempDir,
}

impl TestFolder {
    /// A new empty folder whose name starts with `label`.
    pub(crate) fn new(label: &str) -> Self {
        let folder = tempfile::Builder::new()
            .prefix(&format!("atlas-{label}-"))
            .tempdir()
            .expect("a temporary folder");
        Self {
            path: folder.path().to_path_buf(),
            _folder: folder,
        }
    }
}

impl Deref for TestFolder {
    type Target = PathBuf;

    fn deref(&self) -> &PathBuf {
        &self.path
    }
}

impl AsRef<Path> for TestFolder {
    fn as_ref(&self) -> &Path {
        &self.path
    }
}

impl AsRef<std::ffi::OsStr> for TestFolder {
    fn as_ref(&self) -> &std::ffi::OsStr {
        self.path.as_os_str()
    }
}
