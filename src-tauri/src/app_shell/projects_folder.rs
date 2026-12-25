//! Where the person picks folders for the projects they open together. Each pick needs the window, and so
//! its place never comes from the page; the rest the page asks of `compositions/projects_folder`.

use std::path::{Path, PathBuf};

use atlas_contract::FailureCode;
use folder_projects::{Desk, NotOpened};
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

    /// Opens what was chosen in the folder before, or begins the look through it. Its real place.
    pub(crate) fn enter(&self, picked: &Path) -> Result<String, String> {
        let folder = self.place_of(picked)?;
        if self.desk.reopen(&folder).is_err() {
            self.desk.begin(&folder);
        }
        Ok(folder.to_string_lossy().into_owned())
    }

    /// Spelled as the projects found in it are.
    fn place_of(&self, picked: &Path) -> Result<PathBuf, String> {
        let judged = (self.judge)(picked)?;
        Ok(confined_files::real_path(&judged).unwrap_or(judged))
    }

    fn add(&self, picked: &Path) -> Result<String, String> {
        let place = self.place_of(picked)?;
        self.desk.add(&place).map_err(said)
    }

    fn show_place(&self, path: &str, picked: &Path) -> Result<(), String> {
        let place = self.place_of(picked)?;
        self.desk.show_place(path, &place).map_err(said)
    }
}

fn said(why: NotOpened) -> String {
    why.code().to_string()
}

/// Has the person pick a folder: one whose projects they chose before opens as it was left, and any
/// other is looked through, which grants nothing. `projects_folder_opened` tells which it was. `None` when they chose nothing, and
/// `vault-root-rejected:<reason>` for a disk, their own folder or one of the system's.
#[tauri::command(async)]
pub(crate) fn projects_folder_pick(
    folder: State<'_, ProjectsFolder>,
    dialog_title: String,
) -> Result<Option<String>, String> {
    actor_kit::blocking::in_place(|| {
        picked(&dialog_title)
            .map(|picked| folder.enter(&picked))
            .transpose()
    })
}

/// Has the person add a project the look did not find, and answers its path in the list. It is
/// granted once it is opened.
#[tauri::command(async)]
pub(crate) fn projects_folder_add(
    folder: State<'_, ProjectsFolder>,
    dialog_title: String,
) -> Result<Option<String>, String> {
    actor_kit::blocking::in_place(|| {
        picked(&dialog_title)
            .map(|picked| folder.add(&picked))
            .transpose()
    })
}

/// Has the person show where the open project of `path`, which is gone from its place, stands now.
/// Whether they picked a folder; the `found` change of `projects_folder_change` then takes it.
#[tauri::command(async)]
pub(crate) fn projects_folder_find(
    folder: State<'_, ProjectsFolder>,
    path: String,
    dialog_title: String,
) -> Result<bool, String> {
    actor_kit::blocking::in_place(|| {
        let Some(picked) = picked(&dialog_title) else {
            return Ok(false);
        };
        folder.show_place(&path, &picked).map(|()| true)
    })
}

/// Shows where the person allows Atlas a folder that macOS keeps from it. No other system has such a page.
#[tauri::command(async)]
pub(crate) fn projects_folder_show_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return actor_kit::blocking::in_place(super::show_folder_settings);
    #[cfg(not(target_os = "macos"))]
    Err("projects-no-folder-settings".to_string())
}

fn picked(title: &str) -> Option<PathBuf> {
    rfd::FileDialog::new().set_title(title).pick_folder()
}
