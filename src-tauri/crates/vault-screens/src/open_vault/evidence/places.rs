//! Where a file stands on the map, for a caller that is no page.

#[cfg(test)]
mod tests;

use folder_answers::evidence::{Belongings, CodeFacts, CodeFolders, FileConcepts, Placing};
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

/// [`places_of_files`] with every concept that can claim each file, and which of `notes` are no concept of
/// the map.
pub fn belongings_of_files<R: Runtime>(
    app: &impl Manager<R>,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
    notes: &[String],
) -> Option<Belongings> {
    told_of(
        &app.state::<HeldFolders>(),
        window,
        map,
        |concepts, folders, code| concepts.belongings(folders, code, files, notes),
        |told: &Belongings| {
            let mut files = told.files.iter();
            files.any(|one| one.place == Placing::OutsideCode)
        },
    )
}

fn placed(
    folders: &HeldFolders,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
) -> Option<Vec<Placing>> {
    told_of(
        folders,
        window,
        map,
        |concepts, folders, code| concepts.places(folders, code, files),
        |told: &Vec<Placing>| told.contains(&Placing::OutsideCode),
    )
}

/// What `read` says, which is asked again where a file was `outside` the code folders known so far.
fn told_of<Told>(
    folders: &HeldFolders,
    window: &str,
    map: HeldMap,
    read: impl Fn(&FileConcepts, &CodeFolders, &[CodeFacts]) -> Told,
    is_outside: impl Fn(&Told) -> bool,
) -> Option<Told> {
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
            read(&held.concepts, folders, code)
        },
        |told| !is_outside(told),
    ))
}
