//! Whether something moved since it was read, told without starting a program: by the times of the files a
//! change leaves behind.

use std::collections::HashMap;
use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use work_tickets::{NEWEST, TicketNumber, TicketStore};

/// Folders of branches lie no deeper than their names have slashes.
const DEEPEST: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(super) struct FileMark {
    written: Option<SystemTime>,
    bytes: u64,
    file: u64,
}

impl FileMark {
    pub(super) fn of(path: &Path) -> Option<Self> {
        let facts = fs::symlink_metadata(path).ok()?;
        #[cfg(unix)]
        let file = std::os::unix::fs::MetadataExt::ino(&facts);
        #[cfg(not(unix))]
        let file = 0;
        Some(Self {
            written: facts.modified().ok(),
            bytes: facts.len(),
            file,
        })
    }

    /// Whether another writing of the file would have another mark, as far as that can be told.
    pub(super) const fn tells(self) -> bool {
        self.written.is_some()
    }
}

/// The tickets there are, and how the files stand that are read again when they moved.
#[derive(Debug, Default)]
pub(super) struct TicketMarks {
    /// The highest first.
    pub(super) numbers: Vec<TicketNumber>,
    of: HashMap<TicketNumber, FileMark>,
}

impl TicketMarks {
    /// `older` are those past the newest that are looked at too.
    pub(super) fn of(
        store: &TicketStore,
        older: impl Iterator<Item = TicketNumber>,
    ) -> io::Result<Self> {
        let numbers = store.numbers()?;
        let looked_at = numbers.iter().copied().take(NEWEST).chain(older);
        let marked = |number| Some((number, FileMark::of(&store.file_of(number))?));
        let of = looked_at.filter_map(marked).collect();
        Ok(Self { numbers, of })
    }

    pub(super) fn of_ticket(&self, number: TicketNumber) -> Option<FileMark> {
        self.of.get(&number).copied()
    }

    pub(super) fn add_to(&self, hasher: &mut DefaultHasher) {
        self.numbers.hash(hasher);
        for number in &self.numbers {
            self.of.get(number).hash(hasher);
        }
    }
}

/// Another number once a branch, main, or what a worktree stands at has moved. Git replaces the file of a
/// branch and never writes on in it, so the time of its folder tells.
pub(super) fn git_mark(shared: &Path) -> u64 {
    let mut hasher = DefaultHasher::new();
    let mut mark = |path: PathBuf| FileMark::of(&path).hash(&mut hasher);
    for name in ["HEAD", "packed-refs", "logs/HEAD", "reftable/tables.list"] {
        mark(shared.join(name));
    }
    for name in ["refs/heads", "refs/remotes/origin"] {
        let mut folders = vec![(shared.join(name), 0)];
        while let Some((folder, depth)) = folders.pop() {
            if depth < DEEPEST {
                folders.extend(folders_in(&folder).map(|below| (below, depth + 1)));
            }
            mark(folder);
        }
    }
    let mut worktrees: Vec<PathBuf> = folders_in(&shared.join("worktrees")).collect();
    worktrees.sort_unstable();
    for worktree in worktrees {
        mark(worktree.join("HEAD"));
        mark(worktree.join("logs/HEAD"));
        mark(worktree.join("reftable/tables.list"));
        mark(worktree);
    }
    hasher.finish()
}

fn folders_in(folder: &Path) -> impl Iterator<Item = PathBuf> + use<> {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    let folders = entries.filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()));
    folders.map(|entry| entry.path())
}
