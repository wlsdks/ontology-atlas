//! Where the person picks the folder new tasks go to, and is shown the file that keeps it. A place
//! comes from the system's own panel alone, never from the page.

use std::path::Path;

use started_work::{PickedPlace, Refusal, StartedWork};
use tauri::{AppHandle, Manager};

use super::started_work::Told;

/// Has the person pick a folder for the new tasks of this repository, for one of them or to keep, and
/// answers the id both take. It keeps nothing. `None` when they chose nothing.
#[tauri::command(async)]
pub(crate) fn new_task_place_pick(
    app: AppHandle,
    repository_path: String,
    dialog_title: String,
) -> Option<Told<PickedPlace, Refusal>> {
    actor_kit::blocking::in_place(|| {
        let picked = rfd::FileDialog::new()
            .set_title(&dialog_title)
            .pick_folder()?;
        let work = app.state::<StartedWork>();
        Some(work.pick_place(Path::new(&repository_path), &picked).into())
    })
}

/// Shows the file with what is kept for new tasks. Whether there is one.
#[tauri::command(async)]
pub(crate) fn new_task_settings_show_file(app: AppHandle) -> Result<bool, String> {
    actor_kit::blocking::in_place(|| {
        let Some(file) = app.state::<StartedWork>().settings_file() else {
            return Ok(false);
        };
        #[cfg(target_os = "macos")]
        super::select_in_finder(&file)?;
        #[cfg(not(target_os = "macos"))]
        super::reveal_in_file_manager(&file)?;
        Ok(true)
    })
}
