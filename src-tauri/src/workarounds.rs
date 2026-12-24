//! The workarounds lens (`docs/specs/2026-12-19-weeds-lens.md`): the count of the checked-out
//! working tree and its last 12 weeks, and the fix loop, where an agent fixes a place's cause in a
//! worktree of its own and a second conversation checks the fix.
//!
//! The rules are `workaround-count`'s; this module reads the repository, keeps what lives while the
//! app runs, and answers the page. Each command runs on the blocking pool and fails with a coded
//! string (`already-running`, `no-repository`, `git-identity-missing`, `worktree-failed:<reason>` or
//! `worktree-gone`). A fix is deleted by the act `fix_worktree_delete`, and every other command that
//! changes the repository takes its turn.

pub(crate) mod briefs;
pub(crate) mod count;
pub(crate) mod fix_check;
mod fix_start;
pub(crate) mod fix_worktree;
pub(crate) mod history;
pub(crate) mod operations;

use std::path::Path;

use act_door::{Claim, Turn, Turns};
use atlas_contract::FailureCode;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};
use workaround_count::{
    CheckPrepared, FixRecord, FixStarted, FixVerdict, WorkaroundProgress, WorkaroundReport,
};

use crate::blocking::run_blocking;
use crate::git::{Doing, Part, Running};
use count::CountCache;
use fix_check::FixVerdicts;
use fix_start::Starter;
use fix_worktree::FixStarts;

/// Counts the repository that holds `vault_root`: the working tree first, sent on `on_progress`,
/// then one week at a time; the answer is the whole report.
#[tauri::command]
pub(crate) async fn workarounds_read(
    app: AppHandle,
    vault_root: String,
    on_progress: Channel<WorkaroundProgress>,
) -> Result<WorkaroundReport, String> {
    run_blocking(move || {
        count::read(&app, &vault_root, &|progress| {
            // A page that has gone has no use for the rest.
            let _ = on_progress.send(progress);
        })
    })
    .await
}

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

/// Makes a worktree and an `atlas/fix-` branch from the checked-out commit for one place's shape, and
/// answers the words its agent begins with. `nothing-to-fix` where that commit holds none.
#[tauri::command]
pub(crate) async fn workarounds_fix_start(
    app: AppHandle,
    vault_root: String,
    place_id: String,
    shape: String,
) -> Result<FixStarted, String> {
    run_blocking(move || {
        let starter = Starter {
            turns: Turns::of_the_app(),
            starts: app.state::<FixStarts>().inner(),
            verdicts: app.state::<FixVerdicts>().inner(),
            counted: app.state::<CountCache>().inner(),
            fixes_root: fix_worktree::fixes_root(&app)?,
        };
        starter.start(&vault_root, &place_id, &shape)
    })
    .await
}

/// The fixes Atlas started in the repository that holds `vault_root`, read from Git.
#[tauri::command]
pub(crate) async fn workarounds_fix_list(
    app: AppHandle,
    vault_root: String,
) -> Result<Vec<FixRecord>, String> {
    run_blocking(move || {
        let repo_root = fix_worktree::repository_of_vault(&vault_root)?;
        if fix_worktree::has_litter(&app, &repo_root)?
            && let Ok(turn) = Turns::of_the_app().now([Claim::repository(&repo_root)])
        {
            fix_worktree::clear_litter(&app, &turn, &repo_root)?;
        }
        fix_worktree::list(&app, &vault_root)
    })
    .await
}

/// Readies the checking conversation's ground: a worktree of the base commit holding the fix's
/// checks.
#[tauri::command]
pub(crate) async fn workarounds_fix_check_prepare(
    app: AppHandle,
    fix_id: String,
) -> Result<CheckPrepared, String> {
    run_blocking(move || {
        let repo_root = app.state::<FixStarts>().known_repository_of(&fix_id)?;
        let turn = turn_in(&Turns::of_the_app(), &repo_root)?;
        fix_check::prepare(&app, &turn, &fix_id)
    })
    .await
}

/// Recounts the fix and judges it with the checking conversation's result line, null when the
/// conversation gave none.
#[tauri::command]
pub(crate) async fn workarounds_fix_judge(
    app: AppHandle,
    fix_id: String,
    check_line: Option<String>,
) -> Result<FixVerdict, String> {
    run_blocking(move || {
        let repo_root = app.state::<FixStarts>().known_repository_of(&fix_id)?;
        // What the check found is told whoever else changes the repository now.
        let verdict = fix_check::judge(&app, &fix_id, check_line.as_deref())?;
        if let Ok(turn) = Turns::of_the_app().now([Claim::repository(&repo_root)]) {
            fix_check::drop_base(&app, &turn, &fix_id);
        }
        Ok(verdict)
    })
    .await
}

/// The first message of a conversation that writes concepts for a folder no concept covers.
#[tauri::command]
pub(crate) async fn workarounds_map_folder_brief(
    app: AppHandle,
    vault_root: String,
    folder: String,
) -> Result<String, String> {
    run_blocking(move || briefs::map_folder(&app, &vault_root, &folder)).await
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::*;
    use crate::git::wait_around;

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
