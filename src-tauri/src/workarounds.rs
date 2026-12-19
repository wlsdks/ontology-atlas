//! The workarounds lens (`docs/specs/2026-12-19-weeds-lens.md`): the count of the checked-out
//! working tree and its last 12 weeks, and the fix loop, where an agent fixes a place's cause in a
//! worktree of its own and a second conversation checks the fix.
//!
//! The rules are `workaround-count`'s; this module reads the repository, keeps what lives while the
//! app runs, and answers the page. Each command runs on the blocking pool and fails with a coded
//! string (`already-running`, `no-repository`, `worktree-failed:<reason>`, `worktree-gone`, or
//! [`NOT_BUILT`] where its part is still missing).

pub(crate) mod briefs;
pub(crate) mod count;
pub(crate) mod fix_check;
pub(crate) mod fix_worktree;
pub(crate) mod history;

use tauri::AppHandle;
use tauri::ipc::Channel;
use workaround_count::{
    CheckPrepared, FixRecord, FixStarted, FixVerdict, WorkaroundProgress, WorkaroundReport,
};

use crate::blocking::run_blocking;

/// The code a command fails with while the part behind it is not built.
pub(crate) const NOT_BUILT: &str = "not-built";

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

/// Makes a worktree and an `atlas/fix-` branch from the checked-out commit for one place's shape.
#[tauri::command]
pub(crate) async fn workarounds_fix_start(
    app: AppHandle,
    vault_root: String,
    place_id: String,
    shape: String,
) -> Result<FixStarted, String> {
    run_blocking(move || fix_worktree::start(&app, &vault_root, &place_id, &shape)).await
}

/// The fixes Atlas started in the repository that holds `vault_root`, read from Git.
#[tauri::command]
pub(crate) async fn workarounds_fix_list(
    app: AppHandle,
    vault_root: String,
) -> Result<Vec<FixRecord>, String> {
    run_blocking(move || fix_worktree::list(&app, &vault_root)).await
}

/// Readies the checking conversation's ground: a worktree of the base commit holding the fix's
/// checks.
#[tauri::command]
pub(crate) async fn workarounds_fix_check_prepare(
    app: AppHandle,
    fix_id: String,
) -> Result<CheckPrepared, String> {
    run_blocking(move || fix_check::prepare(&app, &fix_id)).await
}

/// Recounts the fix and judges it with the checking conversation's result line, null when the
/// conversation gave none.
#[tauri::command]
pub(crate) async fn workarounds_fix_judge(
    app: AppHandle,
    fix_id: String,
    check_line: Option<String>,
) -> Result<FixVerdict, String> {
    run_blocking(move || fix_check::judge(&app, &fix_id, check_line.as_deref())).await
}

/// Deletes the fix's worktree and its branch.
#[tauri::command]
pub(crate) async fn workarounds_fix_discard(app: AppHandle, fix_id: String) -> Result<(), String> {
    run_blocking(move || fix_worktree::discard(&app, &fix_id)).await
}

/// Deletes the worktree of a fix whose branch is merged.
#[tauri::command]
pub(crate) async fn workarounds_fix_remove(app: AppHandle, fix_id: String) -> Result<(), String> {
    run_blocking(move || fix_worktree::remove(&app, &fix_id)).await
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
