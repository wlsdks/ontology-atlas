//! What a fix's worktree and its check's hold that no branch, tag or remote branch does.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs;
use std::io;
use std::path::Path;

use super::ground::{Pinned, STATUS, run_with};
use super::staging::changed_paths;
use crate::git::LocalRun;

/// What no commit of a fix holds, by path.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Uncommitted {
    /// A commit of the fix would carry these. New files first: Git holds no version of them.
    pub(crate) kept: Vec<String>,
    /// It leaves these out (`staging::changed_paths`).
    pub(crate) left_out: Vec<String>,
    /// Git was told to ignore these; a folder ends in `/` and comes after the files.
    pub(crate) ignored: Vec<String>,
    /// Files that are gone from the worktree and stand in Git.
    pub(crate) deleted: usize,
}

impl Uncommitted {
    /// Says which folder each path is in, where a fix has more than one.
    pub(crate) fn name_its_folder(&mut self, folder: &Path) {
        let name = folder.file_name().unwrap_or_default().to_string_lossy();
        for path in [&mut self.kept, &mut self.left_out, &mut self.ignored]
            .into_iter()
            .flatten()
        {
            path.insert_str(0, &format!("{name}/"));
        }
    }

    pub(crate) fn extend(&mut self, more: Self) {
        self.kept.extend(more.kept);
        self.left_out.extend(more.left_out);
        self.ignored.extend(more.ignored);
        self.deleted += more.deleted;
    }
}

/// `record` is the repository's own of `worktree`.
pub(crate) fn uncommitted(
    repo_root: &Path,
    record: &Path,
    worktree: &Path,
) -> Result<Uncommitted, String> {
    let pinned = Pinned::to_record(repo_root, record, worktree)?;
    let mut asked = STATUS.to_vec();
    asked.push("--ignored=matching");
    let status = pinned.git(LocalRun::Read, &asked)?;
    let (mut new, mut changed) = (Vec::new(), Vec::new());
    let mut found = Uncommitted::default();
    for entry in status.split_inclusive(|byte| *byte == 0) {
        match entry {
            [b'!', b'!', _, path @ .., 0] => {
                found
                    .ignored
                    .push(String::from_utf8_lossy(path).into_owned());
            }
            [b'?', b'?', ..] => new.extend_from_slice(entry),
            // `AD` and `MD` are more than that: what was staged stands in no commit.
            [b' ', b'D', ..] | [b'D', b' ', ..] => found.deleted += 1,
            _ => changed.extend_from_slice(entry),
        }
    }
    if !record.join("index").exists() {
        // Git then tells every file as new, and as deleted what is not there.
        new = written_since(&pinned, worktree, &new)?;
        found.deleted = 0;
    }
    found.ignored.sort_by_key(|path| path.ends_with('/'));
    for path in edited_unseen(&pinned, worktree)? {
        changed.extend_from_slice(&[b" M ", path.as_bytes(), b"\0"].concat());
    }
    new.extend_from_slice(&changed);
    (found.kept, found.left_out) = changed_paths(&new);
    Ok(found)
}

/// The files that differ from the index and that Git was told not to look at (`git update-index
/// --assume-unchanged`, `--skip-worktree`), so that no status names them.
fn edited_unseen(pinned: &Pinned<'_>, worktree: &Path) -> Result<Vec<String>, String> {
    let listed = pinned.git(LocalRun::Read, &["ls-files", "-z", "-v", "--stage"])?;
    let listed = String::from_utf8_lossy(&listed);
    let mut edited = Vec::new();
    let mut to_compare = Vec::new();
    for entry in listed.split('\0') {
        // `<tag> <mode> <id> <stage>\t<path>`; the tag of these is `S` or a small letter.
        let Some((facts, path)) = entry.split_once('\t') else {
            continue;
        };
        let mut facts = facts.split(' ');
        let is_unseen = facts
            .next()
            .is_some_and(|tag| tag == "S" || tag.starts_with(|c: char| c.is_ascii_lowercase()));
        if !is_unseen {
            continue;
        }
        let id = facts.nth(1).unwrap_or_default();
        let on_disk = worktree.join(path);
        match fs::symlink_metadata(&on_disk) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Ok(facts) if facts.is_file() && !path.contains('\n') => {
                to_compare.push((path, id, on_disk.to_string_lossy().into_owned()));
            }
            _ => edited.push(path.to_string()),
        }
    }
    edited.extend(differing(pinned, &to_compare)?);
    Ok(edited)
}

/// The entries of `new` that are not as the checked-out commit holds them, for a worktree without an
/// index, as a start that stopped leaves it.
fn written_since(pinned: &Pinned<'_>, worktree: &Path, new: &[u8]) -> Result<Vec<u8>, String> {
    let held = pinned.git(LocalRun::Read, &["ls-tree", "-r", "-z", "HEAD"])?;
    let held = String::from_utf8_lossy(&held);
    // `<mode> <type> <id>\t<path>`
    let held: HashMap<&str, &str> = held
        .split('\0')
        .filter_map(|entry| entry.split_once('\t'))
        .filter_map(|(facts, path)| Some((path, facts.split(' ').nth(2)?)))
        .collect();
    let mut to_compare = Vec::new();
    for entry in new.split(|byte| *byte == 0) {
        let Ok(path) = str::from_utf8(entry.get(3..).unwrap_or_default()) else {
            continue;
        };
        let on_disk = worktree.join(path);
        let is_file = fs::symlink_metadata(&on_disk).is_ok_and(|facts| facts.is_file());
        if let Some(id) = held.get(path).filter(|_| is_file && !path.contains('\n')) {
            to_compare.push((path, *id, on_disk.to_string_lossy().into_owned()));
        }
    }
    let differs: HashSet<String> = differing(pinned, &to_compare)?.into_iter().collect();
    let as_held: HashSet<&[u8]> = to_compare
        .iter()
        .filter(|(path, ..)| !differs.contains(*path))
        .map(|(path, ..)| path.as_bytes())
        .collect();
    let written = new
        .split_inclusive(|byte| *byte == 0)
        .filter(|entry| !as_held.contains(entry.get(3..entry.len() - 1).unwrap_or_default()));
    Ok(written.flatten().copied().collect())
}

/// Which files do not hold what their id says, each a path with its id and its place on the disk.
fn differing(pinned: &Pinned<'_>, files: &[(&str, &str, String)]) -> Result<Vec<String>, String> {
    if files.is_empty() {
        return Ok(Vec::new());
    }
    let asked: String = files
        .iter()
        .map(|(_, _, on_disk)| format!("{on_disk}\n"))
        .collect();
    let hash = ["hash-object", "--no-filters", "--stdin-paths"];
    let ids = pinned.read_from(&hash, asked.as_bytes())?;
    let ids = String::from_utf8_lossy(&ids);
    let compared = files.iter().zip(ids.lines().chain(std::iter::repeat("")));
    Ok(compared
        .filter(|((_, id, _), now)| id != now)
        .map(|((path, ..), _)| (*path).to_string())
        .collect())
}

/// The files of a check's worktree that are neither as its base holds them nor as Atlas copied them
/// there from `tip`, the fix's commit.
pub(crate) fn changed_by_the_check(
    repo_root: &Path,
    record: &Path,
    worktree: &Path,
    tip: &str,
) -> Result<Vec<String>, String> {
    let Uncommitted { kept, left_out, .. } = uncommitted(repo_root, record, worktree)?;
    let mut changed: Vec<String> = kept.into_iter().chain(left_out).collect();
    if changed.is_empty() {
        return Ok(changed);
    }
    let pinned = Pinned::to_record(repo_root, record, worktree)?;
    let against_the_fix = ["diff", "--name-only", "-z", "--no-renames", tip];
    let mut differs = pinned.git(LocalRun::Read, &against_the_fix)?;
    let new = ["ls-files", "-z", "--others", "--exclude-standard"];
    differs.extend(pinned.git(LocalRun::Read, &new)?);
    let differs: HashSet<&[u8]> = differs.split(|byte| *byte == 0).collect();
    // One that is staged and gone from the disk is in no commit, and compares as gone.
    changed.retain(|path| {
        differs.contains(path.as_bytes()) || fs::symlink_metadata(worktree.join(path)).is_err()
    });
    Ok(changed)
}

/// How many commits the checkouts of `records` stood on that no branch, tag or remote branch
/// holds: only the reflogs of those checkouts name them, which go with them.
pub(crate) fn commits_of_no_branch(repo_root: &Path, records: &[&Path]) -> Result<u32, String> {
    let mut stood_on = BTreeSet::new();
    for record in records {
        // `<before> <after> <who> …`, a line for each move of its HEAD.
        let moves = match fs::read(record.join("logs/HEAD")) {
            Ok(moves) => moves,
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(error) => return Err(format!("worktree-failed:{}", error.kind())),
        };
        for line in String::from_utf8_lossy(&moves).lines() {
            let ids = line.split(' ').take(2);
            let real = ids.filter(|id| id.bytes().any(|digit| digit != b'0'));
            stood_on.extend(real.map(str::to_string));
        }
    }
    if stood_on.is_empty() {
        return Ok(0);
    }
    let ids: String = stood_on.iter().map(|id| format!("{id}\n")).collect();
    let count = [
        "rev-list",
        "--count",
        "--ignore-missing",
        "--not",
        "--branches",
        "--tags",
        "--remotes",
        "--stdin",
    ];
    let printed = run_with(repo_root, &count, ids.as_bytes())?;
    let count = String::from_utf8_lossy(&printed);
    let count = count.trim().parse();
    count.map_err(|_| "worktree-failed:rev-list".to_string())
}
