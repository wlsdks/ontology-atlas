//! The page's side of work that starts from a sentence. Every answer, a refusal too, is a value that
//! says what is true now; an error is only the app itself failing.

use std::path::Path;

use serde::Serialize;
use started_work::{Ask, Preview, Refusal, Size, StartAnswer, StartedTask, StartedWork};
use tauri::State;
use uuid::Uuid;

use crate::blocking::run_blocking;

#[derive(Serialize)]
#[serde(tag = "is", rename_all = "camelCase")]
pub(crate) enum Told<T> {
    Done { value: T },
    Refused { why: Refusal },
}

impl<T> From<Result<T, Refusal>> for Told<T> {
    fn from(answer: Result<T, Refusal>) -> Self {
        match answer {
            Ok(value) => Self::Done { value },
            Err(why) => Self::Refused { why },
        }
    }
}

/// What Start would do with the text typed so far. It writes nothing.
#[tauri::command]
pub(crate) async fn started_work_preview(
    work: State<'_, StartedWork>,
    repository_path: String,
    message: String,
    branch: Option<String>,
) -> Result<Preview, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.preview(Path::new(&repository_path), &message, branch.as_deref())))
        .await
}

/// Answers once the agent's terminal is open, which is after the repository's own set-up. Meanwhile
/// `started_work_list` holds a row for it.
#[tauri::command]
pub(crate) async fn started_work_start(
    work: State<'_, StartedWork>,
    repository_path: String,
    message: String,
    branch: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<StartAnswer, String> {
    let work = work.inner().clone();
    let ask = Ask {
        repository: repository_path.into(),
        message,
        branch,
        size: Size { cols, rows },
    };
    run_blocking(move || Ok(work.start(&ask))).await
}

#[tauri::command]
pub(crate) async fn started_work_list(
    work: State<'_, StartedWork>,
) -> Result<Told<Vec<StartedTask>>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.list().into())).await
}

#[tauri::command]
pub(crate) async fn started_work_continue(
    work: State<'_, StartedWork>,
    task: Uuid,
    cols: u16,
    rows: u16,
) -> Result<Told<String>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.continue_task(task, Size { cols, rows }).into())).await
}

#[tauri::command]
pub(crate) async fn started_work_open_terminal(
    work: State<'_, StartedWork>,
    task: Uuid,
    cols: u16,
    rows: u16,
) -> Result<Told<String>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.open_terminal(task, Size { cols, rows }).into())).await
}

/// Ends the task's terminals; `value` is how many programs still run, null when the system did not
/// say.
#[tauri::command]
pub(crate) async fn started_work_end(
    work: State<'_, StartedWork>,
    task: Uuid,
) -> Result<Told<Option<usize>>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.end(task).into())).await
}

#[tauri::command]
pub(crate) async fn started_work_take_off(
    work: State<'_, StartedWork>,
    task: Uuid,
) -> Result<Told<()>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.take_off(task).into())).await
}
