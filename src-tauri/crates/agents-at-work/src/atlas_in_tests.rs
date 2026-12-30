//! The app as Running needs it.

use std::sync::{Arc, LazyLock};

use act_door::PageMint;
#[cfg(not(windows))]
use act_door::Turns;
use tauri::Manager;
use tauri::test::MockRuntime;

use crate::running::NeedsOfRunning;

pub static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("no test of this crate installs the app's handler"));

pub fn app() -> tauri::App<MockRuntime> {
    let app = tauri::test::mock_app();
    app.manage(NeedsOfRunning {
        open_task_folders: Arc::new(Vec::new),
        task_folders: Arc::new(|| Some(Vec::new())),
        #[cfg(not(windows))]
        turns_of_an_offer: Turns::shared_with_nobody(),
    });
    app
}
