//! The automations of the opened folder (`docs/specs/2026-12-05-block-automations.md`): every
//! `automations/<name>.md` at its root, each judged by `automation_flow` for the folder's kind,
//! with its layout order and the parts of its sentence, or with its refusals.

use automation_flow::{read_automations, AutomationListing, FolderKind};
use confined_files::VaultRoot;

use crate::open_vault::pool::{run_on, Pool};
use crate::vault::scope::canonical_root;

/// The automation files of the granted folder at `root_path`, judged for a folder of
/// `folder_kind`, in path order, at most `MOST_AUTOMATIONS_LISTED` of them. A file that cannot be read or judged is listed with why; only a
/// folder that is not granted or cannot be opened fails the call.
#[tauri::command]
pub(crate) async fn list_automations(
    root_path: String,
    folder_kind: FolderKind,
) -> Result<AutomationListing, String> {
    let root = canonical_root(&root_path)?;
    let vault = VaultRoot::open(&root).map_err(|error| error.to_string())?;
    Ok(run_on(Pool::Read, move || {
        Ok(read_automations(&vault, folder_kind))
    })
    .await?)
}
