//! The workarounds lens (`docs/specs/2026-12-19-weeds-lens.md`): the count of the checked-out
//! working tree and its last 12 weeks, and the fix loop, where an agent fixes a place's cause in a
//! worktree of its own and a second conversation checks the fix.
//!
//! The rules are `workaround-count`'s; this crate reads the repository, keeps what lives while the
//! app runs, and answers the page. Each command runs on the blocking pool and fails with a coded
//! string (`already-running`, `no-repository`, `git-identity-missing`, `worktree-failed:<reason>` or
//! `worktree-gone`). A fix is deleted by the act `fix_worktree_delete`, and every other command that
//! changes the repository takes its turn.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test makes its repository with the plain Git"
    )
)]

#[cfg(test)]
use ::test_folder;
#[cfg(test)]
use test_git_settings as _;

mod briefs;
pub mod commands;
pub mod count;
pub mod fix_check;
pub mod fix_folders;
mod fix_start;
pub mod fix_worktree;
mod history;
pub mod operations;

pub use briefs::CommandsHere;
#[cfg(any(test, feature = "test-hooks"))]
pub use fix_start::pressed_in;

use std::path::Path;

use act_door::{Claim, Turn, Turns};
use atlas_contract::FailureCode;
use git_calls::running::{Doing, Part, Running};

fn turn_in(turns: &Turns, repo_root: &Path) -> Result<Turn, String> {
    turns
        .wait([Claim::repository(repo_root)])
        .map_err(|refused| refused.code().to_string())
}

/// [`turn_in`] for a press whose page says what it waits for.
fn turn_told(turns: &Turns, repo_root: &Path) -> Result<(Running, Turn), String> {
    let running = Running::start(Doing::Fix, Part::Work, repo_root.to_path_buf());
    let turn = turn_in(turns, repo_root)?;
    running.has_its_turn();
    Ok((running, turn))
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::*;
    use git_calls::running::wait_around;

    #[test]
    fn a_fix_that_waits_is_told_to_its_page() {
        let folder = tempfile::tempdir().unwrap();
        let turns = Turns::shared_with_nobody();
        let held = turns.wait([Claim::repository(folder.path())]).unwrap();
        let told = || serde_json::to_value(wait_around(folder.path())).unwrap();
        std::thread::scope(|scope| {
            let fix = scope.spawn(|| turn_told(&turns, folder.path()).map(drop));
            let until = Instant::now() + Duration::from_secs(20);
            while told()["waiting"][0]["doing"] != "fix" {
                assert!(Instant::now() < until, "nobody was told: {}", told());
                std::thread::yield_now();
            }
            drop(held);
            assert_eq!(fix.join().unwrap(), Ok(()));
        });
        assert_eq!(told()["waiting"], serde_json::json!([]));
    }
}
