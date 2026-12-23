//! Every changed file of the repository, whatever folder is open: how Git names it, a stamp of what
//! stands on disk, and why Git or Atlas cannot write it as one file.
//!
//! This is the one home of that reason. What lists the files draws it, and whatever commits,
//! discards or settles one asks here again before it starts, with the stamp it was given.

use std::collections::BTreeSet;
use std::path::Path;

use hardened_git::GitOutput;

use super::runner::{LocalRun, run_git_with_input, run_local_with_input};
use crate::coded_error::coded;

mod attributes;
mod differences;
mod kept_counts;
mod listing;
mod on_disk;
mod refusals;
#[cfg(test)]
pub(in crate::git) mod test_support;
#[cfg(test)]
mod tests;

pub(super) use differences::Difference;
pub(super) use listing::{ChangedFile, How, Listing, Mode, Staged};
pub(super) use on_disk::{LARGEST_READ, OnDisk, Seen, look_at};
pub(super) use refusals::{Judged, NoTick, is_stored_by_git, judge};

/// Files named in one run, so a command line stays under Windows's 32,767 characters.
const LONGEST_COMMAND_LINE: usize = 16 * 1024;
/// Threads that read files or wait for a Git at one time.
const AT_ONE_TIME: usize = 8;

/// Before a command that names a file. With the setting on, Git on a Mac composes the letters of its
/// arguments, and then finds no name that a commit or the index has with its letters apart. It
/// leaves the names on its input alone.
pub(super) const AS_SPELLED: [&str; 2] = ["-c", "core.precomposeUnicode=false"];

/// What Git printed for a local read; a run that failed is an error, never an empty answer.
pub(super) fn printed(repo_root: &Path, args: &[&str], stdin: &[u8]) -> Result<Vec<u8>, String> {
    said(run_git_with_input(repo_root, args, stdin)?)
}

/// [`printed`] of a run that changes something.
pub(super) fn printed_by_write(
    repo_root: &Path,
    args: &[&str],
    stdin: &[u8],
) -> Result<Vec<u8>, String> {
    said(run_local_with_input(
        repo_root,
        LocalRun::Write,
        args,
        stdin,
    )?)
}

fn said(output: GitOutput) -> Result<Vec<u8>, String> {
    if output.success() {
        return Ok(output.stdout);
    }
    let said = String::from_utf8_lossy(&output.stderr).into_owned();
    let first = said.lines().find(|line| !line.trim().is_empty());
    Err(coded("git-command-failed", first.unwrap_or_default()))
}

/// `names` as Git reads them from its input.
fn ended_by_nul<'a>(names: impl Iterator<Item = &'a str>) -> Vec<u8> {
    names
        .flat_map(|name| name.bytes().chain(std::iter::once(0)))
        .collect()
}

/// The NUL-ended names of an answer.
fn names_of(answer: &[u8]) -> BTreeSet<String> {
    let names = answer.split(|byte| *byte == 0);
    names
        .filter(|name| !name.is_empty())
        .map(super::held_files::readable)
        .collect()
}

/// `read` of each item in its order, [`AT_ONE_TIME`] at a time.
pub(super) fn side_by_side<T: Sync, R: Send>(
    items: &[T],
    read: impl Fn(&T) -> R + Sync,
) -> Result<Vec<R>, String> {
    let read = &read;
    let share = items.len().div_ceil(AT_ONE_TIME).max(1);
    std::thread::scope(|scope| {
        let readers: Vec<_> = items
            .chunks(share)
            .map(|items| scope.spawn(move || items.iter().map(read).collect::<Vec<R>>()))
            .collect();
        let mut answers = Vec::with_capacity(items.len());
        for reader in readers {
            answers.extend(joined(reader)?);
        }
        Ok(answers)
    })
}

/// What a scoped thread answered.
pub(super) fn joined<T>(reader: std::thread::ScopedJoinHandle<'_, T>) -> Result<T, String> {
    reader
        .join()
        .map_err(|_| coded("git-command-failed", "a reader stopped"))
}
