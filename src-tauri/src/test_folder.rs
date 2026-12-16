//! A test's own folder in the operating system's temporary area: tempfile draws a name no other
//! test, run or worktree holds, and the folder is removed when its `TestFolder` is dropped, also
//! when the test panics. It reads as the `PathBuf` it holds, so a helper that returned a path can
//! return one of these and its callers keep their `join`, `&folder` and `folder.clone()`.

use std::ops::Deref;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

pub(crate) struct TestFolder {
    path: PathBuf,
    _index: Option<TestIndexRoot>,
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
            _index: None,
            _folder: folder,
        }
    }

    /// As `new`, spelled as the file system resolves it (`/private/var`, not `/var`, on macOS),
    /// for a test that compares it with a path the code under test canonicalised.
    pub(crate) fn canonical(label: &str) -> Self {
        let mut folder = Self::new(label);
        folder.path = std::fs::canonicalize(&folder.path).expect("a canonical temporary folder");
        folder
    }

    /// As `canonical`, for a vault whose search index the test builds: the index lives under
    /// `TestIndexRoot` while this folder does.
    pub(crate) fn indexed(label: &str) -> Self {
        let mut folder = Self::canonical(label);
        folder._index = Some(TestIndexRoot::hold());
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

/// Where the search index of the app's tests lives: one folder per test process, named once and
/// set in `vault_index::INDEX_DIR_OVERRIDE_ENV` before any test reads it. The folder is made with
/// the first holder and removed with the last, so a run leaves none behind whether each test has
/// a process of its own (nextest) or all share one (`cargo test`).
pub(crate) struct TestIndexRoot(());

/// How many holders are live now.
static INDEX_HOLDERS: Mutex<usize> = Mutex::new(0);

fn index_root() -> &'static Path {
    static ROOT: OnceLock<PathBuf> = OnceLock::new();
    ROOT.get_or_init(|| {
        let root = tempfile::Builder::new()
            .prefix("atlas-index-bridge-")
            .tempdir()
            .expect("a temporary folder")
            .keep();
        crate::system_calls::environment::set_test_index_folder(&root);
        root
    })
}

impl TestIndexRoot {
    pub(crate) fn hold() -> Self {
        let root = index_root();
        let mut holders = INDEX_HOLDERS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        std::fs::create_dir_all(root).expect("the index folder");
        *holders += 1;
        Self(())
    }
}

impl Drop for TestIndexRoot {
    fn drop(&mut self) {
        let mut holders = INDEX_HOLDERS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *holders -= 1;
        if *holders == 0 {
            let _ = std::fs::remove_dir_all(index_root());
        }
    }
}
