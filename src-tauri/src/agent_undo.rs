//! The app's door to `agent-undo`: the store lives in the app's data folder, keyed by vault, and
//! every undo writes through the same confined writer a person's edit uses. The WebView names the
//! vault and the conversation; only a granted vault is scanned or written.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use agent_undo::{ConversationChanges, TurnBegun, UndoOutcome, UndoStore, VaultWriter};

use crate::blocking::run_blocking;
use crate::vault::scope::canonical_root;
use crate::vault::write::{
    ensure_vault_directory_blocking, remove_vault_entry_blocking, vault_path_exists_blocking,
    write_vault_text_file_blocking,
};

static STORES_ROOT: OnceLock<PathBuf> = OnceLock::new();

/// Where every vault's store goes: `<app data>/agent-undo`. Set once at launch.
pub(crate) fn initialize(stores_root: PathBuf) {
    let _ = STORES_ROOT.set(stores_root);
}

fn stores_root() -> Result<&'static Path, String> {
    STORES_ROOT
        .get()
        .map(PathBuf::as_path)
        .ok_or_else(|| "store-unavailable".to_string())
}

fn store_of(root_path: &str) -> Result<(UndoStore, PathBuf), String> {
    let root = canonical_root(root_path)?;
    Ok((UndoStore::new(stores_root()?, &root), root))
}

/// A folder taken off the app's folder list loses its store with its index. The folder may be
/// gone, so the path names the store and is not checked against the grants.
pub(crate) fn forget(root: &Path) {
    let Ok(stores) = stores_root() else {
        return;
    };
    let root = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    if let Err(error) = UndoStore::forget(stores, &root) {
        log::warn!("agent undo store could not be deleted: {error}");
    }
}

/// A reload never sends the end of a turn its page began.
pub(crate) fn end_open_turns() {
    if let Ok(stores) = stores_root() {
        UndoStore::end_open_turns(stores);
    }
}

/// Puts files back through the person's writer. Vault Markdown and the binding files are text,
/// so bytes that are not UTF-8 are refused rather than rewritten.
struct PersonWriter {
    root_path: String,
}

impl VaultWriter for PersonWriter {
    fn write(&self, path: &str, bytes: &[u8]) -> Result<(), String> {
        let text = String::from_utf8(bytes.to_vec()).map_err(|_| "not-text".to_string())?;
        if let Some((folder, _)) = path.rsplit_once('/') {
            ensure_vault_directory_blocking(self.root_path.clone(), folder.to_string())?;
        }
        write_vault_text_file_blocking(self.root_path.clone(), path.to_string(), text)
    }

    fn remove(&self, path: &str) -> Result<(), String> {
        if !vault_path_exists_blocking(self.root_path.clone(), path.to_string(), "file".into())? {
            return Ok(());
        }
        remove_vault_entry_blocking(self.root_path.clone(), path.to_string(), None)
    }
}

/// The snapshot a turn starts with. An error means the turn has no undo and asks for every write.
#[tauri::command]
pub(crate) async fn agent_undo_begin_turn(
    root_path: String,
    conversation_id: String,
) -> Result<TurnBegun, String> {
    run_blocking(move || {
        let (store, _) = store_of(&root_path)?;
        let begun = store
            .begin_turn(&conversation_id)
            .map_err(|error| error.to_string())?;
        log::info!(
            "agent undo snapshot: {} files, {} read, {} bytes stored, {} ms",
            begun.cost.files,
            begun.cost.read_files,
            begun.cost.stored_bytes,
            begun.elapsed_ms
        );
        Ok(begun)
    })
    .await
}

#[tauri::command]
pub(crate) async fn agent_undo_close_group(
    root_path: String,
    conversation_id: String,
    turn_id: String,
    join_latest: bool,
) -> Result<usize, String> {
    run_blocking(move || {
        let (store, _) = store_of(&root_path)?;
        store
            .close_group(&conversation_id, &turn_id, join_latest)
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub(crate) async fn agent_undo_end_turn(
    root_path: String,
    conversation_id: String,
    turn_id: String,
    join_latest: bool,
) -> Result<(), String> {
    run_blocking(move || {
        let (store, _) = store_of(&root_path)?;
        store
            .end_turn(&conversation_id, &turn_id, join_latest)
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub(crate) async fn agent_undo_changes(
    root_path: String,
    conversation_id: String,
) -> Result<ConversationChanges, String> {
    run_blocking(move || {
        let (store, _) = store_of(&root_path)?;
        store
            .changes(&conversation_id)
            .map_err(|error| error.to_string())
    })
    .await
}

/// Puts back one write group, or with no `group_id` every group of the conversation still standing.
#[tauri::command]
pub(crate) async fn agent_undo_undo(
    root_path: String,
    conversation_id: String,
    group_id: Option<String>,
) -> Result<UndoOutcome, String> {
    run_blocking(move || {
        let (store, root) = store_of(&root_path)?;
        let writer = PersonWriter {
            root_path: root.to_string_lossy().into_owned(),
        };
        store
            .undo(&conversation_id, group_id.as_deref(), &writer)
            .map_err(|error| error.to_string())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::grants::EnforcedScope;

    /// A rename that emptied a folder is put back through the person's writer, which must make the
    /// folder again and delete the file the turn created.
    #[test]
    fn the_person_s_writer_puts_back_a_file_whose_folder_the_turn_removed() {
        let base = std::env::temp_dir().join(format!("atlas-agent-undo-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let stores = base.join("stores");
        std::fs::create_dir_all(base.join("vault/notes")).unwrap();
        let vault = std::fs::canonicalize(base.join("vault")).unwrap();
        std::fs::write(vault.join("notes/a.md"), "before\n").unwrap();
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        let store = UndoStore::new(&stores, &vault);
        let turn = store.begin_turn("writer").unwrap().turn_id;
        std::fs::remove_dir_all(vault.join("notes")).unwrap();
        std::fs::write(vault.join("a.md"), "before\n").unwrap();
        store.end_turn("writer", &turn, false).unwrap();

        let writer = PersonWriter {
            root_path: vault.to_string_lossy().into_owned(),
        };
        let outcome = store.undo("writer", None, &writer).unwrap();
        assert_eq!(outcome.restored.len(), 1);
        assert_eq!(
            std::fs::read_to_string(vault.join("notes/a.md")).unwrap(),
            "before\n"
        );
        assert!(!vault.join("a.md").exists());
        std::fs::remove_dir_all(base).ok();
    }
}
