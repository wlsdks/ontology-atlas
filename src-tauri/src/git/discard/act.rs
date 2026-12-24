//! The press. Each way out before the end leaves the file, the index and the Trash as they were.

use std::path::Path;

use act_door::Turn;

use super::case::{Goes, Open, Replaced};
use super::last_commit::{index_lock, take_away, unstage, write};
use super::{GitDiscardAnswer, note_trashed};
use crate::app_shell::trash::Trash;
use crate::coded_error::coded;
use crate::git::held_text::{
    Act, Aside, Left, Standing, Taking, is_free, move_exclusively, on_another_disk,
};
use crate::git::repository_files::{Staged, look_at};

pub(super) fn discard(
    turn: &Turn,
    repo_root: &Path,
    open: Open,
    trash: &dyn Trash,
) -> Result<GitDiscardAnswer, String> {
    if open.goes != Goes::LastCommit && !trash.is_here() {
        return Ok(GitDiscardAnswer::Unsupported);
    }
    // Before anything changes: the lock can stand for as long as another commit's hook runs.
    if let Some(lock) = index_lock(repo_root)? {
        return Ok(GitDiscardAnswer::Locked {
            file: lock.to_string_lossy().into_owned(),
        });
    }
    match (open.goes, open.head.clone()) {
        (Goes::Trash, _) => Ok(to_trash(turn, repo_root, &open, trash)),
        (Goes::Both, Some(head)) => rename(turn, repo_root, &head, &open, trash),
        (Goes::LastCommit, Some(head)) => last_commit(turn, repo_root, &head, &open, trash),
        (_, None) => Ok(GitDiscardAnswer::Changed),
    }
}

fn done(put_back: Option<u32>, trashed: Option<u32>) -> GitDiscardAnswer {
    GitDiscardAnswer::Done {
        put_back,
        trashed,
        still_staged: Vec::new(),
    }
}

/// Whatever stands there when the Trash takes it can be taken out again, so a last write to the file
/// is no loss.
fn to_trash(turn: &Turn, repo_root: &Path, open: &Open, trash: &dyn Trash) -> GitDiscardAnswer {
    let place = match trash.take(&repo_root.join(&open.file.path)) {
        Ok(place) => place.map(note_trashed),
        Err(reason) => return GitDiscardAnswer::TrashFailed { reason },
    };
    let names = [open.file.path.as_str()];
    let is_left =
        open.is_in_index && unstage(turn, repo_root, open.head.as_deref(), &names).is_err();
    in_trash(place, is_left, &names)
}

fn in_trash(place: Option<u32>, is_left_in_index: bool, names: &[&str]) -> GitDiscardAnswer {
    let names = names.iter().map(|name| (*name).to_string());
    GitDiscardAnswer::Done {
        put_back: None,
        trashed: place,
        still_staged: names.filter(|_| is_left_in_index).collect(),
    }
}

/// The old name first, since taking it away again needs nobody's leave.
fn rename(
    turn: &Turn,
    repo_root: &Path,
    head: &str,
    open: &Open,
    trash: &dyn Trash,
) -> Result<GitDiscardAnswer, String> {
    let old = open.file.committed_path();
    if !is_free(repo_root, old) {
        return Ok(GitDiscardAnswer::Changed);
    }
    let written = write(turn, repo_root, head, old, None)?;
    let place = match trash.take(&repo_root.join(&open.file.path)) {
        Ok(place) => place.map(note_trashed),
        Err(reason) => {
            take_away(turn, repo_root, old, &written);
            return Ok(GitDiscardAnswer::TrashFailed { reason });
        }
    };
    let names = [open.file.path.as_str(), old];
    let is_left = unstage(turn, repo_root, Some(head), &names).is_err();
    Ok(in_trash(place, is_left, &names))
}

fn last_commit(
    turn: &Turn,
    repo_root: &Path,
    head: &str,
    open: &Open,
    trash: &dyn Trash,
) -> Result<GitDiscardAnswer, String> {
    if open.replaced == Some(Replaced::Trashed) {
        return last_commit_over_trashed(turn, repo_root, head, open, trash);
    }
    let path = open.file.path.as_str();
    let aside = if open.is_on_disk {
        Some(Aside::take(turn, repo_root, path, Act::Discard).map_err(not_done)?)
    } else {
        None
    };
    let mut taking = Taking::begin(Act::Discard, repo_root);
    let is_as_asked = match &aside {
        // Only now can nobody write it any more, so only now is it the text that was asked about.
        Some(aside) => {
            is_the_one_asked(open, aside)
                && (!open.is_held()
                    || Standing::read(aside.top(), path)
                        .is_some_and(|was| taking.hold(path, was, open.is_withheld)))
        }
        None => !open.is_held() || taking.hold(path, Standing::Nothing, open.is_withheld),
    };
    if !is_as_asked || !is_free(repo_root, path) {
        if let Some(aside) = aside {
            aside.give_back()?;
        }
        return Ok(GitDiscardAnswer::Changed);
    }
    let written = match replace(turn, repo_root, head, open, aside.as_ref()) {
        Ok(written) => written,
        Err(error) => {
            if let Some(aside) = aside {
                aside.give_back()?;
            }
            return Err(error);
        }
    };
    if open.file.staged != Staged::Nothing {
        taking.note_unstaged();
    }
    let number = taking.finish(|_| written.clone());
    if let Some(aside) = aside {
        aside.throw_away();
    }
    Ok(done(number, None))
}

fn is_the_one_asked(open: &Open, aside: &Aside) -> bool {
    look_at(aside.top(), &open.file, 0).stamp == open.stamp
}

/// The last commit's version on disk and in the index, or neither.
fn replace(
    turn: &Turn,
    repo_root: &Path,
    head: &str,
    open: &Open,
    aside: Option<&Aside>,
) -> Result<Left, String> {
    let path = open.file.path.as_str();
    let written = write(turn, repo_root, head, path, aside)?;
    if open.file.staged != Staged::Nothing {
        unstage(turn, repo_root, Some(head), &[path])
            .inspect_err(|_| take_away(turn, repo_root, path, &written))?;
    }
    Ok(written)
}

fn last_commit_over_trashed(
    turn: &Turn,
    repo_root: &Path,
    head: &str,
    open: &Open,
    trash: &dyn Trash,
) -> Result<GitDiscardAnswer, String> {
    let place = repo_root.join(&open.file.path);
    let trashed = match trash.take(&place) {
        Ok(trashed) => trashed,
        Err(reason) => return Ok(GitDiscardAnswer::TrashFailed { reason }),
    };
    if let Err(error) = replace(turn, repo_root, head, open, None) {
        // The Trash may refuse to give it up, or not tell its place, and then the person is told
        // where it is.
        let is_back = trashed.is_some_and(|trashed| move_exclusively(&trashed, &place).is_ok());
        return Err(if is_back {
            error
        } else {
            coded("git-discard-in-trash", &open.file.path)
        });
    }
    Ok(done(None, trashed.map(note_trashed)))
}

fn not_done(error: std::io::Error) -> String {
    on_another_disk(&error).unwrap_or_else(|| coded("git-discard-failed", error))
}
