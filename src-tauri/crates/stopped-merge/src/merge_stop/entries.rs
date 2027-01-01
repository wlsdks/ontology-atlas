//! The entries of the index and of a tree, as Git prints them and reads them back.

use std::collections::{BTreeMap, VecDeque};
use std::path::Path;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use act_door::Turn;

use crate::classify::is_over_the_index_lock;
use atlas_contract::coded_error::coded;
use git_review::repository_files::{printed, printed_by_write};
use shown_changes::held_files::readable;

/// Another Git that holds the index is waited for this long.
pub(super) const LOCK_WAIT: Duration = Duration::from_secs(1);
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
        Self::read_with_marks(repo_root).map(|(index, _)| index)
    }

    /// With the names as [`shown_changes::unseen_edits::marked_names`] has them.
    pub(super) fn read_with_marks(repo_root: &Path) -> Result<(Self, Vec<Vec<u8>>), String> {
        let list = ["ls-files", "--stage", "-v", "-z", "--full-name"];
        let printed = printed(repo_root, &list, b"")?;
        let mut index = Self::default();
        let mut marked = Vec::new();
        for row in printed.split(|byte| *byte == 0).filter(|it| !it.is_empty()) {
            let mark = row.get(..2).unwrap_or_default();
            let name = row.splitn(2, |byte| *byte == b'\t').nth(1);
            marked.push([mark, name.unwrap_or_default()].concat());
            let ([mode, id, stage], path) = read_row(row.get(2..).unwrap_or_default())?;
            let entry = Entry { mode, id };
            if stage == "0" {
                index.entries.insert(path, entry);
            } else {
                index.unmerged.entry(path).or_default().add(&stage, entry);
            }
        }
        Ok((index, marked))
    }
}

/// What Git printed of the last trees asked for, by their ids: an id names the same entries for ever,
/// and every look at one stopped merge asks for the same three or four.
static LISTED: Mutex<VecDeque<(String, Arc<[u8]>)>> = Mutex::new(VecDeque::new());
const TREES_KEPT: usize = 8;
/// The names of about ten thousand files. A longer list is asked for each time.
const LONGEST_KEPT: usize = 1024 * 1024;

/// All that `tree`, or a commit, holds.
pub(super) fn tree(repo_root: &Path, tree: &str) -> Result<Entries, String> {
    let kept = || LISTED.lock().unwrap_or_else(PoisonError::into_inner);
    let known = kept().iter().find(|(id, _)| id == tree).cloned();
    let listed = if let Some((_, listed)) = known {
        listed
    } else {
        let list = ["ls-tree", "-r", "-z", "--full-tree", tree];
        let listed: Arc<[u8]> = printed(repo_root, &list, b"")?.into();
        if is_whole_id(tree) && listed.len() <= LONGEST_KEPT {
            let mut kept = kept();
            kept.push_front((tree.to_string(), Arc::clone(&listed)));
            kept.truncate(TREES_KEPT);
        }
        listed
    };
    let entries = rows(&listed)?
        .into_iter()
        .map(|([mode, _, id], path)| (path, Entry { mode, id }));
    Ok(entries.collect())
}

/// A name, or an id cut short, can mean another object later.
pub(super) fn is_whole_id(name: &str) -> bool {
    matches!(name.len(), 40 | 64) && name.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// The rows `<fact> <fact> <fact>\t<name>` of an answer, each ended by a NUL.
pub(super) fn rows(answer: &[u8]) -> Result<Vec<([String; 3], String)>, String> {
    let rows = answer
        .split(|byte| *byte == 0)
        .filter(|row| !row.is_empty());
    rows.map(read_row).collect()
}

fn read_row(row: &[u8]) -> Result<([String; 3], String), String> {
    let row = readable(row);
    let read = row.split_once('\t').and_then(|(facts, path)| {
        let facts: Vec<String> = facts.split(' ').map(str::to_string).collect();
        Some((facts.try_into().ok()?, path.to_string()))
    });
    read.ok_or_else(|| coded("git-command-failed", "an answer nobody can read"))
}

/// Gives the index each of `entries` in place of all it has under that name, or takes the name out.
/// Entries it does not name keep every mark.
pub(super) fn put(
    turn: &Turn,
    repo_root: &Path,
    entries: &[(&str, Option<&Entry>)],
) -> Result<(), String> {
    let lines = entries.iter().flat_map(|(path, entry)| {
        let entry = entry.map(|entry| entry.line("0", path));
        [Some(nothing_at(path)), entry]
    });
    feed(turn, repo_root, &lines.flatten().collect::<String>())
}

/// Gives the index what `from` has under each of `paths`, both sides of a conflict too.
pub(super) fn put_as_in(
    turn: &Turn,
    repo_root: &Path,
    paths: &[&str],
    from: &Index,
) -> Result<(), String> {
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
    feed(turn, repo_root, &lines)
}

/// The line that takes every entry of `path` out. Git reads no more of the id than that it is one.
fn nothing_at(path: &str) -> String {
    format!("0 {} 0\t{path}\0", "0".repeat(40))
}

fn feed(turn: &Turn, repo_root: &Path, lines: &str) -> Result<(), String> {
    if lines.is_empty() {
        return Ok(());
    }
    let update = ["update-index", "-z", "--index-info"];
    when_free(|| printed_by_write(turn, repo_root, &update, lines.as_bytes())).map(|_| ())
}

/// `step`, again for [`LOCK_WAIT`] from its first refusal while another Git holds the index. Its lock
/// is never deleted.
pub(super) fn when_free<T>(step: impl Fn() -> Result<T, String>) -> Result<T, String> {
    let mut refused = None;
    loop {
        match step() {
            Err(error)
                if is_over_the_index_lock(&error)
                    && refused.get_or_insert_with(Instant::now).elapsed() < LOCK_WAIT =>
            {
                std::thread::sleep(LOCK_LOOK);
            }
            answer => return answer,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use git_review::repository_files::test_support::Planted;

    /// Only an id names the same entries for ever.
    #[test]
    fn a_name_is_listed_anew_once_it_means_another_commit() {
        let planted = Planted::new("tree-by-name", &[("a.txt", "one\n")]);
        let names = |of: &str| -> Vec<String> {
            let entries = tree(&planted.work, of).unwrap();
            entries.into_keys().collect()
        };
        assert_eq!(names("main"), ["a.txt"]);
        planted.write("b.txt", "two\n");
        let second = planted.commit_all("second");
        assert_eq!(names("main"), ["a.txt", "b.txt"]);
        assert_eq!(names(&second), names("main"));
        assert_eq!(names(second.get(..12).unwrap()), names("main"));
    }
}
