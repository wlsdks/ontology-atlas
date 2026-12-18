//! The Library of the folder a window holds: its sources, wiki pages and what each compiled. Registered ahead of the
//! build; each command fails `not-built` until it is.

use super::protocol::OpenVaultIdentity;
use super::session::HeldFolders;

const NOT_BUILT: &str = "not-built";

#[tauri::command]
pub(crate) async fn open_vault_library(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
) -> Result<(), String> {
    folders.ask(webview.label(), at, |_| Ok(())).await?;
    Err(NOT_BUILT.to_string())
}
