//! What stands in one worktree and nowhere else. One without work of its own may hold a person's only
//! copy of something in the files Git ignores, or in commits that no branch has any more.

use std::collections::HashSet;
use std::fs::{self, File, Metadata};
use std::io::{self, BufReader, Read};
use std::path::{Path, PathBuf};

use super::{Census, Item, WorktreeTarget, is_made_again, read};
use agents_at_work::worktrees_listed::is_plain_ref_name;

const FILES_COMPARED: usize = 20_000;
/// They go to Git as arguments.
const COMMITS_ASKED: usize = 2_000;
const OF_THE_FINDER: &str = ".DS_Store";

/// More than is compared, or one that could not be read.
pub(super) struct NotCompared;

/// The files below `ignored` that the main checkout does not hold with the same bytes. What a build makes
/// again is passed over.
pub(super) fn files_only_here(
    main: &Path,
    worktree: &Path,
    ignored: &[String],
) -> Result<Vec<String>, NotCompared> {
    let mut only_here = Vec::new();
    let mut compared = 0;
    let mut places: Vec<PathBuf> = ignored.iter().map(PathBuf::from).collect();
    while let Some(place) = places.pop() {
        if place.ends_with(OF_THE_FINDER) || is_made_again(worktree, &place) {
            continue;
        }
        let here = worktree.join(&place);
        let found = fs::symlink_metadata(&here).map_err(|_| NotCompared)?;
        if found.is_dir() {
            for inside in fs::read_dir(&here).map_err(|_| NotCompared)? {
                places.push(place.join(inside.map_err(|_| NotCompared)?.file_name()));
            }
            continue;
        }
        compared += 1;
        if compared > FILES_COMPARED {
            return Err(NotCompared);
        }
        if !is_same_file(&here, &found, &main.join(&place)).map_err(|_| NotCompared)? {
            only_here.push(place.to_string_lossy().into_owned());
        }
    }
    Ok(only_here)
}

fn is_same_file(here: &Path, found: &Metadata, there: &Path) -> io::Result<bool> {
    let Ok(other) = fs::symlink_metadata(there) else {
        return Ok(false);
    };
    if found.is_symlink() && other.is_symlink() {
        return Ok(fs::read_link(here)? == fs::read_link(there)?);
    }
    if !found.is_file() || !other.is_file() || found.len() != other.len() {
        return Ok(false);
    }
    let mut mine = BufReader::new(File::open(here)?).bytes();
    let mut theirs = BufReader::new(File::open(there)?).bytes();
    loop {
        match (mine.next().transpose()?, theirs.next().transpose()?) {
            (None, None) => return Ok(true),
            (one, other) if one != other => return Ok(false),
            _ => {}
        }
    }
}

/// Whether a commit once stood here, by the log of the worktree's head or its branch, that no branch has
/// now: the log goes with the folder. One that cannot be told counts.
pub(super) fn has_commits_only_here(census: &Census, item: &Item, target: &WorktreeTarget) -> bool {
    let logs = census.common_dir.join("logs").join("refs").join("heads");
    let of_branch = match &item.branch {
        Some(branch) if !is_plain_ref_name(branch) => return true,
        branch => branch.as_ref().map(|branch| logs.join(branch)),
    };
    let mut stood = HashSet::new();
    for log in [Some(target.git_dir.join("logs").join("HEAD")), of_branch]
        .into_iter()
        .flatten()
    {
        let Ok(log) = fs::read(&log) else {
            return true;
        };
        for line in String::from_utf8_lossy(&log).lines() {
            let commits = line.split_whitespace().take(2).map(str::to_string);
            stood.extend(commits.filter(|commit| commit.bytes().any(|digit| digit != b'0')));
        }
    }
    if stood.len() > COMMITS_ASKED {
        return true;
    }
    let mut asked = vec!["rev-list", "--max-count=1"];
    asked.extend(stood.iter().map(String::as_str));
    asked.extend(["--not", &census.base_sha, "--branches", "--remotes"]);
    read(&census.main, &asked).is_none_or(|found| !found.trim().is_empty())
}
