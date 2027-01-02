//! The folder of one run, which only this account can open, and how a file in it is opened.

use std::fs::{File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};

/// Is removed as it drops.
pub(crate) struct OwnFolder(PathBuf);

#[cfg(unix)]
impl OwnFolder {
    pub(crate) fn new(prefix: &str) -> io::Result<Self> {
        use std::fs::Permissions;
        use std::os::unix::fs::PermissionsExt as _;
        tempfile::Builder::new()
            .prefix(prefix)
            .permissions(Permissions::from_mode(0o700))
            .tempdir()
            .map(|folder| Self(folder.keep()))
    }

    /// One that an Atlas before this left ([`Self::stays`]).
    pub(crate) const fn of_an_earlier_atlas(folder: PathBuf) -> Self {
        Self(folder)
    }

    /// Leaves it to the next Atlas.
    pub(crate) fn stays(mut self) -> PathBuf {
        std::mem::take(&mut self.0)
    }
}

#[cfg(windows)]
impl OwnFolder {
    /// The name is new for each run, and a folder that is there already is never taken.
    pub(crate) fn new(prefix: &str) -> io::Result<Self> {
        let name = format!("{prefix}{}", uuid::Uuid::new_v4());
        let folder = std::env::temp_dir().join(name);
        hook_relay::windows::make_own_folder(&folder)?;
        Ok(Self(folder))
    }
}

impl OwnFolder {
    pub(crate) fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for OwnFolder {
    fn drop(&mut self) {
        if self.0.as_os_str().is_empty() {
            return;
        }
        // What a program still has open stays, and is cleared at a later start.
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// For this account alone, from the moment it is there. On Windows a file takes that from its folder.
pub(crate) fn new_file(file: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    for_this_account(&mut options);
    options.write(true).create_new(true).open(file)
}

/// As [`new_file`], and one that is there stays as it is.
pub(crate) fn file_that_may_be_there(file: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    for_this_account(&mut options);
    options.write(true).create(true).truncate(false).open(file)
}

fn for_this_account(options: &mut OpenOptions) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt as _;
        options.mode(0o600);
    }
    never_follow(options);
}

/// Reads what a program in the terminal may have put there: it may be a link, or a pipe that never ends.
pub(crate) fn open_as_it_stands(file: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    never_follow(&mut options);
    options.read(true).open(file)
}

#[cfg(unix)]
fn never_follow(options: &mut OpenOptions) {
    use std::os::unix::fs::OpenOptionsExt as _;
    let flags = rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK;
    options.custom_flags(flags.bits().cast_signed());
}

#[cfg(windows)]
fn never_follow(options: &mut OpenOptions) {
    use std::os::windows::fs::OpenOptionsExt as _;
    options.custom_flags(windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT);
}
