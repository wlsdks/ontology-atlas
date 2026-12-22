//! The entries of the index and of a tree, as Git prints them and reads them back.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::{Duration, Instant};

use crate::coded_error::coded;
use crate::git::held_files::readable;
use crate::git::repository_files::printed;

/// Another Git that holds the index is waited for this long.
const LOCK_WAIT: Duration = Duration::from_secs(1);
const LOCK_LOOK: Duration = Duration::from_millis(50);

/// What stands under a name, each part as Git spells it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Entry {
    pub(super) mode: String,
    pub(super) id: String,
}

impl Entry {
    /// A commit of another repository.
    pub(super) fn is_repository(&self) -> bool {
        self.mode == "160000"
    }

    pub(super) fn is_link(&self) -> bool {
        self.mode == "120000"
    }

    pub(super) fn is_file(&self) -> bool {
        self.mode.starts_with("100")
    }

    /// Whether it holds no text, as `git add -N` leaves a new name.
    pub(super) fn is_empty(&self) -> bool {
        const EMPTY: [&str; 2] = [
            "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391",
            "473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813",
        ];
        EMPTY.contains(&self.id.as_str())
    }
}

/// Entries by their names from the top of the repository.
pub(super) type Entries = BTreeMap<String, Entry>;

/// A file in conflict: what both sides started from, and what each made of it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct Sides {
    pub(super) before: Option<Entry>,
    pub(super) ours: Option<Entry>,
    pub(super) theirs: Option<Entry>,
}

impl Sides {
    /// Takes in one stage as Git numbers them.
    pub(super) fn add(&mut self, stage: &str, entry: Entry) {
        let side = match stage {
            "1" => &mut self.before,
            "2" => &mut self.ours,
            _ => &mut self.theirs,
        };
        *side = Some(entry);
    }
}

#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Index {
    pub(super) entries: Entries,
    pub(super) unmerged: BTreeMap<String, Sides>,
}

impl Index {
    pub(super) fn read(repo_root: &Path) -> Result<Self, String> {
        let list = ["ls-files", "--stage", "-z", "--full-name"];
        let mut index = Self::default();
        for (facts, path) in rows(&printed(repo_root, &list, b"")?)? {
            let [mode, id, stage] = facts;
            let entry = Entry { mode, id };
            if stage == "0" {
                index.entries.insert(path, entry);
            } else {
                index.unmerged.entry(path).or_default().add(&stage, entry);
            }
        }
        Ok(index)
    }
}

/// All that `tree`, or a commit, holds.
pub(super) fn tree(repo_root: &Path, tree: &str) -> Result<Entries, String> {
    let list = ["ls-tree", "-r", "-z", "--full-tree", tree];
    let rows = rows(&printed(repo_root, &list, b"")?)?;
    let entries = rows
        .into_iter()
        .map(|([mode, _, id], path)| (path, Entry { mode, id }));
    Ok(entries.collect())
}

/// The rows `<fact> <fact> <fact>\t<name>` of an answer, each ended by a NUL.
pub(super) fn rows(answer: &[u8]) -> Result<Vec<([String; 3], String)>, String> {
    let rows = answer
        .split(|byte| *byte == 0)
        .filter(|row| !row.is_empty());
    let read = rows.map(|row| {
        let row = readable(row);
        let (facts, path) = row.split_once('\t')?;
        let facts: Vec<String> = facts.split(' ').map(str::to_string).collect();
        Some((facts.try_into().ok()?, path.to_string()))
    });
    let read: Option<Vec<_>> = read.collect();
    read.ok_or_else(|| coded("git-command-failed", "an answer nobody can read"))
}

/// Gives the index each of `entries` in place of all it has under that name, or takes the name out.
/// Entries it does not name keep every mark.
pub(super) fn put(repo_root: &Path, entries: &[(&str, Option<&Entry>)]) -> Result<(), String> {
    if entries.is_empty() {
        return Ok(());
    }
    let nothing = printed(repo_root, &["rev-parse", "HEAD"], b"")?;
    let nothing = "0".repeat(readable(&nothing).trim().len());
    let lines: String = entries
        .iter()
        .map(|(path, entry)| match entry {
            Some(Entry { mode, id }) => format!("{mode} {id} 0\t{path}\0"),
            None => format!("0 {nothing} 0\t{path}\0"),
        })
        .collect();
    when_free(|| {
        printed(
            repo_root,
            &["update-index", "-z", "--index-info"],
            lines.as_bytes(),
        )
    })
    .map(|_| ())
}

/// `step`, again for [`LOCK_WAIT`] while another Git holds the index. Its lock is never deleted.
pub(super) fn when_free<T>(step: impl Fn() -> Result<T, String>) -> Result<T, String> {
    let started = Instant::now();
    loop {
        match step() {
            Err(error) if error.contains("index.lock") && started.elapsed() < LOCK_WAIT => {
                std::thread::sleep(LOCK_LOOK);
            }
            answer => return answer,
        }
    }
}
