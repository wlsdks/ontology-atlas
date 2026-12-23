//! What Git was stopped in the middle of: the act, its files in conflict, and what a merge made
//! before anybody touched it.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use hardened_git::OperationInProgress;

use super::entries::{Entries, Entry, Index, Sides, rows, tree};
use super::left_marks::with_marks_of_no_side;
use crate::coded_error::coded;
use crate::git::briefing::valid_hash;
use crate::git::classify::first_nonempty_line;
use crate::git::held_files::{HeldFiles, readable};
use crate::git::repo::{read_head, read_plain_file};
use crate::git::repository_files::{joined, printed};
use crate::git::runner::{git_version_command, hardened_repository, run_git_with_input};
use crate::git::unseen_edits::unseen_edits;

/// The first Git that merges into a tree (`merge-tree --write-tree`).
const MERGES_INTO_A_TREE: (u32, u32) = (2, 38);

/// How the index has a file that was in conflict.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum InIndex {
    Open,
    /// It was staged since, or taken out.
    Settled(Option<Entry>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Conflict {
    pub(super) sides: Sides,
    pub(super) in_index: InIndex,
    /// What Git wrote on disk when it stopped, where that is known.
    pub(super) left: Option<Entry>,
    /// `left` is of the merge made again, whose marks call the sides by other names.
    pub(super) is_left_made_again: bool,
}

/// A merge made again, away from the disk and the index.
#[derive(Debug, Default)]
pub(super) struct Merged {
    pub(super) tree: String,
    pub(super) entries: Entries,
    conflicts: BTreeMap<String, Sides>,
}

#[derive(Debug)]
pub(super) enum Made {
    Tree(Merged),
    GitTooOld,
    /// A merge of several branches, which has no such comparison, or no merge at all.
    Unknown,
}

#[derive(Debug)]
pub(super) struct Stopped {
    pub(super) operation: OperationInProgress,
    /// Of this worktree.
    pub(super) git_dir: PathBuf,
    pub(super) head: String,
    /// The commits being merged; none for another act.
    pub(super) heads: Vec<String>,
    pub(super) made: Made,
    pub(super) index: Index,
    /// The names whose file on disk is not what the index has, an edit Git was told not to look at
    /// among them. A name the index has nothing of is not here.
    pub(super) edited: BTreeSet<String>,
    /// Whether Git takes the mode of a file on disk for a change.
    pub(super) reads_modes: bool,
    pub(super) conflicts: BTreeMap<String, Conflict>,
}

impl Stopped {
    /// What each commit that is merged holds, ours first.
    pub(super) fn sides(&self, repo_root: &Path) -> Result<Vec<Entries>, String> {
        let commits = std::iter::once(&self.head).chain(&self.heads);
        commits.map(|commit| tree(repo_root, commit)).collect()
    }

    /// `None` when nothing is unfinished.
    pub(super) fn read(repo_root: &Path) -> Result<Option<Self>, String> {
        let operation = hardened_repository(repo_root)
            .operation_in_progress()
            .map_err(|error| coded("git-command-failed", error))?;
        let Some(operation) = operation else {
            return Ok(None);
        };
        let git_dir = printed(repo_root, &["rev-parse", "--absolute-git-dir"], b"")?;
        let git_dir = PathBuf::from(readable(&git_dir).trim_end_matches(['\r', '\n']));
        let head = read_head(repo_root)?.ok_or_else(|| coded("git-command-failed", "no HEAD"))?;
        let is_merge = operation == OperationInProgress::Merge;
        let heads = if is_merge {
            being_merged(&git_dir)?
        } else {
            Vec::new()
        };
        let named = if is_merge {
            prepared_message(&git_dir).1
        } else {
            Named::default()
        };
        let (index, edited, unseen, made) = std::thread::scope(|scope| {
            let index = scope.spawn(|| Index::read(repo_root));
            let edited = scope.spawn(|| edited(repo_root));
            let unseen = scope.spawn(|| unseen_edits(repo_root, "."));
            let made = Made::again(repo_root, &heads, &named.names);
            (joined(index), joined(edited), joined(unseen), made)
        });
        let (index, mut edited, made) = (index??, edited??, made?);
        edited.extend(unseen??.iter().map(|name| readable(name)));
        let mut stopped = Self {
            operation,
            git_dir,
            head,
            heads,
            made,
            index,
            edited,
            reads_modes: reads_modes(repo_root)?,
            conflicts: BTreeMap::new(),
        };
        stopped.conflicts = stopped.in_conflict(repo_root, &named)?;
        Ok(Some(stopped))
    }

    /// The files the index has in conflict, and those the merge left so and somebody settled since:
    /// staging takes the sides out of the index, and the merge made again gives them back. That one
    /// knows no `-X` option and starts no merge driver, so it can stop at a file the merge itself did
    /// not; the message Git prepared names those it did. One that holds marks is a conflict all the
    /// same, and where the names cannot be read whole every one is.
    fn in_conflict(
        &self,
        repo_root: &Path,
        named: &Named,
    ) -> Result<BTreeMap<String, Conflict>, String> {
        // A Git that merges writes this tree of what it left on disk. Another command may replace it
        // later, but none can while a conflict is open.
        let as_left = if self.index.unmerged.is_empty() {
            Entries::default()
        } else {
            tree(repo_root, "AUTO_MERGE").unwrap_or_default()
        };
        let mut found: BTreeMap<String, Conflict> = BTreeMap::new();
        for (path, sides) in &self.index.unmerged {
            let made = self.merged().and_then(|it| it.entries.get(path));
            let conflict = Conflict {
                sides: sides.clone(),
                in_index: InIndex::Open,
                left: as_left.get(path).or(made).cloned(),
                is_left_made_again: !as_left.contains_key(path),
            };
            found.insert(path.clone(), conflict);
        }
        let settled = |path: &str, sides: &Sides, left| Conflict {
            sides: sides.clone(),
            in_index: InIndex::Settled(self.index.entries.get(path).cloned()),
            left,
            is_left_made_again: true,
        };
        if let Some(merged) = self.merged() {
            let is_told = self.are_told_by(merged, named);
            let (listed, others): (Vec<_>, Vec<_>) = merged
                .conflicts
                .iter()
                .filter(|(path, _)| !found.contains_key(*path))
                .partition(|(path, _)| !is_told || named.names.contains(*path));
            let others = others.into_iter().map(|(path, _)| path.as_str());
            let marked = with_marks_of_no_side(repo_root, self, &others.collect::<Vec<_>>())?;
            let marked = marked
                .iter()
                .filter_map(|path| merged.conflicts.get_key_value(path));
            for (path, sides) in listed.into_iter().chain(marked) {
                let left = merged.entries.get(path).cloned();
                found
                    .entry(path.clone())
                    .or_insert_with(|| settled(path, sides, left));
            }
        } else if self.operation == OperationInProgress::Merge {
            for (path, sides) in self.seen(repo_root) {
                let conflict = settled(&path, &sides, None);
                found.entry(path).or_insert(conflict);
            }
        }
        Ok(found)
    }

    /// Whether the message tells every file that the merge stopped at. A line break in a name splits
    /// it over two lines, and what follows could be taken for anything.
    fn are_told_by(&self, merged: &Merged, named: &Named) -> bool {
        let is_known = |name: &String| {
            merged.conflicts.contains_key(name)
                || self.index.entries.contains_key(name)
                || self.index.unmerged.contains_key(name)
        };
        let mut conflicts = merged.conflicts.keys().chain(self.index.unmerged.keys());
        named.is_whole
            && named.names.iter().all(is_known)
            && !conflicts.any(|name| name.contains(['\n', '\r']))
    }

    pub(super) fn merged(&self) -> Option<&Merged> {
        match &self.made {
            Made::Tree(merged) => Some(merged),
            _ => None,
        }
    }

    /// The conflicts this process saw in this very merge. Without a merge to make again they are all
    /// that tells a settled file from another, until Atlas closes.
    fn seen(&self, repo_root: &Path) -> BTreeMap<String, Sides> {
        type Seen = (PathBuf, Vec<String>, BTreeMap<String, Sides>);
        static SEEN: Mutex<Vec<Seen>> = Mutex::new(Vec::new());
        let mut merge = vec![self.head.clone()];
        merge.extend(self.heads.iter().cloned());
        let mut all = SEEN.lock().unwrap_or_else(PoisonError::into_inner);
        let is_other = |(root, of, _): &Seen| root == repo_root && *of != merge;
        all.retain(|seen| !is_other(seen));
        let at = all.iter().position(|(root, _, _)| root == repo_root);
        let mut known = at.map_or_else(BTreeMap::new, |at| all.swap_remove(at).2);
        let now = self.index.unmerged.iter();
        known.extend(now.map(|(path, sides)| (path.clone(), sides.clone())));
        all.push((repo_root.to_path_buf(), merge, known.clone()));
        known
    }

    /// Whether a file that the index has nothing of stands at `path`. A disk that folds letter case
    /// finds a tracked file under a name that is none.
    pub(super) fn stands(&self, held: &HeldFiles<'_>, path: &str) -> bool {
        let found = fs::symlink_metadata(held.path(path.as_bytes()));
        found.is_ok_and(|found| !found.is_dir()) && {
            let spelled = readable(&held.on_disk(path.as_bytes()));
            spelled == path || !self.index.entries.contains_key(&spelled)
        }
    }
}

impl Made {
    /// The merge of `heads` made again. `named` are the files in conflict as Git named them.
    fn again(repo_root: &Path, heads: &[String], named: &BTreeSet<String>) -> Result<Self, String> {
        let [theirs] = heads else {
            return Ok(Self::Unknown);
        };
        if version()? < MERGES_INTO_A_TREE {
            return Ok(Self::GitTooOld);
        }
        let merge = [
            "merge-tree",
            "--write-tree",
            "--no-messages",
            "--allow-unrelated-histories",
            "-z",
            "HEAD",
            theirs,
        ];
        let run = run_git_with_input(repo_root, &merge, b"")?;
        if run.code == Some(129) {
            return Ok(Self::GitTooOld);
        }
        // 1 is a merge with conflicts, which has a tree too.
        if !matches!(run.code, Some(0 | 1)) {
            let said = first_nonempty_line(&String::from_utf8_lossy(&run.stderr));
            return Err(coded("git-command-failed", said.unwrap_or_default()));
        }
        let end = run.stdout.iter().position(|byte| *byte == 0);
        let (id, listed) = run.stdout.split_at(end.unwrap_or(run.stdout.len()));
        let own = |path: String| own_name(path, theirs, named);
        let mut merged = Merged {
            tree: readable(id),
            ..Merged::default()
        };
        for ([mode, id, stage], path) in rows(listed)? {
            let sides = merged.conflicts.entry(own(path)).or_default();
            sides.add(&stage, Entry { mode, id });
        }
        let entries = tree(repo_root, &merged.tree)?.into_iter();
        merged.entries = entries.map(|(path, entry)| (own(path), entry)).collect();
        Ok(Self::Tree(merged))
    }
}

/// A file that meets a folder of its name is moved to `<name>~<what the side was called>`. This merge
/// calls the other side by its commit; `named` has the name the file has.
fn own_name(path: String, theirs: &str, named: &BTreeSet<String>) -> String {
    let Some((name, _)) = path.split_once(&format!("~{theirs}")) else {
        return path;
    };
    let moved = format!("{name}~");
    let is_theirs = |it: &&String| it.starts_with(&moved) && **it != format!("{moved}HEAD");
    named.iter().find(is_theirs).cloned().unwrap_or(path)
}

fn version() -> Result<(u32, u32), String> {
    let said = git_version_command().output();
    let said = said.map_err(|error| coded("git-not-runnable", error))?;
    // `git version 2.54.0`, and on some systems more after it.
    let said = readable(&said.stdout);
    let version = said.split_ascii_whitespace().nth(2).unwrap_or_default();
    let mut numbers = version.split('.').map(|part| part.parse().unwrap_or(0));
    Ok((numbers.next().unwrap_or(0), numbers.next().unwrap_or(0)))
}

fn being_merged(git_dir: &Path) -> Result<Vec<String>, String> {
    let commits = read_plain_file(&git_dir.join("MERGE_HEAD"));
    let commits = readable(&commits.map_err(|error| coded("git-command-failed", error))?);
    let commits = commits.lines().filter(|commit| valid_hash(commit));
    Ok(commits.map(str::to_string).collect())
}

/// The files in conflict that the message Git prepared names.
#[derive(Debug, Default)]
pub(super) struct Named {
    names: BTreeSet<String>,
    /// Each line to the end of the message is one name.
    is_whole: bool,
}

/// The message Git prepared for the merge, without the list of files in conflict it ends with, and
/// that list.
pub(super) fn prepared_message(git_dir: &Path) -> (String, Named) {
    let Ok(text) = read_plain_file(&git_dir.join("MERGE_MSG")) else {
        return Default::default();
    };
    let text = readable(&text);
    let lines: Vec<&str> = text.lines().collect();
    // `# Conflicts:` and `#\t<name>`, with whatever starts a comment in this repository.
    let title = lines.iter().rposition(|line| line.ends_with("Conflicts:"));
    let Some((title, comment)) = title.and_then(|at| {
        let line = lines.get(at)?;
        Some((at, line.strip_suffix("Conflicts:")?.trim_end()))
    }) else {
        let named = Named {
            is_whole: true,
            ..Named::default()
        };
        return (text, named);
    };
    let name = |line: &&str| Some(line.strip_prefix(comment)?.strip_prefix('\t')?.to_string());
    let after = lines.get(title + 1..).unwrap_or_default();
    let listed: Vec<String> = after.iter().map_while(name).collect();
    let rest = after.get(listed.len()..).unwrap_or_default();
    let before = lines.get(..title).unwrap_or_default();
    let message = [before, rest].concat().join("\n");
    let named = Named {
        names: listed.into_iter().collect(),
        is_whole: rest.is_empty(),
    };
    (message, named)
}

fn reads_modes(repo_root: &Path) -> Result<bool, String> {
    let ask = ["config", "--type=bool", "--get", "core.fileMode"];
    let set = run_git_with_input(repo_root, &ask, b"")?;
    Ok(cfg!(unix) && readable(&set.stdout).trim() != "false")
}

/// The names whose file on disk differs from the index. A file only touched does not.
pub(super) fn edited(repo_root: &Path) -> Result<BTreeSet<String>, String> {
    differ_on_disk(repo_root, &[])
}

/// Of the files in the index, the names of those whose file on disk is not the last commit's.
pub(super) fn unlike_the_last_commit(repo_root: &Path) -> Result<BTreeSet<String>, String> {
    differ_on_disk(repo_root, &["HEAD"])
}

fn differ_on_disk(repo_root: &Path, from: &[&str]) -> Result<BTreeSet<String>, String> {
    let differ = [
        "-c",
        "diff.autoRefreshIndex=true",
        "diff",
        "--name-only",
        "-z",
        "--no-renames",
        "--ignore-submodules=all",
    ];
    let names = printed(repo_root, &[&differ[..], from].concat(), b"")?;
    let names = names.split(|byte| *byte == 0);
    Ok(names
        .filter(|name| !name.is_empty())
        .map(readable)
        .collect())
}
