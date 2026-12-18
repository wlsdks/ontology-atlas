//! The counts and the map picture of a folder the first screen lists and no window has open.

use confined_files::VaultRoot;
use folder_answers::listed_folder::{self, FOLDER_UNREADABLE, ListedFolder};

use super::pool::{Pool, run_on};
use crate::vault::scope::canonical_root;

/// Fails with `vault-root-not-granted` for a folder the person gave no access to, or
/// `folder-unreadable`.
#[tauri::command]
pub(crate) async fn read_listed_folder(root_path: String) -> Result<ListedFolder, String> {
    let read = move || {
        let root = VaultRoot::open(&canonical_root(&root_path)?)
            .map_err(|_| FOLDER_UNREADABLE.to_string())?;
        listed_folder::read_listed_folder(root).map_err(str::to_string)
    };
    run_on(Pool::Read, move || Ok(read())).await?
}
