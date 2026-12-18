//! What is wrong with, or unsaid in, the folder a window holds: `folder_answers::validation`, asked
//! of the revision the page names. Only what an answer needs of the held folder is taken in turn
//! behind its batches; the work runs after, on the search pool, so a save never waits for it.

use folder_answers::validation::{self, CodeEntry, ValidationAnswer, ValidationQuestion};

use super::pool::{Pool, run_on};
use super::protocol::OpenVaultIdentity;
use super::session::HeldFolders;

#[tauri::command]
pub(crate) async fn open_vault_validation(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
    ask: ValidationQuestion,
) -> Result<ValidationAnswer, String> {
    let asked = folders
        .ask(webview.label(), at, |folder| {
            Ok(validation::ask(folder, ask))
        })
        .await?;
    Ok(run_on(Pool::Search, move || Ok(asked.answer())).await??)
}

/// The code file the concept `slug` starts in and the lines its document cites there; null for a
/// document that names no code.
#[tauri::command]
pub(crate) async fn open_vault_line_cite(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
    slug: String,
) -> Result<Option<CodeEntry>, String> {
    let asked = folders
        .ask(webview.label(), at, move |folder| {
            Ok(validation::ask_code_entry(folder, &slug))
        })
        .await??;
    Ok(run_on(Pool::Search, move || Ok(asked.answer())).await?)
}

#[cfg(test)]
#[path = "validation_bindings_tests.rs"]
mod bindings_tests;
