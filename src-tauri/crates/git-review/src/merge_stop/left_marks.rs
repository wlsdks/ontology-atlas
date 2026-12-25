//! Marks of a conflict that Git's index holds and no list of conflicts tells.

use std::collections::{BTreeSet, HashSet};
use std::path::Path;

use super::conflicts::{Blobs, LARGEST_PICTURE};
use super::entries::{Entries, Entry};
use super::marks::{Lengths, Marks};
use super::stopped::Stopped;
use crate::classify::first_nonempty_line;
use crate::runner::run_git_with_input;
use atlas_contract::coded_error::coded;
use shown_changes::held_files::readable;

/// The files that nobody named as in conflict and that would be committed with marks. A text the
/// merge made whole is none of them, nor is a new file of the person's own, which may be about marks.
pub(super) fn marked_and_unlisted(
    repo_root: &Path,
    stopped: &Stopped,
) -> Result<Vec<String>, String> {
    let sides = stopped.sides(repo_root)?;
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
    let lengths = Lengths::read(repo_root, &sides, &unlisted)?;
    let found = with_a_line_like_one(repo_root, &lengths, &unlisted)?;
    let found: Vec<&str> = found.iter().map(String::as_str).collect();
    with_marks_among(repo_root, stopped, &sides, &lengths, &found)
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
    let settled: Vec<&str> = settled.collect();
    if settled.is_empty() {
        return Ok(Vec::new());
    }
    let sides = stopped.sides(repo_root)?;
    let lengths = Lengths::read(repo_root, &sides, &settled)?;
    let marked = with_a_line_like_one(repo_root, &lengths, &settled)?;
    if marked.is_empty() {
        return Ok(Vec::new());
    }
    let marked: Vec<&str> = marked.iter().map(String::as_str).collect();
    with_marks_among(repo_root, stopped, &sides, &lengths, &marked)
}

/// Of `paths`, in each of which a search found a mark, those with one of their own. A text too large
/// to compare is among them.
fn with_marks_among(
    repo_root: &Path,
    stopped: &Stopped,
    sides: &[Entries],
    lengths: &Lengths,
    paths: &[&str],
) -> Result<Vec<String>, String> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }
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
        let Some(text) = staged(path).and_then(|id| blobs.text(id)) else {
            return true;
        };
        let is_own = |marks: Marks| {
            let ends_in = |id| marks.ends_in(blobs.text(id).unwrap_or_default());
            let known: BTreeSet<&[u8]> = of_sides(path).into_iter().flat_map(ends_in).collect();
            !marks.ends_in(text).is_subset(&known)
        };
        lengths.of(path).into_iter().any(is_own)
    };
    let marked = paths.iter().copied().filter(has_own);
    Ok(marked.map(str::to_string).collect())
}

/// Those of `paths` whose text in the index has a line like a mark. Git searches, so that a merge of
/// many files reads none of them one by one.
fn with_a_line_like_one(
    repo_root: &Path,
    lengths: &Lengths,
    paths: &[&str],
) -> Result<Vec<String>, String> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    let pattern = lengths.searched();
    let search = [
        "grep",
        "--cached",
        // A config can ask for colors in what no person reads, and they would be part of a name.
        "--no-color",
        "--no-recurse-submodules",
        "--text",
        "--full-name",
        "--files-with-matches",
        "-z",
        "-E",
        "-e",
        &pattern,
    ];
    let paths: HashSet<&str> = paths.iter().copied().collect();
    let run = run_git_with_input(repo_root, &search, b"")?;
    // 1 is an answer too: no file has one.
    if !matches!(run.code, Some(0 | 1)) {
        let said = first_nonempty_line(&String::from_utf8_lossy(&run.stderr));
        return Err(coded("git-command-failed", said.unwrap_or_default()));
    }
    let names = run.stdout.split(|byte| *byte == 0).map(readable);
    let mut found: Vec<String> = names.filter(|name| paths.contains(name.as_str())).collect();
    found.sort();
    Ok(found)
}
