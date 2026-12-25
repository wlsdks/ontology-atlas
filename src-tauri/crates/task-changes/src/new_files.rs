//! The lines of the files Git does not track yet, counted as `git diff --numstat` counts those of a
//! file it was told of. What is read stays in this file: a number leaves it.

use std::collections::HashMap;
use std::path::Path;

use atlas_contract::Count;
use confined_files::{EntryKind, ProbeFolder};

use crate::answer::{Lines, NotCounted};
use crate::differences::not_counted;

const LARGEST_FILE: u64 = 8 * 1024 * 1024;
/// How far Git looks for a NUL, by which it calls a file binary.
const BINARY_WITHIN: usize = 8000;

pub(crate) struct NewFiles {
    worktree: ProbeFolder,
    /// Whether each folder on the way to a file is a folder, and no link to one.
    folders: HashMap<String, bool>,
    bytes_left: u64,
}

impl NewFiles {
    pub(crate) fn below(worktree: &Path, most_bytes: u64) -> std::io::Result<Self> {
        Ok(Self {
            worktree: ProbeFolder::open(worktree)?,
            folders: HashMap::new(),
            bytes_left: most_bytes,
        })
    }

    pub(crate) fn lines_of(&mut self, path: &str) -> Lines {
        let unreadable = not_counted(NotCounted::Unreadable);
        if !self.is_reached_without_links(path) {
            return unreadable;
        }
        let Ok(Some(facts)) = self.worktree.facts(path) else {
            return unreadable;
        };
        match facts.kind {
            EntryKind::File => {}
            // Git keeps where it leads as one line, and so does this without a look at it.
            EntryKind::Symlink => return added(1),
            _ => return unreadable,
        }
        if facts.size > LARGEST_FILE.min(self.bytes_left) {
            return not_counted(NotCounted::TooLarge);
        }
        // One byte more tells a file that grew since.
        let Ok(text) = self.worktree.read_prefix(path, LARGEST_FILE + 1) else {
            return unreadable;
        };
        let size = u64::try_from(text.len()).unwrap_or(u64::MAX);
        self.bytes_left = self.bytes_left.saturating_sub(size);
        if size > LARGEST_FILE {
            return not_counted(NotCounted::TooLarge);
        }
        counted(&text)
    }

    fn is_reached_without_links(&mut self, path: &str) -> bool {
        path.match_indices('/').all(|(slash, _)| {
            let folder = path.get(..slash).unwrap_or_default();
            if let Some(known) = self.folders.get(folder) {
                return *known;
            }
            let facts = self.worktree.facts(folder);
            let is_folder = matches!(facts, Ok(Some(facts)) if facts.kind == EntryKind::Directory);
            self.folders.insert(folder.to_string(), is_folder);
            is_folder
        })
    }
}

fn counted(text: &[u8]) -> Lines {
    if text.iter().take(BINARY_WITHIN).any(|byte| *byte == 0) {
        return Lines::Binary;
    }
    let ends = text.iter().filter(|byte| **byte == b'\n').count();
    let has_an_open_end = text.last().is_some_and(|byte| *byte != b'\n');
    added(u64::try_from(ends).unwrap_or(u64::MAX) + u64::from(has_an_open_end))
}

fn added(lines: u64) -> Lines {
    Lines::Counted {
        added: Count::of(lines),
        removed: Count::of(0),
    }
}
