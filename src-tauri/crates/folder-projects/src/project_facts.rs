//! What one project says of itself: when it was worked on, its language, and whether it has a map.

use confined_files::{EntryKind, ProbeEntry};
use folder_answers::picked_folder::MAP_PLACES;

use crate::answer::Worked;
use crate::asking::Disk;
use crate::git_files::{Addresses, LogSays, Sign, addresses_in, later, read_log};
use crate::names::{holds_a_map, language_of};

/// At most 64 KB of any file: enough of its end for hundreds of lines, and its first line.
const HEAD_BYTES: u64 = 4 * 1024;
const TAIL_BYTES: u64 = 60 * 1024;
const MOST_WORKTREES: usize = 200;
/// Where most of a project's source stands when none is at its top.
const SOURCE_FOLDERS: [&str; 4] = ["src", "app", "lib", "cmd"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Read {
    pub(crate) language: Option<&'static str>,
    pub(crate) has_map: bool,
    pub(crate) worked: Worked,
    pub(crate) signs: Signs,
}

/// What tells a repository from every other one, for Atlas alone. Of one size, whatever its files hold.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Signs {
    /// Of its log's first line, which a move keeps; `None` where the log is gone.
    pub(crate) mark: Option<Sign>,
    /// There is a log, and it could not be read: this may be a copy of any other.
    pub(crate) is_unread: bool,
    pub(crate) addresses: Addresses,
}

/// O(1) listings and reads for a project, and one read for each linked worktree of it. `git` is where
/// its repository's folder stands, below the picked one.
pub(crate) fn read_facts<D: Disk + ?Sized>(
    disk: &D,
    folder: &str,
    git: Option<&str>,
    now_ms: i64,
) -> Read {
    let listed = |path: &str| disk.list(path).unwrap_or_default();
    let top = listed(folder);
    let sources: Vec<ProbeEntry> = SOURCE_FOLDERS
        .iter()
        .filter(|name| top.iter().any(|e| e.is_directory && e.name == **name))
        .flat_map(|name| listed(&below(folder, name)))
        .filter(|entry| !entry.is_directory)
        .collect();
    let has_map = MAP_PLACES
        .iter()
        .filter(|place| {
            let first = place.split('/').next().unwrap_or(place);
            top.iter().any(|e| e.is_directory && e.name == first)
        })
        .any(|place| holds_a_map(&listed(&below(folder, place))));
    let mut read = Read {
        language: language_of(&top, sources.iter()),
        has_map,
        worked: Worked::Unknown,
        signs: Signs::default(),
    };
    if let Some(git) = git {
        read_git(disk, git, now_ms, &mut read);
    }
    read
}

fn read_git<D: Disk + ?Sized>(disk: &D, git: &str, now_ms: i64, read: &mut Read) {
    if let Some(says) = log_in(disk, git, now_ms) {
        read.worked = says.worked;
        read.signs.mark = says.mark;
    }
    read.signs.is_unread = read.signs.mark.is_none() && !has_no_log(disk, git);
    let settings = below(git, "config");
    if let Ok(ends) = disk.ends(&settings, HEAD_BYTES + TAIL_BYTES, 0) {
        read.signs.addresses = addresses_in(&ends.head);
    }
    let worktrees = below(git, "worktrees");
    for entry in disk
        .list(&worktrees)
        .unwrap_or_default()
        .into_iter()
        .filter(|entry| entry.is_directory)
        .take(MOST_WORKTREES)
    {
        if let Some(says) = log_in(disk, &below(&worktrees, &entry.name), now_ms) {
            read.worked = later(read.worked, says.worked);
        }
    }
}

fn has_no_log<D: Disk + ?Sized>(disk: &D, git: &str) -> bool {
    let (logs, log) = (below(git, "logs"), below(git, "logs/HEAD"));
    match disk.kind_at(&logs) {
        Ok(None) => true,
        Ok(Some(EntryKind::Directory)) => match disk.kind_at(&log) {
            Ok(None) => true,
            Ok(Some(EntryKind::File)) => {
                let ends = disk.ends(&log, HEAD_BYTES, 0);
                ends.is_ok_and(|ends| ends.head.is_empty())
            }
            _ => false,
        },
        _ => false,
    }
}

fn log_in<D: Disk + ?Sized>(disk: &D, git: &str, now_ms: i64) -> Option<LogSays> {
    let ends = disk.ends(&below(git, "logs/HEAD"), HEAD_BYTES, TAIL_BYTES);
    Some(read_log(&ends.ok()?, now_ms))
}

pub(crate) fn below(folder: &str, name: &str) -> String {
    if folder.is_empty() {
        name.to_string()
    } else {
        format!("{folder}/{name}")
    }
}
