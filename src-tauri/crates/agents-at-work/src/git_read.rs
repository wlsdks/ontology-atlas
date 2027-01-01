use std::cell::Cell;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use atlas_contract::{Budget, Halt, Late};

/// A local read through the hardened runner, ended when `budget` is spent.
pub use git_calls::runner::{local_git_read as git_read, repeated_local_git_read};

use git_calls::worktree_places::open_regular_no_follow;

/// A reflog line is two object ids, an identity, a time and a short message.
const FIRST_LINE_CAP_BYTES: u64 = 1024;
const LAST_LINES_BYTES: u64 = 4 * 1024;

/// What `ask` makes of Git reads whose failure means "there is none". Late when one of them was,
/// which would pass for "none"; Git is not asked again after it.
pub fn unless_late<T>(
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

/// The first line of a log Git appends to, without reading the rest of it.
pub fn read_first_line(path: &Path) -> Option<String> {
    let file = open_regular_no_follow(path)?;
    let mut head = Vec::new();
    file.take(FIRST_LINE_CAP_BYTES)
        .read_to_end(&mut head)
        .ok()?;
    let head = String::from_utf8_lossy(&head);
    head.lines().next().map(str::to_string)
}

/// The last few lines of such a log, the first of them perhaps cut.
pub fn read_last_lines(path: &Path) -> Option<String> {
    let mut file = open_regular_no_follow(path)?;
    let size = file.metadata().ok()?.len();
    let from = size.saturating_sub(LAST_LINES_BYTES);
    file.seek(SeekFrom::Start(from)).ok()?;
    let mut tail = Vec::new();
    file.take(LAST_LINES_BYTES).read_to_end(&mut tail).ok()?;
    Some(String::from_utf8_lossy(&tail).into_owned())
}
