//! Workshop's one-press cleanup (`docs/specs/2026-12-20-workshop-one-press-cleanup.md`, record
//! `1607f967`). On a press Rust fetches origin, judges which worktrees and local branches
//! `origin/<base>` already holds and from which nothing can be lost, removes them one at a time
//! off the page's thread with a log line before each act, and can put them back until the dialog
//! closes. Nothing runs without a plan id from a press; never a branch on origin, never `--force`,
//! never on Windows.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

#[cfg(not(windows))]
mod act;
#[cfg(not(windows))]
mod act_log;
pub(super) mod grant;
#[cfg(not(windows))]
mod now;
#[cfg(not(windows))]
mod old_spelling;
#[cfg(not(windows))]
mod plan;
#[cfg(not(windows))]
mod put_back;
#[cfg(not(windows))]
mod removal;
#[cfg(not(windows))]
pub(super) mod removed;
#[cfg(test)]
#[cfg(not(windows))]
mod tests;
#[cfg(windows)]
mod unsupported;

#[cfg(not(windows))]
use machine_calls::processes::KernelProcesses;
use tauri::State;
use tauri::ipc::Channel;

use crate::acp::session::AcpSessions;

#[cfg(windows)]
const UNSUPPORTED: &str = "cleanup-unsupported";

#[cfg(not(windows))]
use std::path::PathBuf;
#[cfg(not(windows))]
use std::sync::Mutex;
#[cfg(not(windows))]
use std::time::{Duration, Instant};

#[cfg(not(windows))]
use serde::Serialize;
#[cfg(not(windows))]
use tauri::{AppHandle, Manager};

#[cfg(not(windows))]
use super::asked_repository::AskedRepository;
#[cfg(not(windows))]
use super::operations::{FetchState, KeptReason};
#[cfg(not(windows))]
use act::{CleanupEvent, Removal, RunInputs};
#[cfg(not(windows))]
use act_log::ActLog;
#[cfg(not(windows))]
use plan::{Census, FetchOutcome, Holder, Plan};

/// A plan offered to the page lasts this long; after it, a press reads again.
#[cfg(not(windows))]
const PLAN_LIFETIME: Duration = Duration::from_mins(10);
#[cfg(not(windows))]
const LOG_FILE: &str = "workshop-cleanup.log";

#[cfg(not(windows))]
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ItemView {
    key: String,
    branch: Option<String>,
    sha: String,
    /// The worktree's folder name; `None` for a branch without one.
    worktree: Option<String>,
    last_commit_at: Option<i64>,
}

#[cfg(not(windows))]
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeptView {
    #[serde(flatten)]
    item: ItemView,
    #[serde(serialize_with = "old_spelling::kept_reason")]
    reason: KeptReason,
}

#[cfg(not(windows))]
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlanView {
    plan_id: String,
    base_branch: String,
    fetch: FetchOutcome,
    remove: Vec<ItemView>,
    kept: Vec<KeptView>,
}

#[cfg(not(windows))]
fn view(item: &plan::Item) -> ItemView {
    ItemView {
        key: item.key.clone(),
        branch: item.branch.clone(),
        sha: item.sha.clone(),
        worktree: item
            .worktree
            .as_ref()
            .map(plan::WorktreeTarget::folder_name),
        last_commit_at: item.last_commit_at,
    }
}

#[cfg(not(windows))]
struct Offered {
    id: String,
    at: Instant,
    plan: Plan,
}

#[cfg(not(windows))]
#[derive(Default)]
struct Held {
    offered: Option<Offered>,
    running: bool,
    /// The last run's removals, kept for Put back until the dialog closes.
    ran: Option<(String, PathBuf, Vec<Removal>)>,
}

#[cfg(not(windows))]
static HELD: Mutex<Held> = Mutex::new(Held {
    offered: None,
    running: false,
    ran: None,
});

#[cfg(not(windows))]
fn held() -> std::sync::MutexGuard<'static, Held> {
    HELD.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

#[cfg(not(windows))]
fn holders(acp_pids: &[u32]) -> Option<Vec<Holder>> {
    machine_facts::with_folders(&KernelProcesses)
        .ok()
        .map(|facts| plan::holders_of(&facts, acp_pids))
}

#[cfg(not(windows))]
fn log_at(app: &AppHandle) -> Result<ActLog, String> {
    let folder = app
        .path()
        .app_data_dir()
        .map_err(|_| "cleanup-no-app-data".to_string())?;
    Ok(ActLog::at(&folder.join(LOG_FILE)))
}

/// Fetches, then judges. The fetch only ever adds to what `origin/<base>` holds, so a failed
/// one keeps more, never less.
#[cfg(not(windows))]
fn fetch_and_plan(
    root: &std::path::Path,
    holders: Option<Vec<Holder>>,
) -> Result<Plan, &'static str> {
    let fetch = if !plan::has_origin(root) {
        FetchOutcome {
            state: FetchState::NoRemote,
            at: None,
        }
    } else if crate::git::fetch_prune_origin(root) == Ok(true) {
        FetchOutcome {
            state: FetchState::Fetched,
            at: plan::last_fetch_at(root),
        }
    } else {
        FetchOutcome {
            state: FetchState::Failed,
            at: plan::last_fetch_at(root),
        }
    };
    let census = Census::read(root, holders, fetch.state)?;
    Ok(plan::plan(root, &census, fetch))
}

/// The press: fetch origin and offer a plan, held in Rust for ten minutes under a fresh id.
#[cfg(not(windows))]
#[tauri::command(async)]
pub fn work_status_cleanup_plan(
    sessions: State<'_, AcpSessions>,
    repository_path: AskedRepository,
) -> Result<PlanView, String> {
    crate::blocking::in_place(|| {
        let chosen = repository_path
            .granted()
            .map_err(|why| why.code().to_string())?;
        if held().running {
            return Err("cleanup-running".into());
        }
        let toplevel = crate::git::lone_local_git_read(&chosen, &["rev-parse", "--show-toplevel"])
            .map_err(|_| "unreadable".to_string())?;
        let root = crate::vault::GrantedSource::named(toplevel.trim())
            .map_err(|_| "ungranted".to_string())?;
        let acp_pids = super::acp_pids(&sessions);
        let plan = fetch_and_plan(&root, holders(&acp_pids)).map_err(str::to_string)?;
        let id = uuid::Uuid::new_v4().to_string();
        let shown = PlanView {
            plan_id: id.clone(),
            base_branch: plan.base_branch.clone(),
            fetch: plan.fetch,
            remove: plan.remove.iter().map(view).collect(),
            kept: plan
                .kept
                .iter()
                .map(|(item, reason)| KeptView {
                    item: view(item),
                    reason: reason.clone(),
                })
                .collect(),
        };
        held().offered = Some(Offered {
            id,
            at: Instant::now(),
            plan,
        });
        Ok(shown)
    })
}

/// Takes the offered plan when `plan_id` names it and it is still fresh.
#[cfg(not(windows))]
fn take_plan(plan_id: &str) -> Result<Plan, &'static str> {
    let mut held = held();
    if held.running {
        return Err("cleanup-running");
    }
    match held.offered.take() {
        Some(offered) if offered.id == plan_id && offered.at.elapsed() <= PLAN_LIFETIME => {
            held.running = true;
            Ok(offered.plan)
        }
        _ => Err("cleanup-plan-expired"),
    }
}

/// Removes the offered plan's items on a thread of its own, sending each step to the page.
#[cfg(not(windows))]
#[tauri::command(async)]
pub fn work_status_cleanup_run(
    app: AppHandle,
    sessions: State<'_, AcpSessions>,
    plan_id: String,
    on_event: Channel<CleanupEvent>,
) -> Result<(), String> {
    crate::blocking::in_place(|| {
        let log = log_at(&app)?;
        let plan = take_plan(&plan_id).map_err(str::to_string)?;
        let acp_pids = super::acp_pids(&sessions);
        std::thread::spawn(move || {
            let fresh = || holders(&acp_pids);
            let inputs = RunInputs {
                holders: &fresh,
                log: &log,
                recheck: true,
            };
            let removals = act::run(&plan, &inputs, &mut |event| {
                let _ = on_event.send(event);
            });
            let mut held = held();
            held.running = false;
            held.ran = Some((plan_id, plan.root.clone(), removals));
        });
        Ok(())
    })
}

/// Put back what the run `run_id` removed, until the dialog closes.
#[cfg(not(windows))]
#[tauri::command(async)]
pub fn work_status_cleanup_put_back(
    app: AppHandle,
    run_id: String,
    on_event: Channel<CleanupEvent>,
) -> Result<(), String> {
    crate::blocking::in_place(|| {
        let log = log_at(&app)?;
        let (root, removals) = {
            let mut held = held();
            match held.ran.take() {
                Some((id, root, removals)) if id == run_id && !held.running => {
                    held.running = true;
                    (root, removals)
                }
                other => {
                    held.ran = other;
                    return Err("cleanup-nothing-to-put-back".into());
                }
            }
        };
        std::thread::spawn(move || {
            act::put_back(&root, &removals, &log, &mut |event| {
                let _ = on_event.send(event);
            });
            held().running = false;
        });
        Ok(())
    })
}

/// The dialog closed: Put back ends, and the log keeps each branch and sha.
#[cfg(not(windows))]
#[tauri::command(async)]
pub fn work_status_cleanup_close(run_id: String) {
    let mut held = held();
    if held.ran.as_ref().is_some_and(|(id, _, _)| *id == run_id) {
        held.ran = None;
    }
    held.offered = None;
}

/// Windows reads no process's working folder, so it cannot tell a folder in use (`ed30a160`).
#[cfg(windows)]
#[tauri::command(async)]
pub fn work_status_cleanup_plan(
    sessions: State<'_, AcpSessions>,
    repository_path: String,
) -> Result<(), String> {
    let _ = (sessions, repository_path);
    Err(UNSUPPORTED.into())
}

#[cfg(windows)]
#[tauri::command(async)]
pub fn work_status_cleanup_run(
    plan_id: String,
    on_event: Channel<serde_json::Value>,
) -> Result<(), String> {
    let _ = (plan_id, on_event);
    Err(UNSUPPORTED.into())
}

#[cfg(windows)]
#[tauri::command(async)]
pub fn work_status_cleanup_put_back(
    run_id: String,
    on_event: Channel<serde_json::Value>,
) -> Result<(), String> {
    let _ = (run_id, on_event);
    Err(UNSUPPORTED.into())
}

#[cfg(windows)]
#[tauri::command(async)]
pub fn work_status_cleanup_close(run_id: String) {
    let _ = run_id;
}

#[cfg(test)]
#[cfg(windows)]
mod windows_tests {
    #[test]
    fn windows_never_plans_or_runs_a_cleanup() {
        assert_eq!(super::UNSUPPORTED, "cleanup-unsupported");
        let run =
            super::work_status_cleanup_put_back("any".into(), tauri::ipc::Channel::new(|_| Ok(())));
        assert_eq!(run, Err("cleanup-unsupported".to_string()));
    }
}
