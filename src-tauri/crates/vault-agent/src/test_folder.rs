//! A test's own folder in the operating system's temporary area, as the app's `test_folder` makes it:
//! removed when its `TestFolder` is dropped, also when the test panics.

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

    /// As `new`, spelled as the file system resolves it (`/private/var`, not `/var`, on macOS),
    /// for a test that compares it with a path the code under test canonicalised.
    pub(crate) fn canonical(label: &str) -> Self {
        let mut folder = Self::new(label);
        folder.path = confined_files::verbatim::canonicalize(&folder.path)
            .expect("a canonical temporary folder");
        folder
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

impl std::fmt::Debug for TestFolder {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.path.fmt(formatter)
    }
}

/// So `assert_eq!(path, folder)` reads as it did when the helper returned a `PathBuf`.
impl PartialEq<TestFolder> for PathBuf {
    fn eq(&self, folder: &TestFolder) -> bool {
        *self == folder.path
    }
}
