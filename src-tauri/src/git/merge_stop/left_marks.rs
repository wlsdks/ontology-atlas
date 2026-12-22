//! Marks of a conflict that Git's index holds and no list of conflicts tells.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;

use super::conflicts::{Blobs, LARGEST_PICTURE};
use super::entries::{Entries, Entry, tree};
use super::marks::Marks;
use super::stopped::Stopped;
use crate::coded_error::coded;
use crate::git::classify::first_nonempty_line;
use crate::git::held_files::readable;
use crate::git::runner::run_git_with_input;

/// The files that nobody named as in conflict and that would be committed with marks. A text the
/// merge made whole is none of them, nor is a new file of the person's own, which may be about marks.
pub(super) fn marked_and_unlisted(
    repo_root: &Path,
    stopped: &Stopped,
) -> Result<Vec<String>, String> {
    let sides = sides(repo_root, stopped)?;
    let is_merged = |path: &str, entry: &Entry| {
        let mut own = sides.iter().filter_map(|side| side.get(path)).peekable();
        own.peek().is_some() && own.all(|side| side != entry)
    };
    let is_as_made = |path: &str, entry: &Entry| {
        let made = stopped.merged().and_then(|merged| merged.entries.get(path));
        made == Some(entry)
    };
    let entries = stopped.index.entries.iter();
    let unlisted = entries.filter(|(path, entry)| {
        entry.is_file()
            && !stopped.conflicts.contains_key(*path)
            && is_merged(path, entry)
            && !is_as_made(path, entry)
    });
    let unlisted: Vec<&str> = unlisted.map(|(path, _)| path.as_str()).collect();
    let found = searched(repo_root, &unlisted)?;
    let found: Vec<&str> = found.iter().map(String::as_str).collect();
    with_marks_among(repo_root, stopped, &sides, &found)
}

/// Those of `paths` whose text in the index holds a mark that no side has. The marks are Git's then,
/// whatever became of its list.
pub(super) fn with_marks_of_no_side(
    repo_root: &Path,
    stopped: &Stopped,
    paths: &[&str],
) -> Result<Vec<String>, String> {
    let settled = paths.iter().copied();
    let settled = settled.filter(|path| stopped.index.entries.contains_key(*path));
    let marked = searched(repo_root, &settled.collect::<Vec<_>>())?;
    if marked.is_empty() {
        return Ok(Vec::new());
    }
    let marked: Vec<&str> = marked.iter().map(String::as_str).collect();
    with_marks_among(repo_root, stopped, &sides(repo_root, stopped)?, &marked)
}

/// What each commit that is merged holds, ours first.
fn sides(repo_root: &Path, stopped: &Stopped) -> Result<Vec<Entries>, String> {
    let commits = std::iter::once(&stopped.head).chain(&stopped.heads);
    commits.map(|commit| tree(repo_root, commit)).collect()
}

/// Of `paths`, in each of which a search found a mark, those with one of their own. A text too large
/// to compare is among them.
fn with_marks_among(
    repo_root: &Path,
    stopped: &Stopped,
    sides: &[Entries],
    paths: &[&str],
) -> Result<Vec<String>, String> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    let lengths = Marks::of_files(repo_root, paths)?;
    let of_sides = |path: &str| {
        let own = sides.iter().filter_map(|side| side.get(path));
        own.map(|entry| entry.id.as_str()).collect::<Vec<_>>()
    };
    let staged = |path: &str| stopped.index.entries.get(path).map(|it| it.id.as_str());
    let ids = paths.iter().flat_map(|path| {
        let ids = of_sides(path).into_iter().chain(staged(path));
        ids.map(|id| format!("{id}\n"))
    });
    let blobs = Blobs::of(repo_root, ids.collect(), |_| LARGEST_PICTURE)?;
    let has_own = |path: &&str| {
        let marks = lengths.get(*path).copied().unwrap_or_default();
        let ends_in = |id| marks.ends_in(blobs.text(id).unwrap_or_default());
        let known: BTreeSet<&[u8]> = of_sides(path).into_iter().flat_map(ends_in).collect();
        let staged = staged(path).and_then(|id| blobs.text(id));
        staged.is_none_or(|text| !marks.ends_in(text).is_subset(&known))
    };
    let marked = paths.iter().copied().filter(has_own);
    Ok(marked.map(str::to_string).collect())
}

/// Those of `paths` whose text in the index has a line like a mark. Git searches, so that a merge of
/// many files reads none of them one by one.
fn searched(repo_root: &Path, paths: &[&str]) -> Result<Vec<String>, String> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    let lengths = Marks::of_files(repo_root, paths)?;
    let mut by_length: HashMap<Marks, HashSet<&str>> = HashMap::new();
    for path in paths {
        let marks = lengths.get(*path).copied().unwrap_or_default();
        by_length.entry(marks).or_default().insert(path);
    }
    let mut found = Vec::new();
    for (marks, paths) in by_length {
        let pattern = marks.searched();
        let search = [
            "grep",
            "--cached",
            "--no-recurse-submodules",
            "--text",
            "--full-name",
            "--files-with-matches",
            "-z",
            "-E",
            "-e",
            &pattern,
        ];
        let run = run_git_with_input(repo_root, &search, b"")?;
        // 1 is an answer too: no file has one.
        if !matches!(run.code, Some(0 | 1)) {
            let said = first_nonempty_line(&String::from_utf8_lossy(&run.stderr));
            return Err(coded("git-command-failed", said.unwrap_or_default()));
        }
        let names = run.stdout.split(|byte| *byte == 0).map(readable);
        found.extend(names.filter(|name| paths.contains(name.as_str())));
    }
    found.sort();
    Ok(found)
}
