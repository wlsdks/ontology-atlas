//! The tree, census and folder shape of the folder a window holds: each question of
//! `folder-answers`, asked of the held folder. The question and the reply are typed there;
//! `src/shared/lib/open-vault/tree-facts-protocol.ts` is generated from them (`bindings_tests.rs`).

#[cfg(test)]
mod bindings_tests;

use folder_answers::tree_facts::{self, TreeFactsQuestion, TreeFactsReply};

use super::protocol::OpenVaultIdentity;
use super::session::HeldFolders;

/// Answers one list of the folder held at `at`.
#[tauri::command]
pub(crate) async fn open_vault_tree_facts(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
    question: TreeFactsQuestion,
) -> Result<TreeFactsReply, String> {
    let answered = folders.ask(webview.label(), at, |folder| {
        Ok(tree_facts::tree_facts(folder, question))
    });
    Ok(answered.await?)
}
