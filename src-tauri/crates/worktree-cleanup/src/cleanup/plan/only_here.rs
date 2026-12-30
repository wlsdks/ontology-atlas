//! What stands in one worktree and nowhere else: a file Git ignores, or a commit that no branch has any
//! more.

use std::collections::HashSet;
use std::fs::{self, File, Metadata};
use std::io::{self, BufRead, BufReader};
use std::path::{Path, PathBuf};

use super::staying::{MOST_BYTES, MOST_FILES};
use super::{
    Census, Item, WorktreeTarget, is_made_again, is_made_folder, is_proven_made, names_a_secret,
    read,
};
use agents_at_work::worktrees_listed::is_plain_ref_name;
use confined_files::verbatim::canonicalize;

const BYTES_COMPARED: u64 = 512 * 1024 * 1024;
/// They go to Git as arguments.
const COMMITS_ASKED: usize = 2_000;
const BLOCK: usize = 256 * 1024;
const OF_THE_FINDER: &str = ".DS_Store";

/// Folders that tools fill and name for themselves, and that hold no mark of a cache.
const OF_TOOLS: [&str; 7] = [
    ".gradle",
    ".next",
    ".nuxt",
    ".parcel-cache",
    ".svelte-kit",
    ".turbo",
    "__pycache__",
];

/// By its name, or as Cargo's `target` before the first build here, where the main checkout's is one.
fn is_made_by_a_tool(main: &Path, worktree: &Path, place: &Path) -> bool {
    OF_TOOLS.iter().any(|name| place.ends_with(name))
        || (is_made_folder(&worktree.join(place)) && is_proven_made(&main.join(place)))
}

pub(super) enum NotCompared {
    /// Its name says so, and it is not opened.
    Secret(String),
    /// More than is compared and held, or one that could not be read.
    Unread,
}

impl From<io::Error> for NotCompared {
    fn from(_: io::Error) -> Self {
        Self::Unread
    }
}

/// The files below `ignored` that the main checkout does not hold with the same bytes. What a build makes
/// again is passed over, and one whose name says a secret is never opened.
pub(super) fn files_only_here(
    main: &Path,
    worktree: &Path,
    ignored: &[String],
) -> Result<Vec<String>, NotCompared> {
    let main = canonicalize(main)?;
    let mut only_here = Vec::new();
    let (mut files, mut bytes, mut held_bytes) = (0, 0, 0);
    let mut places: Vec<PathBuf> = ignored.iter().map(PathBuf::from).collect();
    while let Some(place) = places.pop() {
        if place.ends_with(OF_THE_FINDER)
            || is_made_again(worktree, &place)
            || is_made_by_a_tool(&main, worktree, &place)
        {
            continue;
        }
        let here = worktree.join(&place);
        let found = fs::symlink_metadata(&here)?;
        if found.is_dir() {
            for inside in fs::read_dir(&here)? {
                places.push(place.join(inside?.file_name()));
            }
            continue;
        }
        if names_a_secret(&place) {
            return Err(NotCompared::Secret(place.to_string_lossy().into_owned()));
        }
        let there = alike_in(&main, &place, &found);
        files += 1;
        bytes += there.as_ref().map_or(0, |_| found.len());
        if bytes > BYTES_COMPARED {
            return Err(NotCompared::Unread);
        }
        let is_there = match there {
            None => false,
            Some(there) if found.is_symlink() => fs::read_link(&here)? == fs::read_link(there)?,
            Some(there) => holds_the_same(&here, &there)?,
        };
        if !is_there {
            held_bytes += found.len();
            only_here.push(place.to_str().ok_or(NotCompared::Unread)?.to_string());
        }
        if files > MOST_FILES || held_bytes > MOST_BYTES {
            return Err(NotCompared::Unread);
        }
    }
    only_here.sort();
    Ok(only_here)
}

/// What stands at `place` in the main checkout, of the same kind and length. Through a link above it, it
/// may be this very file.
fn alike_in(main: &Path, place: &Path, found: &Metadata) -> Option<PathBuf> {
    let folder = main.join(place.parent()?);
    if canonicalize(&folder).ok()? != folder {
        return None;
    }
    let there = main.join(place);
    let other = fs::symlink_metadata(&there).ok()?;
    let are_links = found.is_symlink() && other.is_symlink();
    let are_files = found.is_file() && other.is_file() && found.len() == other.len();
    (are_links || are_files).then_some(there)
}

/// Of two files of one length.
fn holds_the_same(here: &Path, there: &Path) -> io::Result<bool> {
    let (mut here, mut there) = (
        BufReader::with_capacity(BLOCK, File::open(here)?),
        BufReader::with_capacity(BLOCK, File::open(there)?),
    );
    loop {
        let (mine, theirs) = (here.fill_buf()?, there.fill_buf()?);
        let shared = mine.len().min(theirs.len());
        if shared == 0 {
            return Ok(mine.is_empty() && theirs.is_empty());
        }
        if mine.get(..shared) != theirs.get(..shared) {
            return Ok(false);
        }
        here.consume(shared);
        there.consume(shared);
    }
}

/// Whether a commit once stood here, by the log of the worktree's head or its branch, that no branch
/// or tag has now: the log goes with the folder. One that cannot be told counts.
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
    asked.extend([
        "--not",
        &census.base_sha,
        "--branches",
        "--remotes",
        "--tags",
    ]);
    read(&census.main, &asked).is_none_or(|found| !found.trim().is_empty())
}
