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
    #[cfg(unix)]
    pub(crate) fn canonical(label: &str) -> Self {
        let mut folder = Self::new(label);
        folder.path = confined_files::verbatim::canonicalize(&folder.path)
            .expect("a canonical temporary folder");
        folder
    }

    /// As `canonical`, spelled as Git prints and takes paths and as the fix worktree code holds
    /// them (`fix_worktree::fixes_root`): on Windows without the `\\?\` prefix that
    /// `std::fs::canonicalize` adds, which `git worktree add` cannot use and which `Path` never
    /// compares equal to the plain spelling. The same as `canonical` elsewhere.
    #[cfg(unix)]
    pub(crate) fn plain(label: &str) -> Self {
        let mut folder = Self::new(label);
        folder.path = dunce::canonicalize(&folder.path).expect("a canonical temporary folder");
        folder
    }
}

impl Deref for TestFolder {
    type Target = PathBuf;

    fn deref(&self) -> &PathBuf {
        &self.path
    }
}

impl AsRef<std::ffi::OsStr> for TestFolder {
    fn as_ref(&self) -> &std::ffi::OsStr {
        self.path.as_os_str()
    }
}

impl AsRef<Path> for TestFolder {
    fn as_ref(&self) -> &Path {
        &self.path
    }
}
