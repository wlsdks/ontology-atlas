//! What a folder a person picked is before it is opened, and the folders in it that hold its work.

use confined_files::VaultRoot;
use folder_answers::listed_folder::FOLDER_UNREADABLE;
use folder_answers::picked_folder::{self, PickedFolder};
use folder_answers::project_outline::{self, OutlineOf, ProjectOutline};

use super::pool::{Pool, run_on};
use crate::vault::scope::{canonical_root, canonical_source_root};

/// Fails with `vault-root-not-granted` for a folder the person gave no access to, or
/// `folder-unreadable`.
#[tauri::command]
pub(crate) async fn read_picked_folder(root_path: String) -> Result<PickedFolder, String> {
    let read = move || {
        let root = VaultRoot::open(&canonical_root(&root_path)?)
            .map_err(|_| FOLDER_UNREADABLE.to_string())?;
        Ok(picked_folder::read_picked_folder(&root))
    };
    run_on(Pool::Read, move || Ok(read())).await?
}

/// Fails with `source-root-not-granted` for a project the person gave no access to, or
/// `folder-unreadable`. The map it draws around stands in the project, not above it, so it is asked
/// as source.
#[tauri::command]
pub(crate) async fn read_project_outline(
    root_path: String,
    of: OutlineOf,
) -> Result<ProjectOutline, String> {
    let read = move || {
        let root = VaultRoot::open(&canonical_source_root(&root_path)?)
            .map_err(|_| FOLDER_UNREADABLE.to_string())?;
        Ok(project_outline::read_project_outline(&root, of))
    };
    run_on(Pool::Read, move || Ok(read())).await?
}
