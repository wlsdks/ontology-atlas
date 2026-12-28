//! Where a file stands on the map, for a caller that is no page.

#[cfg(test)]
mod tests;

use folder_answers::evidence::{Belonging, CodeFacts, CodeFolders, FileConcepts, Placing};
use tauri::{Manager, Runtime};

use super::{Look, READS, code_facts, file_concepts};
use crate::open_vault::protocol::OpenVaultIdentity;
use crate::open_vault::session::HeldFolders;

/// The folder a window holds, and the page's count of the times it had Git read again.
#[derive(Debug, Clone, Copy)]
pub struct HeldMap {
    pub open_id: u32,
    pub revision: u32,
    pub look: u32,
}

/// For each file, by the absolute paths it has and had, its place on the map `window` holds; `None`
/// when that folder is not held at that revision, or could not be read.
///
/// It waits for the folder and so runs on a thread that may. What Git said of moved files is used
/// where a screen has it read already; no Git is started for it.
pub fn places_of_files<R: Runtime>(
    app: &impl Manager<R>,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
) -> Option<Vec<Placing>> {
    placed(&app.state::<HeldFolders>(), window, map, files)
}

/// [`places_of_files`] with every concept that can claim each file.
pub fn belongings_of_files<R: Runtime>(
    app: &impl Manager<R>,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
) -> Option<Vec<Belonging>> {
    let is_outside = |one: &Belonging| one.place == Placing::OutsideCode;
    let read = FileConcepts::belongings;
    told_of(
        &app.state::<HeldFolders>(),
        window,
        map,
        files,
        read,
        is_outside,
    )
}

fn placed(
    folders: &HeldFolders,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
) -> Option<Vec<Placing>> {
    let is_outside = |one: &Placing| *one == Placing::OutsideCode;
    told_of(
        folders,
        window,
        map,
        files,
        FileConcepts::places,
        is_outside,
    )
}

fn told_of<Told>(
    folders: &HeldFolders,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
    read: impl Fn(&FileConcepts, &CodeFolders, &[CodeFacts], &[Vec<String>]) -> Vec<Told>,
    is_outside: impl Fn(&Told) -> bool,
) -> Option<Vec<Told>> {
    let at = OpenVaultIdentity {
        open_id: map.open_id,
        revision: map.revision,
    };
    let held = file_concepts(folders, window, at, map.look);
    let held = tauri::async_runtime::block_on(held).ok()?;
    let look = Look {
        open_id: map.open_id,
        revision: map.revision,
        look: map.look,
    };
    let facts = READS.finished(window, look);
    Some(held.folders.with_current(
        |folders| {
            let code = code_facts(facts.as_deref());
            read(&held.concepts, folders, code, files)
        },
        |told| !told.iter().any(&is_outside),
    ))
}
