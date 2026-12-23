//! The entries of the index and of a tree, as Git prints them and reads them back.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::{Duration, Instant};

use crate::coded_error::coded;
use crate::git::held_files::readable;
use crate::git::repository_files::{printed, printed_by_write};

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

    fn line(&self, stage: &str, path: &str) -> String {
        format!("{} {} {stage}\t{path}\0", self.mode, self.id)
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

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct Index {
    pub(super) entries: Entries,
    pub(super) unmerged: BTreeMap<String, Sides>,
}

impl Index {
    /// Whether both have the same under this name.
    pub(super) fn is_same_at(&self, path: &str, other: &Self) -> bool {
        self.entries.get(path) == other.entries.get(path)
            && self.unmerged.get(path) == other.unmerged.get(path)
    }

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
    let lines = entries.iter().flat_map(|(path, entry)| {
        let entry = entry.map(|entry| entry.line("0", path));
        [Some(nothing_at(path)), entry]
    });
    feed(repo_root, &lines.flatten().collect::<String>())
}

/// Gives the index what `from` has under each of `paths`, both sides of a conflict too.
pub(super) fn put_as_in(repo_root: &Path, paths: &[&str], from: &Index) -> Result<(), String> {
    let mut lines = String::new();
    for path in paths {
        lines.push_str(&nothing_at(path));
        let settled = from.entries.get(*path).map(|entry| entry.line("0", path));
        lines.extend(settled);
        if let Some(Sides {
            before,
            ours,
            theirs,
        }) = from.unmerged.get(*path)
        {
            let stages = [("1", before), ("2", ours), ("3", theirs)].into_iter();
            let stages = stages.filter_map(|(stage, side)| Some(side.as_ref()?.line(stage, path)));
            lines.extend(stages);
        }
    }
    feed(repo_root, &lines)
}

/// The line that takes every entry of `path` out. Git reads no more of the id than that it is one.
fn nothing_at(path: &str) -> String {
    format!("0 {} 0\t{path}\0", "0".repeat(40))
}

fn feed(repo_root: &Path, lines: &str) -> Result<(), String> {
    if lines.is_empty() {
        return Ok(());
    }
    let update = ["update-index", "-z", "--index-info"];
    when_free(|| printed_by_write(repo_root, &update, lines.as_bytes())).map(|_| ())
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
