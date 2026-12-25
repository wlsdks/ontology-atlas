//! Selects a vault file or the `sources/` folder in the system file manager without opening it.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::fs;

use atlas_contract::coded_error::reveal_failure;
use granted_vault::{GrantedVault, select_in_file_manager};

use super::import_destination::{SOURCES_DIR, refuse_linked_folder};

/// Creates `sources/` when missing and selects it in the file manager; a linked
/// `sources/` is refused, as an import into it would be.
#[tauri::command]
pub async fn reveal_sources_folder(root_path: String) -> Result<(), String> {
    granted_vault::blocking::run_blocking(move || reveal_sources_folder_blocking(&root_path)).await
}

pub(crate) fn reveal_sources_folder_blocking(root_path: &str) -> Result<(), String> {
    sources_folder(root_path).map_err(reveal_failure)
}

fn sources_folder(root_path: &str) -> Result<(), String> {
    let target = GrantedVault::named(root_path)?.join(SOURCES_DIR);
    refuse_linked_folder(&target)?;
    fs::create_dir_all(&target).map_err(|err| err.to_string())?;
    select_in_file_manager(&target)
}

/// Reveal, not open: the app never launches a program on the person's behalf.
#[tauri::command]
pub async fn reveal_vault_file(root_path: String, relative_path: String) -> Result<(), String> {
    granted_vault::blocking::run_blocking(move || {
        reveal_vault_file_blocking(root_path, relative_path)
    })
    .await
}

pub(crate) fn reveal_vault_file_blocking(
    root_path: String,
    relative_path: String,
) -> Result<(), String> {
    vault_file(&root_path, &relative_path).map_err(reveal_failure)
}

fn vault_file(root_path: &str, relative_path: &str) -> Result<(), String> {
    let path = GrantedVault::named(root_path)?.existing(relative_path)?;
    if !path.is_file() {
        return Err("reveal target must be a file".into());
    }
    select_in_file_manager(&path)
}

#[cfg(test)]
mod tests;
