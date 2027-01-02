//! A test's own folder in the operating system's temporary area: tempfile draws a name no other
//! test, run or worktree holds, and the folder is removed when its `TestFolder` is dropped, also
//! when the test panics. It reads as the `PathBuf` it holds, so a helper that returned a path can
//! return one of these and its callers keep their `join`, `&folder` and `folder.clone()`.
//!
//! Only ever a dev-dependency, or behind a crate's `test-hooks`. It sets nothing for Git, so a test that
//! runs none keeps the person's settings; one that does links `test-git-settings` too.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test plants files with what the crates below it refuse"
)]

#[cfg(all(unix, feature = "one-build"))]
use rustix as _;
#[cfg(feature = "one-build")]
use tokio as _;
#[cfg(all(windows, feature = "one-build"))]
use windows_sys as _;

#[cfg(not(windows))]
pub use tempfile::allow_names_windows_cannot_have;

use std::ops::Deref;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

pub struct TestFolder {
    path: PathBuf,
    _index: Option<TestIndexRoot>,
    _folder: tempfile::TempDir,
}

impl TestFolder {
    /// A new empty folder whose name starts with `label`.
    pub fn new(label: &str) -> Self {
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
    pub fn canonical(label: &str) -> Self {
        let mut folder = Self::new(label);
        folder.path = confined_files::verbatim::canonicalize(&folder.path)
            .expect("a canonical temporary folder");
        folder
    }

    /// As `canonical`, spelled as Git prints and takes paths and as the fix worktree code holds
    /// them (`fix_worktree::fixes_root`): on Windows without the `\\?\` prefix that
    /// `std::fs::canonicalize` adds, which `git worktree add` cannot use and which `Path` never
    /// compares equal to the plain spelling. The same as `canonical` elsewhere.
    pub fn plain(label: &str) -> Self {
        let mut folder = Self::new(label);
        folder.path = dunce::canonicalize(&folder.path).expect("a canonical temporary folder");
        folder
    }

    /// As `canonical`, for a vault whose search index the test builds: the index lives under
    /// `TestIndexRoot` while this folder does.
    #[expect(
        clippy::used_underscore_binding,
        reason = "the field only holds the index folder alive, so its name keeps the unread-field lint quiet"
    )]
    pub fn indexed(label: &str) -> Self {
        let mut folder = Self::canonical(label);
        folder._index = Some(TestIndexRoot::hold());
        folder
    }

    /// The folder's path alone, for a helper whose callers keep only paths inside it: the folder
    /// goes when the test's thread ends. Its callers are tests of macOS code.
    #[cfg(target_os = "macos")]
    pub fn until_the_test_ends(self) -> PathBuf {
        thread_local! {
            static HELD: std::cell::RefCell<Vec<TestFolder>> = const { std::cell::RefCell::new(Vec::new()) };
        }
        let path = self.path.clone();
        HELD.with_borrow_mut(|held| held.push(self));
        path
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

/// Writes `bytes` over the file at `path` and sets its modification time back to the one it had:
/// an edit inside the grain of the clock that stamps files, which no comparison of times sees.
pub fn rewrite_keeping_its_time(path: &Path, bytes: &[u8]) {
    let modified = std::fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .expect("the file's time");
    std::fs::write(path, bytes).expect("the rewrite");
    std::fs::File::options()
        .write(true)
        .open(path)
        .and_then(|file| file.set_modified(modified))
        .expect("the file's time set back");
    let now = std::fs::metadata(path).and_then(|metadata| metadata.modified());
    assert_eq!(now.ok(), Some(modified), "the time did not stay");
}

/// A link at `at`, whose folder is made, to `target`: spelled from that folder, or a whole path. Windows
/// tells a link to a folder from one to a file, and takes the second for a target that is not there.
pub fn link(target: impl AsRef<Path>, at: &Path) {
    let folder = at.parent().expect("a folder to hold the link");
    std::fs::create_dir_all(folder).expect("that folder");
    #[cfg(unix)]
    std::os::unix::fs::symlink(target, at).expect("a link");
    #[cfg(windows)]
    {
        use std::os::windows::fs::{symlink_dir, symlink_file};
        let target = PathBuf::from(backslashed(target.as_ref()));
        let made = if folder.join(&target).is_dir() {
            symlink_dir(target, at)
        } else {
            symlink_file(target, at)
        };
        made.expect("a link, which Windows lets an administrator make");
    }
}

/// What a write that checked `folder` by its path finds after the check: the folder moved aside to
/// `parked` and a junction at its name that leads to `outside`. Everything in `outside` afterwards
/// is what a write carried out of the vault; the junction itself is removed first.
#[cfg(windows)]
pub fn swap_in_junction(folder: &Path, parked: &Path, outside: &Path) {
    std::fs::rename(folder, parked).expect("the folder moved aside");
    let mut mklink = std::process::Command::new("cmd");
    machine_calls::no_console::hide_console(&mut mklink);
    let made = mklink
        .args(["/C", "mklink", "/J"])
        .arg(backslashed(folder))
        .arg(backslashed(outside))
        .output()
        .expect("mklink ran");
    assert!(made.status.success(), "{made:?}");
}

/// `path` with Windows separators: `cmd` reads a `/` inside an argument as the start of a switch.
#[cfg(windows)]
fn backslashed(path: &Path) -> std::ffi::OsString {
    path.as_os_str().to_string_lossy().replace('/', "\\").into()
}

/// The names in `outside` once the junction at `folder` is gone: what a write carried there.
#[cfg(windows)]
pub fn carried_out(folder: &Path, outside: &Path) -> Vec<std::ffi::OsString> {
    std::fs::remove_dir(folder).ok();
    std::fs::read_dir(outside)
        .expect("the outside folder")
        .map(|entry| entry.expect("an entry").file_name())
        .collect()
}

/// Where the search index of a test program's vaults lives: one folder per test process, named once and
/// set in `vault_index::INDEX_DIR_OVERRIDE_ENV` before any test reads it. The folder is made with
/// the first holder and removed with the last, so a run leaves none behind whether each test has
/// a process of its own (nextest) or all share one (`cargo test`).
pub struct TestIndexRoot(());

/// How many holders are live now.
static INDEX_HOLDERS: Mutex<usize> = Mutex::new(0);

/// Names the folder `vault_index` keeps its indexes in for this test process, which the crate
/// reads only from the environment, so there is no parameter to pass it through.
fn set_test_index_folder(folder: &std::path::Path) {
    // SAFETY: tests run on several threads, so this relies on who reads the environment
    // meanwhile. It runs once, inside the `OnceLock` of `index_root`, as the first
    // `TestFolder::indexed` is made; the index and SQLite behind it (the C code these tests
    // reach that reads the environment) are reached only through such a folder, whose
    // constructor waits on that lock until this returns. std's own reads (a temporary folder,
    // a spawned process) take the lock this takes.
    unsafe { std::env::set_var(vault_index::INDEX_DIR_OVERRIDE_ENV, folder) };
}

pub fn index_root() -> &'static Path {
    static ROOT: OnceLock<PathBuf> = OnceLock::new();
    ROOT.get_or_init(|| {
        let root = tempfile::Builder::new()
            .prefix("atlas-index-bridge-")
            .tempdir()
            .expect("a temporary folder")
            .keep();
        set_test_index_folder(&root);
        root
    })
}

impl TestIndexRoot {
    pub fn hold() -> Self {
        let root = index_root();
        let mut holders = INDEX_HOLDERS
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        std::fs::create_dir_all(root).expect("the index folder");
        *holders += 1;
        Self(())
    }
}

impl Drop for TestIndexRoot {
    fn drop(&mut self) {
        let mut holders = INDEX_HOLDERS
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        *holders -= 1;
        if *holders == 0 {
            let _ = std::fs::remove_dir_all(index_root());
        }
    }
}
