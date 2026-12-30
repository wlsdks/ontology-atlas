//! The app as Running needs it.

use std::path::PathBuf;
use std::sync::{Arc, LazyLock};

use act_door::PageMint;
#[cfg(not(windows))]
use act_door::Turns;
use tauri::Manager;
use tauri::test::MockRuntime;

#[cfg(not(windows))]
use crate::running::HoldsFiles;
use crate::running::NeedsOfRunning;

pub static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("no test of this crate installs the app's handler"));

pub fn app() -> tauri::App<MockRuntime> {
    app_with_tasks(Some(Vec::new()))
}

/// Atlas lists a task in each of `folders`, or could not read its list. It can hold no file of a worktree.
pub fn app_with_tasks(folders: Option<Vec<PathBuf>>) -> tauri::App<MockRuntime> {
    let app = tauri::test::mock_app();
    app.manage(NeedsOfRunning {
        open_task_folders: Arc::new(Vec::new),
        in_project_terminals: Arc::new(Vec::new),
        task_folders: Arc::new(move || folders.clone()),
        #[cfg(not(windows))]
        turns_of_an_offer: Turns::shared_with_nobody(),
        #[cfg(not(windows))]
        holds_files: HoldsFiles {
            hold: |_, _, _| None,
            give_back: |_, _, _, _| false,
            let_go: |_, _, _| {},
        },
    });
    app
}
