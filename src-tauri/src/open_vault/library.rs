//! The Library of the folder a window holds: its sources, its wiki pages and the lists the screen
//! draws of both. The questions and the replies are typed in `folder-answers`;
//! `src/shared/lib/open-vault/library-protocol.ts` is generated from them (`bindings_tests.rs`).

#[cfg(test)]
mod bindings_tests;

use folder_answers::library::{HeldNotes, Libraries, LibraryQuestion, LibraryReader, LibraryReply};

use super::pool::{Pool, run_on};
use super::protocol::{OpenVaultError, OpenVaultIdentity};
use super::session::HeldFolders;

static LIBRARIES: Libraries = Libraries::new();

/// Answers one question of the Library of the folder held at `at`. Only what it needs of the folder
/// is taken in the folder's turn; pages are read and lists made after it, so a save never waits for
/// them. Refused as `stale-revision` when a newer question of the same folder was answered first.
#[tauri::command]
pub(crate) async fn open_vault_library(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
    reader: LibraryReader,
    question: LibraryQuestion,
) -> Result<LibraryReply, String> {
    let held = folders
        .ask(webview.label(), at, |folder| Ok(HeldNotes::of(folder)))
        .await?;
    let answered = run_on(Pool::Read, move || {
        LIBRARIES
            .answer(held, &reader, question)
            .map_err(|_| OpenVaultError::StaleRevision)
    });
    Ok(answered.await?)
}
