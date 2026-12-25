//! Where a file stands on the map, for a caller that is no page.

#[cfg(test)]
mod tests;

use folder_answers::evidence::Placing;
use tauri::{Manager, Runtime};

use super::{Look, READS, code_facts, file_concepts};
use crate::open_vault::protocol::OpenVaultIdentity;
use crate::open_vault::session::HeldFolders;

/// The folder a window holds, and the page's count of the times it had Git read again.
#[derive(Debug, Clone, Copy)]
pub(crate) struct HeldMap {
    pub(crate) open_id: u32,
    pub(crate) revision: u32,
    pub(crate) look: u32,
}

/// For each file, by the absolute paths it has and had, its place on the map `window` holds; `None`
/// when that folder is not held at that revision, or could not be read.
///
/// It waits for the folder and so runs on a thread that may. What Git said of moved files is used
/// where a screen has it read already; no Git is started for it.
pub(crate) fn places_of_files<R: Runtime>(
    app: &impl Manager<R>,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
) -> Option<Vec<Placing>> {
    placed(&app.state::<HeldFolders>(), window, map, files)
}

fn placed(
    folders: &HeldFolders,
    window: &str,
    map: HeldMap,
    files: &[Vec<String>],
) -> Option<Vec<Placing>> {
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
    let read = READS.finished(window, look);
    Some(held.folders.with_current(
        |folders| {
            let code = code_facts(read.as_deref());
            held.concepts.places(folders, code, files)
        },
        |placed| !placed.contains(&Placing::OutsideCode),
    ))
}
