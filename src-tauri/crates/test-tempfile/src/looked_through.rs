#![expect(
    clippy::disallowed_methods,
    reason = "it looks through a test's own folder, which no product code opens"
)]

use std::cell::Cell;
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::names::windows_cannot_have;

/// The folder of a test. It goes as it is dropped, and a name in it that Windows cannot have then
/// fails the test.
#[derive(Debug)]
pub struct TempDir(Option<tempfile::TempDir>);

pub fn tempdir() -> io::Result<TempDir> {
    Builder::new().tempdir()
}

pub fn tempdir_in(folder: impl AsRef<Path>) -> io::Result<TempDir> {
    Builder::new().tempdir_in(folder)
}

impl TempDir {
    pub fn new() -> io::Result<Self> {
        tempdir()
    }

    pub fn new_in(folder: impl AsRef<Path>) -> io::Result<Self> {
        tempdir_in(folder)
    }

    pub fn path(&self) -> &Path {
        self.0.as_ref().expect("held until it is dropped").path()
    }

    #[must_use]
    pub fn keep(mut self) -> PathBuf {
        self.0.take().expect("held until it is dropped").keep()
    }

    pub fn close(mut self) -> io::Result<()> {
        self.look_through();
        self.0.take().expect("held until it is dropped").close()
    }

    fn look_through(&self) {
        let Some(folder) = &self.0 else { return };
        if std::thread::panicking() || ALLOWED.get() {
            return;
        }
        let mut found = Vec::new();
        look(folder.path(), &mut found);
        assert!(
            found.is_empty(),
            "Windows cannot have a file of this name: {found:?}. Choose another name, or keep the \
             test off Windows with #[cfg(not(windows))] and begin it with \
             tempfile::allow_names_windows_cannot_have()"
        );
    }
}

thread_local! {
    static ALLOWED: Cell<bool> = const { Cell::new(false) };
}

/// Lets this test leave names Windows cannot have. On Windows there is no such function, so a test
/// that calls it and is not kept off Windows does not compile there.
pub fn allow_names_windows_cannot_have() {
    ALLOWED.set(true);
}

fn look(folder: &Path, found: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        if entry.file_name().to_str().is_some_and(windows_cannot_have) {
            found.push(entry.path());
        }
        if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            look(&entry.path(), found);
        }
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        self.look_through();
    }
}

impl AsRef<Path> for TempDir {
    fn as_ref(&self) -> &Path {
        self.path()
    }
}

/// As tempfile's own, for its folders alone.
#[derive(Debug, Default)]
pub struct Builder<'a, 'b>(tempfile::Builder<'a, 'b>);

impl<'a, 'b> Builder<'a, 'b> {
    #[must_use]
    pub fn new() -> Self {
        Self(tempfile::Builder::new())
    }

    pub fn prefix<S: AsRef<OsStr> + ?Sized>(&mut self, prefix: &'a S) -> &mut Self {
        self.0.prefix(prefix);
        self
    }

    pub fn suffix<S: AsRef<OsStr> + ?Sized>(&mut self, suffix: &'b S) -> &mut Self {
        self.0.suffix(suffix);
        self
    }

    pub fn rand_bytes(&mut self, count: usize) -> &mut Self {
        self.0.rand_bytes(count);
        self
    }

    pub fn tempdir(&self) -> io::Result<TempDir> {
        self.0.tempdir().map(|folder| TempDir(Some(folder)))
    }

    pub fn tempdir_in(&self, folder: impl AsRef<Path>) -> io::Result<TempDir> {
        self.0
            .tempdir_in(folder)
            .map(|folder| TempDir(Some(folder)))
    }
}

#[cfg(test)]
mod tests {
    use super::{allow_names_windows_cannot_have, tempdir};
    use std::fs;

    #[test]
    #[should_panic(expected = "Windows cannot have a file of this name")]
    fn a_name_deep_in_the_folder_fails_the_test_as_the_folder_goes() {
        let folder = tempdir().unwrap();
        fs::create_dir_all(folder.path().join("docs/map")).unwrap();
        fs::write(folder.path().join("docs/map/pay \"now\".md"), "").unwrap();
    }

    #[test]
    #[should_panic(expected = "Windows cannot have a file of this name")]
    fn closing_the_folder_looks_as_well() {
        let folder = tempdir().unwrap();
        fs::write(folder.path().join("a:b"), "").unwrap();
        folder.close().unwrap();
    }

    #[test]
    fn a_test_that_says_so_may_leave_them() {
        allow_names_windows_cannot_have();
        let folder = tempdir().unwrap();
        fs::write(folder.path().join("a:b"), "").unwrap();
    }

    #[test]
    fn what_a_link_leads_to_is_not_of_the_test() {
        let elsewhere = tempfile::tempdir().unwrap();
        fs::write(elsewhere.path().join("a:b"), "").unwrap();
        let folder = tempdir().unwrap();
        std::os::unix::fs::symlink(elsewhere.path(), folder.path().join("link")).unwrap();
    }

    #[test]
    fn the_folder_is_gone_after_the_look_and_stays_when_kept() {
        let folder = tempdir().unwrap();
        let path = folder.path().to_path_buf();
        drop(folder);
        assert!(!path.exists());
        let kept = tempdir().unwrap().keep();
        assert!(kept.is_dir());
        fs::remove_dir(kept).unwrap();
    }
}
