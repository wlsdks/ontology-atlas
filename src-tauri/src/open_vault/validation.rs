//! What the validator and the meaning findings say of the folder a window holds. Registered ahead of the
//! build; each command fails `not-built` until it is.

use super::protocol::OpenVaultIdentity;
use super::session::HeldFolders;

const NOT_BUILT: &str = "not-built";

#[tauri::command]
pub(crate) async fn open_vault_validation(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
) -> Result<(), String> {
    folders.ask(webview.label(), at, |_| Ok(())).await?;
    Err(NOT_BUILT.to_string())
}

#[tauri::command]
pub(crate) async fn open_vault_line_cite(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
) -> Result<(), String> {
    folders.ask(webview.label(), at, |_| Ok(())).await?;
    Err(NOT_BUILT.to_string())
}
