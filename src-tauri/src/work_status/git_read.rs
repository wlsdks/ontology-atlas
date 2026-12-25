use std::cell::Cell;
use std::fs::{File, OpenOptions};
use std::io::Read;
use std::path::Path;

use atlas_contract::{Budget, Halt, Late};

/// A local read through the hardened runner, ended when `budget` is spent.
pub(super) use crate::git::{local_git_read as git_read, repeated_local_git_read};

/// Administrative files hold one path or one line; anything larger is not Git's.
const ADMIN_FILE_CAP_BYTES: u64 = 4 * 1024;
/// A reflog line is two object ids, an identity, a time and a short message.
const FIRST_LINE_CAP_BYTES: u64 = 1024;

/// What `ask` makes of Git reads whose failure means "there is none". Late when one of them was,
/// which would pass for "none"; Git is not asked again after it.
pub(super) fn unless_late<T>(
    cwd: &Path,
    budget: &Budget,
    ask: impl FnOnce(&dyn Fn(&[&str]) -> Option<String>) -> T,
) -> Result<T, Late> {
    let is_late = Cell::new(false);
    let answer = ask(&|args| {
        if is_late.get() {
            return None;
        }
        let read = git_read(cwd, args, budget);
        is_late.set(matches!(read, Err(Halt::Late)));
        read.ok()
    });
    if is_late.get() { Err(Late) } else { Ok(answer) }
}

/// Reads a small file without following a link at its last component.
pub(super) fn read_admin_file(path: &Path) -> Option<String> {
    let file = open_regular_no_follow(path)?;
    let mut text = String::new();
    file.take(ADMIN_FILE_CAP_BYTES + 1)
        .read_to_string(&mut text)
        .ok()?;
    (text.len() as u64 <= ADMIN_FILE_CAP_BYTES).then_some(text)
}

/// The first line of a log Git appends to, without reading the rest of it.
pub(super) fn read_first_line(path: &Path) -> Option<String> {
    let file = open_regular_no_follow(path)?;
    let mut head = Vec::new();
    file.take(FIRST_LINE_CAP_BYTES)
        .read_to_end(&mut head)
        .ok()?;
    let head = String::from_utf8_lossy(&head);
    head.lines().next().map(str::to_string)
}

/// A regular file, opened without waiting: a pipe planted where Git keeps a file blocks a plain
/// open until something writes to it, and the read would never return.
pub(super) fn open_regular_no_follow(path: &Path) -> Option<File> {
    let file = open_no_follow(path).ok()?;
    file.metadata().ok()?.is_file().then_some(file)
}

#[cfg(unix)]
fn open_no_follow(path: &Path) -> std::io::Result<File> {
    use std::os::unix::fs::OpenOptionsExt;
    OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
}

#[cfg(not(unix))]
fn open_no_follow(path: &Path) -> std::io::Result<File> {
    if std::fs::symlink_metadata(path)?.file_type().is_symlink() {
        return Err(std::io::Error::other("symlink"));
    }
    OpenOptions::new().read(true).open(path)
}
