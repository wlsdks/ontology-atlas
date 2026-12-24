//! One side chosen for a file in conflict, or the file kept or deleted. Git's index takes the choice
//! at once, so it outlives a restart, and an edit it replaces is held first.

use std::path::Path;

use act_door::Turn;
use hardened_git::OperationInProgress;
use serde::Deserialize;

use super::conflicts::{GitConflict, Shape, conflicts};
use super::entries::{Entry, put, when_free};
use super::marks::Sign;
use super::stopped::{Conflict, Stopped, reads_modes};
use super::way_back::{IndexBefore, SetAside, clear_folders};
use super::{FileShown, GitSettleAnswer, words};
use crate::git::discard::left;
use crate::git::document::withheld::is_reached_without_links;
use crate::git::held_files::{bytes_of, readable};
use crate::git::held_text::{Act, Left, Standing, Taking, is_free};
use crate::git::repository_files::{printed, printed_by_write};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Choice {
    Ours,
    Theirs,
    Keep,
    Delete,
}

/// What the choice makes of the file.
enum Then<'a> {
    /// This side stands, on disk and in the index.
    Side(&'a Entry),
    /// The file as it stands on disk goes into the index.
    AsItIs,
    Gone,
}

pub(super) fn settle(
    turn: &Turn,
    repo_root: &Path,
    FileShown { path, stamp }: &FileShown,
    choice: Choice,
    may_replace: bool,
) -> Result<GitSettleAnswer, String> {
    let Some(stopped) = Stopped::read(repo_root)? else {
        return Ok(GitSettleAnswer::Changed);
    };
    // Another act is settled where it is finished, in a terminal.
    let is_merge = stopped.operation == OperationInProgress::Merge;
    let Some(conflict) = stopped.conflicts.get(path).filter(|_| is_merge) else {
        return Ok(GitSettleAnswer::Changed);
    };
    let shown = conflicts(repo_root, &stopped)?;
    let shown = shown.into_iter().find(|it| it.path == *path);
    let Some(shown) = shown.filter(|it| it.stamp == *stamp) else {
        return Ok(GitSettleAnswer::Changed);
    };
    let as_seen = Left::read(repo_root, path);
    let Some(then) = then(conflict, shown.shape, choice, as_seen == Left::Nothing) else {
        return Ok(GitSettleAnswer::Changed);
    };
    let press = Press {
        turn,
        repo_root,
        stopped: &stopped,
        conflict,
        shown: &shown,
        as_seen,
    };
    press.run(&then, may_replace)
}

/// `None` where the file has no such choice.
fn then(conflict: &Conflict, shape: Shape, choice: Choice, is_gone: bool) -> Option<Then<'_>> {
    let (ours, theirs) = (&conflict.sides.ours, &conflict.sides.theirs);
    let is_deleted_once = matches!(shape, Shape::DeletedHere | Shape::DeletedThere);
    match choice {
        Choice::Ours if !is_deleted_once => ours.as_ref().map(Then::Side),
        Choice::Theirs if !is_deleted_once => theirs.as_ref().map(Then::Side),
        Choice::Keep if is_deleted_once && is_gone => {
            ours.as_ref().or(theirs.as_ref()).map(Then::Side)
        }
        Choice::Keep if is_deleted_once => Some(Then::AsItIs),
        Choice::Delete if is_deleted_once => Some(Then::Gone),
        _ => None,
    }
}

struct Press<'a> {
    turn: &'a Turn,
    repo_root: &'a Path,
    stopped: &'a Stopped,
    conflict: &'a Conflict,
    shown: &'a GitConflict,
    as_seen: Left,
}

impl Press<'_> {
    fn run(&self, then: &Then<'_>, may_replace: bool) -> Result<GitSettleAnswer, String> {
        let (repo_root, path) = (self.repo_root, self.shown.path.as_str());
        let entry = match then {
            // A folder that took its place is nobody's choice.
            Then::AsItIs if matches!(self.as_seen, Left::Unknown) => {
                return Ok(GitSettleAnswer::Changed);
            }
            Then::AsItIs => return self.stage_as_it_is(),
            Then::Side(side) if side.is_repository() => {
                // The folder is another repository's, whose files are settled there.
                put(self.turn, repo_root, &[(path, Some(side))])?;
                return Ok(GitSettleAnswer::Settled { put_back: None });
            }
            Then::Side(side) => Some(*side),
            Then::Gone => None,
        };
        let stands = self.as_seen != Left::Nothing;
        if !stands && !is_free(repo_root, path) {
            return Ok(GitSettleAnswer::Changed);
        }
        let mut taking = Taking::begin(Act::Side, repo_root);
        if stands && self.is_an_edit()? {
            let was = Standing::read(repo_root, path);
            let is_held = was.is_some_and(|was| taking.hold(path, was, self.shown.is_withheld));
            if !is_held && !may_replace {
                return Ok(GitSettleAnswer::Asks);
            }
        }
        let known = &self.stopped.index;
        let index = IndexBefore::read(self.turn, repo_root, &self.stopped.git_dir, known)?;
        let Some(mut index) = index else {
            return Ok(GitSettleAnswer::Changed);
        };
        let mut aside = SetAside::of(self.turn, Act::Side);
        if stands && !aside.take(repo_root, path, &self.as_seen)? {
            return Ok(match aside.give_back(repo_root) {
                paths if paths.is_empty() => GitSettleAnswer::Changed,
                paths => GitSettleAnswer::NotBack {
                    paths,
                    reason: String::new(),
                },
            });
        }
        if let Err(error) = write(self.turn, repo_root, path, entry, &mut index) {
            aside.note(repo_root, &[path]);
            let mut paths = index.give_back(known);
            paths.extend(aside.give_back(repo_root));
            if paths.is_empty() {
                return Err(error);
            }
            paths.dedup();
            let reason = words(&error);
            return Ok(GitSettleAnswer::NotBack { paths, reason });
        }
        let put_back = taking.finish(|path| written(repo_root, path, entry));
        aside.throw_away();
        if entry.is_none() {
            clear_folders(repo_root, path);
        }
        Ok(GitSettleAnswer::Settled { put_back })
    }

    /// `git add`, for a file that may be ignored too.
    fn stage_as_it_is(&self) -> Result<GitSettleAnswer, String> {
        let path = self.shown.path.as_str();
        stage(self.turn, self.repo_root, &[path])?;
        Ok(GitSettleAnswer::Settled { put_back: None })
    }

    /// Whether the text on disk is somebody's: neither side's, nor what Git left when it stopped.
    fn is_an_edit(&self) -> Result<bool, String> {
        let (repo_root, path) = (self.repo_root, self.shown.path.as_str());
        let Some(here) = on_disk(repo_root, path)? else {
            return Ok(true);
        };
        // A file with other permissions than Git gave it was edited, where Git reads them here.
        let reads_modes = reads_modes(repo_root)?;
        let has_mode_of = |entry: &Entry| entry.mode == here.mode || !reads_modes;
        let Conflict { sides, left, .. } = self.conflict;
        let mut known = sides.ours.iter().chain(&sides.theirs).chain(left);
        if known.any(|entry| entry.id == here.id && has_mode_of(entry)) {
            return Ok(false);
        }
        let is_like = |left: &&Entry| !here.is_link() && has_mode_of(left);
        let Some(left) = left.as_ref().filter(is_like) else {
            return Ok(true);
        };
        // As a checkout writes it: with the line ends and the filter of this file.
        let path_of = format!("--path={path}");
        let written = printed(
            repo_root,
            &["cat-file", "--filters", &path_of, &left.id],
            b"",
        );
        let text = Standing::read(repo_root, path);
        Ok(match (written, text) {
            (Ok(written), Some(Standing::File { bytes, .. })) => {
                let marks = self.shown.marks;
                !marks.are_all_that_differs(&written, &bytes, |sign, name| {
                    self.is_what_git_calls(sign, name)
                })
            }
            _ => true,
        })
    }

    /// As `git checkout --merge` calls the sides, and beside a merge made again as the merge itself did.
    fn is_what_git_calls(&self, sign: Sign, name: &str) -> bool {
        let again = match sign {
            Sign::Ours => "ours",
            Sign::Common => "base",
            Sign::Theirs => "theirs",
        };
        if name == again {
            return true;
        }
        if !self.conflict.is_left_made_again || sign != Sign::Theirs {
            return false;
        }
        // The branch or the commit that the person named to Git.
        if name.is_empty() || name.chars().any(char::is_control) {
            return false;
        }
        let commit = format!("{name}^{{commit}}");
        let ask = [
            "rev-parse",
            "--verify",
            "--quiet",
            "--end-of-options",
            &commit,
        ];
        let found = printed(self.repo_root, &ask, b"");
        found.is_ok_and(|found| self.stopped.heads == [readable(&found).trim().to_string()])
    }
}

/// The entry that staging the file at `path` would make now, without storing it. `None` when Git
/// cannot tell.
fn on_disk(repo_root: &Path, path: &str) -> Result<Option<Entry>, String> {
    let place = repo_root.join(path);
    if !is_reached_without_links(repo_root, &place) {
        return Ok(None);
    }
    let Ok(found) = std::fs::symlink_metadata(&place) else {
        return Ok(None);
    };
    let (mode, id) = if found.is_symlink() {
        let Ok(target) = std::fs::read_link(&place) else {
            return Ok(None);
        };
        let hash = ["hash-object", "--stdin", "--no-filters"];
        let id = printed(repo_root, &hash, &bytes_of(target.as_os_str()))?;
        ("120000", id)
    } else {
        let mode = if can_run(&found) { "100755" } else { "100644" };
        match printed(repo_root, &["hash-object", "--", path], b"") {
            Ok(id) => (mode, id),
            Err(_) => return Ok(None),
        }
    };
    Ok(Some(Entry {
        mode: mode.to_string(),
        id: readable(&id).trim().to_string(),
    }))
}

#[cfg(unix)]
fn can_run(found: &std::fs::Metadata) -> bool {
    use std::os::unix::fs::PermissionsExt;
    found.permissions().mode() & 0o100 != 0
}

#[cfg(not(unix))]
fn can_run(_found: &std::fs::Metadata) -> bool {
    false
}

/// What stands at `path` when it is `entry`, or nothing where there is none. Any other text there is of
/// somebody who wrote it since.
fn written(repo_root: &Path, path: &str, entry: Option<&Entry>) -> Left {
    if entry.is_some() {
        return left(repo_root, ":0", path);
    }
    let left = Left::read(repo_root, path);
    if left == Left::Nothing {
        left
    } else {
        Left::Unknown
    }
}

/// `entry` in the index and, where nothing stands, on disk.
fn write(
    turn: &Turn,
    repo_root: &Path,
    path: &str,
    entry: Option<&Entry>,
    index: &mut IndexBefore<'_>,
) -> Result<(), String> {
    index.change(&[(path, entry)])?;
    if entry.is_some() {
        write_staged(turn, repo_root, &[path])?;
    }
    Ok(())
}

/// Puts the files of `paths` on disk as the index has them.
pub(super) fn write_staged(turn: &Turn, repo_root: &Path, paths: &[&str]) -> Result<(), String> {
    let restore = [
        "restore",
        "--worktree",
        "--pathspec-from-file=-",
        "--pathspec-file-nul",
    ];
    let names = names(paths);
    when_free(|| printed_by_write(turn, repo_root, &restore, &names)).map(|_| ())
}

/// Stages the files of `paths` as they stand on disk, an ignored one too.
pub(super) fn stage(turn: &Turn, repo_root: &Path, paths: &[&str]) -> Result<(), String> {
    let add = ["update-index", "--add", "--replace", "-z", "--stdin"];
    let names = names(paths);
    when_free(|| printed_by_write(turn, repo_root, &add, &names)).map(|_| ())
}

fn names(paths: &[&str]) -> Vec<u8> {
    let each = paths.iter();
    each.flat_map(|path| [path.as_bytes(), b"\0"].concat())
        .collect()
}
