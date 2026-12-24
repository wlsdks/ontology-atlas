//! A file that stood aside when Atlas ended in the middle of an act. Nothing of it is lost, and
//! Git's list does not name it, so the next question, press or list of held texts takes it up.

use std::path::Path;

use hardened_git::OperationInProgress;

use super::last_commit::{clear, left, unstage};
use crate::git::document::withheld::{GuardedChange, is_secret_name};
use crate::git::held_text::{Act, Aside, Left, OnlyAct, Standing, Taking, is_free};
use crate::git::repo::unfinished;
use crate::git::repository_files::{AS_SPELLED, printed};

/// As [`take_up_unfinished`], unless an act runs in the repository: its commit's hooks can last for
/// minutes, and the next question finds what is left of an earlier one just as well.
pub(in super::super) fn take_up_when_idle(repo_root: &Path) {
    if let Some(only_act) = OnlyAct::now(repo_root) {
        take_up_unfinished(repo_root, &only_act);
    }
}

/// Takes up each file that an act left aside.
pub(in super::super) fn take_up_unfinished(repo_root: &Path, _only_act: &OnlyAct) {
    for aside in Aside::unfinished(repo_root) {
        if let Err(why) = take_up(repo_root, aside) {
            log::warn!("git: a file stays aside: {why}");
        }
    }
}

/// Where nothing stands at its place, the act had not come to its end: the file goes back, and is
/// among the changed files again. So it does over what an abort wrote, while the merge stands. Else
/// the act was done, and its text is held as it would have been. The error says why it stays aside.
fn take_up(repo_root: &Path, aside: Aside) -> Result<(), String> {
    let was_at = aside.was_at().to_string();
    // Whether an abort was done decides whose text stands there, so without an answer it waits.
    if aside.act() == Act::Abort && unfinished(repo_root)? == Some(OperationInProgress::Merge) {
        clear(repo_root, ":0", &was_at);
        clear(repo_root, "HEAD", &was_at);
    }
    if is_free(repo_root, &was_at) {
        return aside.give_back();
    }
    if aside.standing().is_still(&Left::read(repo_root, &was_at)) {
        aside.throw_away();
        return Ok(());
    }
    let mut taking = Taking::begin(aside.act(), repo_root);
    let is_held = Standing::read(aside.top(), &was_at)
        .is_some_and(|was| taking.hold(&was_at, was, is_withheld(repo_root, &was_at)));
    if !is_held {
        return Err("there is no room to hold it".into());
    }
    let written = match aside.act() {
        Act::Discard | Act::Restore => aside.written(),
        Act::Abort => left(repo_root, "HEAD", &was_at),
        // Git's index has the side that was chosen.
        Act::Side => left(repo_root, ":0", &was_at),
    };
    // The act's last step, unless the file is somebody's by now, with what they staged of it.
    if matches!(aside.act(), Act::Discard | Act::Restore)
        && written.is_still(&Left::read(repo_root, &was_at))
        && unstage_what_was(repo_root, &was_at)?
    {
        taking.note_unstaged();
    }
    taking.finish_at(aside.taken_at(), |_| written.clone());
    aside.throw_away();
    Ok(())
}

/// Whether anything of the file was staged.
fn unstage_what_was(repo_root: &Path, path: &str) -> Result<bool, String> {
    let ask = ["diff", "--cached", "--name-only", "-z", "--", path];
    let staged = printed(repo_root, &[&AS_SPELLED[..], &ask].concat(), b"")?;
    if staged.is_empty() {
        return Ok(false);
    }
    unstage(repo_root, Some("HEAD"), &[path])?;
    Ok(true)
}

fn is_withheld(repo_root: &Path, path: &str) -> bool {
    is_secret_name(path)
        || GuardedChange::uncommitted(repo_root, repo_root, ".")
            .map_or(true, |guard| guard.would_print(path))
}
