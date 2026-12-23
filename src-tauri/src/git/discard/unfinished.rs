//! A file that stood aside when Atlas ended in the middle of an act. Nothing of it is lost, and
//! Git's list does not name it, so the next question, press or list of held texts takes it up.

use std::path::Path;

use hardened_git::OperationInProgress;

use super::last_commit::{clear, left};
use crate::git::document::withheld::{GuardedChange, is_secret_name};
use crate::git::held_text::{Act, Aside, Left, OnlyAct, Standing, Taking, is_free};
use crate::git::repo::unfinished;

/// As [`take_up_unfinished`], unless an act runs in the repository: its commit's hooks can last for
/// minutes, and the next question finds what is left of an earlier one just as well.
pub(in super::super) fn take_up_when_idle(repo_root: &Path) {
    if let Some(only_act) = OnlyAct::now(repo_root) {
        take_up_unfinished(repo_root, &only_act);
    }
}

/// Where nothing stands at its place, the act had not come to its end: the file goes back, and is
/// among the changed files again. So it does over what an abort wrote, while the merge stands. Else
/// the act was done, and its text is held as it would have been. With no room for it the file stays
/// aside.
pub(in super::super) fn take_up_unfinished(repo_root: &Path, _only_act: &OnlyAct) {
    for aside in Aside::unfinished(repo_root) {
        let was_at = aside.was_at().to_string();
        if aside.act() == Act::Abort {
            match unfinished(repo_root) {
                Ok(Some(OperationInProgress::Merge)) => {
                    clear(repo_root, ":0", &was_at);
                    clear(repo_root, "HEAD", &was_at);
                }
                Ok(_) => {}
                // Whether the abort was done decides whose text stands there, so it waits.
                Err(error) => {
                    log::warn!("git: a file stays aside: {error}");
                    continue;
                }
            }
        }
        if is_free(repo_root, &was_at) {
            if let Err(error) = aside.give_back() {
                log::warn!("git: a file stays aside: {error}");
            }
            continue;
        }
        let kept = aside.standing();
        if kept.is_still(&Left::read(repo_root, &was_at)) {
            aside.throw_away();
            continue;
        }
        let mut taking = Taking::begin(aside.act(), repo_root);
        let is_held = Standing::read(aside.top(), &was_at)
            .is_some_and(|was| taking.hold(&was_at, was, is_withheld(repo_root, &was_at)));
        if !is_held {
            log::warn!("git: a file stays aside: there is no room to hold it");
            continue;
        }
        // What the act had written there; Git's index has a side that was chosen.
        let written = match aside.act() {
            Act::Discard | Act::Abort => "HEAD",
            Act::Side => ":0",
        };
        taking.finish_at(aside.taken_at(), |path| left(repo_root, written, path));
        aside.throw_away();
    }
}

fn is_withheld(repo_root: &Path, path: &str) -> bool {
    is_secret_name(path)
        || GuardedChange::uncommitted(repo_root, repo_root, ".")
            .map_or(true, |guard| guard.would_print(path))
}
