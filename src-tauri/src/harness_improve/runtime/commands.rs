//! The page's Tauri commands and the runtime's start. Every command naming a repository takes its
//! path, resolves the real path and refuses one the person has not granted.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use super::super::contract::{
    CHANGED_EVENT, ChangedEvent, CheckInterval, ConfigFs, DismissMode, ImproveSettings,
    ImproveState, KeptRow, Kind, Reason, Retention, SystemConfigFs, WriteError,
};
use super::env::{Clock, ContractParts, Env, Gauge, SystemClock};
use super::{Runtime, actions, installed, start, view};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

const NOT_STARTED: &str = "harness-improve-not-started";
const NOT_GRANTED: &str = "harness-improve-not-granted";
const NOT_WRITTEN: &str = "harness-improve-not-written";
const NOT_READ: &str = "harness-improve-not-read";

#[cfg(not(target_os = "macos"))]
struct NoGauge;

#[cfg(not(target_os = "macos"))]
impl Gauge for NoGauge {
    fn pressure(&self) -> Option<super::env::Pressure> {
        None
    }
    fn load_averages(&self) -> Option<(f64, f64)> {
        None
    }
    fn logical_cores(&self) -> u32 {
        1
    }
}

fn gauge() -> Arc<dyn Gauge> {
    #[cfg(target_os = "macos")]
    {
        Arc::new(super::env::MacGauge)
    }
    #[cfg(not(target_os = "macos"))]
    {
        Arc::new(NoGauge)
    }
}

/// Starts Harness Improve for the app: its store under `data` and, on macOS, its thread.
pub(crate) fn install(app: &AppHandle, data: PathBuf) {
    let emitter = app.clone();
    let fs: Arc<dyn ConfigFs> = Arc::new(SystemConfigFs);
    start(Env {
        data,
        homes: Arc::new(crate::harness_improve::memory::folders::config_homes),
        fs,
        clock: Arc::new(SystemClock),
        gauge: gauge(),
        parts: Arc::new(ContractParts),
        granted: Arc::new(crate::vault::grants::is_source_granted),
        changed: Arc::new(move |key: &str| {
            let _ = emitter.emit(
                CHANGED_EVENT,
                ChangedEvent {
                    repo_key: key.to_string(),
                },
            );
        }),
        log: Arc::new(|line: &str| log::info!("{line}")),
        opened_at_ms: SystemClock.now_ms(),
        supported: cfg!(target_os = "macos"),
    });
}

fn runtime() -> Result<Arc<Runtime>, String> {
    installed().ok_or_else(|| NOT_STARTED.to_string())
}

/// The repository's real path, when the person granted it.
pub(super) fn repository(runtime: &Runtime, repo_root: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(repo_root);
    if !path.is_absolute() {
        return Err(NOT_GRANTED.into());
    }
    let real = crate::verbatim::canonicalize(&path).map_err(|_| NOT_GRANTED.to_string())?;
    if !(runtime.env.granted)(&real) {
        return Err(NOT_GRANTED.into());
    }
    Ok(real)
}

#[tauri::command(async)]
pub(crate) fn harness_improve_state(repo_root: String) -> Result<ImproveState, String> {
    crate::blocking::in_place(|| {
        let runtime = runtime()?;
        let root = repository(&runtime, &repo_root)?;
        view::build(&runtime.store, &root, runtime.env.supported).map_err(|_| NOT_READ.to_string())
    })
}

#[tauri::command(async)]
pub(crate) fn harness_improve_notice_shown(repo_root: String) -> Result<(), String> {
    crate::blocking::in_place(|| {
        let runtime = runtime()?;
        let root = repository(&runtime, &repo_root)?;
        actions::notice_shown(&runtime, &root).map_err(|_| NOT_WRITTEN.to_string())
    })
}

#[tauri::command(async)]
pub(crate) fn harness_improve_check_now(repo_root: String) -> Result<(), String> {
    crate::blocking::in_place(|| {
        let runtime = runtime()?;
        let root = repository(&runtime, &repo_root)?;
        actions::check_now(&runtime, &root).map_err(|_| NOT_READ.to_string())?;
        Ok(())
    })
}

#[tauri::command(async)]
pub(crate) fn harness_improve_keep(
    repo_root: String,
    kind: Kind,
    locale: String,
) -> Result<KeptRow, WriteError> {
    crate::blocking::in_place(|| {
        let runtime = runtime().map_err(|_| WriteError::WriteFailed)?;
        let root = repository(&runtime, &repo_root).map_err(|_| WriteError::WriteFailed)?;
        actions::keep(&runtime, &root, kind, &locale)
    })
}

#[tauri::command(async)]
pub(crate) fn harness_improve_undo(repo_root: String, keep_id: String) -> Result<(), WriteError> {
    crate::blocking::in_place(|| {
        let runtime = runtime().map_err(|_| WriteError::WriteFailed)?;
        let root = repository(&runtime, &repo_root).map_err(|_| WriteError::WriteFailed)?;
        actions::undo(&runtime, &root, &keep_id)
    })
}

#[tauri::command(async)]
pub(crate) fn harness_improve_dismiss(
    repo_root: String,
    kind: Kind,
    mode: DismissMode,
) -> Result<(), String> {
    crate::blocking::in_place(|| {
        let runtime = runtime()?;
        let root = repository(&runtime, &repo_root)?;
        actions::dismiss(&runtime, &root, kind, mode).map_err(|_| NOT_WRITTEN.to_string())
    })
}

#[tauri::command(async)]
pub(crate) fn harness_improve_restore(repo_root: String, kind: Kind) -> Result<(), String> {
    crate::blocking::in_place(|| {
        let runtime = runtime()?;
        let root = repository(&runtime, &repo_root)?;
        actions::restore(&runtime, &root, kind).map_err(|_| NOT_WRITTEN.to_string())
    })
}

#[tauri::command(async)]
pub(crate) fn harness_improve_choose_memory_folder(
    repo_root: String,
    folder_id: String,
) -> Result<(), String> {
    crate::blocking::in_place(|| {
        let runtime = runtime()?;
        let root = repository(&runtime, &repo_root)?;
        if actions::choose_memory_folder(&runtime, &root, &folder_id) {
            Ok(())
        } else {
            Err(NOT_WRITTEN.into())
        }
    })
}

#[tauri::command(async)]
pub(crate) fn harness_improve_settings() -> Result<ImproveSettings, String> {
    crate::blocking::in_place(|| Ok(actions::settings(&*runtime()?)))
}

#[tauri::command(async)]
pub(crate) fn harness_improve_set_enabled(enabled: bool) -> Result<(), String> {
    crate::blocking::in_place(|| {
        actions::set_enabled(&*runtime()?, enabled).map_err(|_| NOT_WRITTEN.to_string())
    })
}

#[tauri::command(async)]
pub(crate) fn harness_improve_set_interval(interval: CheckInterval) -> Result<(), String> {
    crate::blocking::in_place(|| {
        actions::set_interval(&*runtime()?, interval).map_err(|_| NOT_WRITTEN.to_string())
    })
}

#[tauri::command(async)]
pub(crate) fn harness_improve_set_retention(retention: Retention) -> Result<(), String> {
    crate::blocking::in_place(|| {
        actions::set_retention(&*runtime()?, retention).map_err(|_| NOT_WRITTEN.to_string())
    })
}

#[tauri::command(async)]
pub(crate) fn harness_improve_delete_history() -> Result<(), Reason> {
    crate::blocking::in_place(|| {
        let runtime = runtime().map_err(|_| Reason::Unreadable)?;
        actions::delete_history(&runtime).map_err(|error| Reason::from_io(&error))
    })
}
