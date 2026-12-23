use std::fs::{File, OpenOptions};
use std::io::Read;
use std::path::Path;

use atlas_contract::Budget;

/// A local read through the hardened runner, ended when `budget` is spent. A reader that takes any
/// failure as unknown asks [`Budget::left`] before it keeps or answers what it made of it.
pub(super) use crate::git::local_git_read as git_read;

/// Administrative files hold one path or one line; anything larger is not Git's.
const ADMIN_FILE_CAP_BYTES: u64 = 4 * 1024;
/// A reflog line is two object ids, an identity, a time and a short message.
const FIRST_LINE_CAP_BYTES: u64 = 1024;

/// The base branch's reference, read through this module's Git runner (`crate::git::base_line`).
pub(super) fn base_reference(cwd: &Path, branch: &str, budget: &Budget) -> Option<String> {
    let read = |args: &[&str]| git_read(cwd, args, budget).ok();
    crate::git::base_line::base_reference(&read, branch)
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
fn open_regular_no_follow(path: &Path) -> Option<File> {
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
