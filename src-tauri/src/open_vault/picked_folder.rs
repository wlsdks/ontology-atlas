//! What a folder a person picked is, before it is opened.

use confined_files::VaultRoot;
use folder_answers::picked_folder::{self, PickedFolder};

use super::pool::{Pool, run_on};
use crate::vault::scope::canonical_root;

/// Fails with `vault-root-not-granted` for a folder the person gave no access to, or
/// `folder-unreadable`.
#[tauri::command]
pub(crate) async fn read_picked_folder(root_path: String) -> Result<PickedFolder, String> {
    let read = move || {
        let root = VaultRoot::open(&canonical_root(&root_path)?)
            .map_err(|_| folder_answers::listed_folder::FOLDER_UNREADABLE.to_string())?;
        Ok(picked_folder::read_picked_folder(&root))
    };
    run_on(Pool::Read, move || Ok(read())).await?
}
