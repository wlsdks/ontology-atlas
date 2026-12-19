//! The first message of each conversation the lens starts (fix, check, put on map): Atlas's own
//! English text, shown to the person as the conversation's first message.
//!
//! Not built yet: the folder brief fails with [`super::NOT_BUILT`].

use tauri::AppHandle;

use super::NOT_BUILT;

pub(crate) fn map_folder(
    _app: &AppHandle,
    _vault_root: &str,
    _folder: &str,
) -> Result<String, String> {
    Err(NOT_BUILT.to_string())
}
