//! The ignored files that a removed worktree alone had stay in Git for a while, so that one missed after
//! Atlas was closed can still be taken out with Git.

use std::path::Path;

use act_door::Turn;
use agents_at_work::running::{HeldAt, HoldsFiles};
use git_calls::runner::lone_local_git_read;

/// The app holds them under this name.
const NAMES: &str = "refs/atlas/tidied/cleanup";
const KEPT_FOR_DAYS: u64 = 30;
const SECONDS_OF_A_DAY: u64 = 24 * 60 * 60;

pub(super) fn let_go_of_old(holds: &HoldsFiles, turn: &Turn, root: &Path, now_seconds: u64) {
    let format = "--format=%(refname) %(objectname) %(committerdate:unix)";
    let Ok(held) = lone_local_git_read(root, &["for-each-ref", format, NAMES]) else {
        return;
    };
    let kept_since = now_seconds.saturating_sub(KEPT_FOR_DAYS * SECONDS_OF_A_DAY);
    for line in held.lines() {
        if let [name, commit, at] = line.split(' ').collect::<Vec<_>>()[..]
            && at.parse().is_ok_and(|at: u64| at < kept_since)
        {
            let (name, commit) = (name.to_string(), commit.to_string());
            (holds.let_go)(turn, root, &HeldAt { name, commit });
        }
    }
}
