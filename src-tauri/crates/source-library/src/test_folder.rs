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

/// What a write that checked `folder` by its path finds after the check: the folder moved aside to
/// `parked` and a junction at its name that leads to `outside`. Everything in `outside` afterwards
/// is what a write carried out of the vault; the junction itself is removed first.
#[cfg(windows)]
pub(crate) fn swap_in_junction(folder: &Path, parked: &Path, outside: &Path) {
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
pub(crate) fn carried_out(folder: &Path, outside: &Path) -> Vec<std::ffi::OsString> {
    std::fs::remove_dir(folder).ok();
    std::fs::read_dir(outside)
        .expect("the outside folder")
        .map(|entry| entry.expect("an entry").file_name())
        .collect()
}
