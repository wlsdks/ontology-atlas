//! What the page asks by `invoke`.

use act_door::{Claim, Turns};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};
use workaround_count::{
    CheckPrepared, FixRecord, FixStarted, FixVerdict, WorkaroundProgress, WorkaroundReport,
};

use crate::count::{self, CountCache};
use crate::fix_check::{self, FixVerdicts};
use crate::fix_start::Starter;
use crate::fix_worktree::{self, FixStarts};
use crate::{briefs, turn_in};

/// On the blocking pool of the runtime every command runs on.
async fn run_blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let runtime = tauri::async_runtime::handle().inner().clone();
    actor_kit::blocking::run_blocking(runtime, work).await
}

/// Counts the repository that holds `vault_root`: the working tree first, sent on `on_progress`,
/// then one week at a time; the answer is the whole report.
#[tauri::command]
pub async fn workarounds_read(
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

/// Makes a worktree and an `atlas/fix-` branch from the checked-out commit for one place's shape, and
/// answers the words its agent begins with. `nothing-to-fix` where that commit holds none.
#[tauri::command]
pub async fn workarounds_fix_start(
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
pub async fn workarounds_fix_list(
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
pub async fn workarounds_fix_check_prepare(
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
pub async fn workarounds_fix_judge(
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
pub async fn workarounds_map_folder_brief(
    app: AppHandle,
    vault_root: String,
    folder: String,
) -> Result<String, String> {
    run_blocking(move || briefs::map_folder(&app, &vault_root, &folder)).await
}
