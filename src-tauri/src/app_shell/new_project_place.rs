//! Where the person shows the folder a cloned or an empty project goes into. It comes from the system's own
//! panel alone, never from the page.

use crate::NewProjects;
use tauri::{AppHandle, Manager as _};

/// Has the person pick the folder. Whether one was taken: `None` when they chose nothing, and false for a
/// folder no project can be made in, as a disk or one of the system's.
#[tauri::command(async)]
pub(crate) fn new_project_place_pick(app: AppHandle, dialog_title: String) -> Option<bool> {
    actor_kit::blocking::in_place(|| {
        let picked = rfd::FileDialog::new()
            .set_title(&dialog_title)
            .pick_folder()?;
        Some(app.state::<NewProjects>().take_place(&picked))
    })
}
