//! The page's side of work that starts from a sentence. Every answer, a refusal too, is a value that
//! says what is true now; an error is only the app itself failing.

use std::path::Path;

use act_door::Turns;
use serde::Serialize;
use started_work::{
    Ask, EndAnswer, LostLine, Preview, Refusal, Size, StartAnswer, StartedTask, StartedWork,
};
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
/// `started_work_list` holds a row for it. `task` is the id of the box it was typed in.
#[tauri::command]
pub(crate) async fn started_work_start(
    work: State<'_, StartedWork>,
    task: Uuid,
    repository_path: String,
    message: String,
    branch: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<StartAnswer, String> {
    let work = work.inner().clone();
    let ask = Ask {
        id: task,
        repository: repository_path.into(),
        message,
        branch,
        size: Size { cols, rows },
    };
    run_blocking(move || Ok(work.start(&Turns::of_the_app(), &ask))).await
}

#[tauri::command]
pub(crate) async fn started_work_list(
    work: State<'_, StartedWork>,
) -> Result<Told<Vec<StartedTask>>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.list().into())).await
}

#[tauri::command]
pub(crate) async fn started_work_lost(
    work: State<'_, StartedWork>,
) -> Result<Told<Vec<LostLine>>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.lost().into())).await
}

#[tauri::command]
pub(crate) async fn started_work_rename(
    work: State<'_, StartedWork>,
    task: Uuid,
    name: String,
) -> Result<Told<()>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.rename(task, &name).into())).await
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

#[tauri::command]
pub(crate) async fn started_work_end(
    work: State<'_, StartedWork>,
    task: Uuid,
) -> Result<Told<EndAnswer>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.end(&Turns::of_the_app(), task).into())).await
}

#[tauri::command]
pub(crate) async fn started_work_set_aside(
    work: State<'_, StartedWork>,
    task: Uuid,
) -> Result<Told<()>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.set_aside(task).into())).await
}

#[tauri::command]
pub(crate) async fn started_work_put_back(
    work: State<'_, StartedWork>,
    task: Uuid,
) -> Result<Told<()>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.put_back(task).into())).await
}

#[tauri::command]
pub(crate) async fn started_work_take_off(
    work: State<'_, StartedWork>,
    task: Uuid,
) -> Result<Told<()>, String> {
    let work = work.inner().clone();
    run_blocking(move || Ok(work.take_off(task).into())).await
}

#[cfg(test)]
mod tests {
    /// The grant, the search path and the base branch are the app's own, joined in `lib.rs`.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_granted_repository_starts_from_monitors_branch_and_another_folder_is_refused() {
        use super::*;
        use crate::test_folder::TestFolder;
        use crate::vault::EnforcedScope;

        let folder = TestFolder::canonical("started-work");
        let (shop, other) = (folder.join("shop"), folder.join("other"));
        for repository in [&shop, &other] {
            test_git_settings::repository(repository, &test_git_settings::TESTER);
            for args in [
                &["commit", "-q", "--allow-empty", "-m", "one"][..],
                &["update-ref", "refs/remotes/origin/main", "HEAD"],
                &["checkout", "-q", "-b", "mine"],
                &["commit", "-q", "--allow-empty", "-m", "two"],
            ] {
                let made = std::process::Command::new("git")
                    .args(args)
                    .current_dir(repository)
                    .status();
                assert!(made.unwrap().success(), "{args:?}");
            }
        }
        let _scope = EnforcedScope::granting(std::slice::from_ref(&shop));
        let work = StartedWork::new(crate::STARTED_WORK, terminal_host::Terminals::default());
        let Preview::Would { from, folder, .. } = work.preview(&shop, "fix login", None) else {
            panic!("it is granted")
        };
        assert_eq!((from.name.as_str(), from.is_remote), ("origin/main", true));
        assert_eq!(
            folder,
            shop.with_file_name("shop-worktrees").join("fix-login")
        );
        let why = Refusal::NotGranted;
        assert_eq!(
            work.preview(&other, "fix login", None),
            Preview::Refused { why }
        );
    }
}
