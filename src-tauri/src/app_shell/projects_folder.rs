//! Where the person picks a folder that may hold several projects. The pick needs the window; what the
//! look finds, the page asks of `compositions/projects_folder`.

use std::path::{Path, PathBuf};

use folder_projects::Desk;
use tauri::State;

/// The real place of a picked folder, or why it may not be looked through.
type Judge = fn(&Path) -> Result<PathBuf, String>;

pub(crate) struct ProjectsFolder {
    desk: Desk,
    judge: Judge,
}

impl ProjectsFolder {
    pub(crate) const fn new(desk: Desk, judge: Judge) -> Self {
        Self { desk, judge }
    }

    pub(crate) const fn desk(&self) -> &Desk {
        &self.desk
    }

    pub(crate) fn look_through(&self, picked: &Path) -> Result<String, String> {
        let folder = (self.judge)(picked)?;
        self.desk.begin(&folder);
        Ok(folder.to_string_lossy().into_owned())
    }
}

/// Has the person pick a folder and begins the look through it, which grants nothing. `None` when
/// they chose nothing, and `vault-root-rejected:<reason>` for a disk, their own folder or one of the
/// system's.
#[tauri::command(async)]
pub(crate) fn projects_folder_pick(
    folder: State<'_, ProjectsFolder>,
    dialog_title: String,
) -> Result<Option<String>, String> {
    crate::blocking::in_place(|| {
        picked(&dialog_title)
            .map(|picked| folder.look_through(&picked))
            .transpose()
    })
}

fn picked(title: &str) -> Option<PathBuf> {
    rfd::FileDialog::new().set_title(title).pick_folder()
}
