//! The app's door to `agent-undo`: the store lives in the app's data folder, keyed by vault, and
//! every undo writes through the same confined writer a person's edit uses. The WebView names the
//! vault and the conversation; only a granted vault is scanned or written.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use agent_undo::{
    ConversationChanges, MarkedStore, TurnBegun, UndoOutcome, UndoStore, VaultWriter,
};
use confined_files::folded_name;

use crate::blocking::run_blocking;
use crate::vault::save_over::Over;
use crate::vault::scope::{canonical_root, normalize_relative_path};
use crate::vault::write::{
    ensure_vault_directory_blocking, remove_vault_entry_blocking, vault_path_exists_blocking,
    write_vault_bytes_blocking,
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

/// The stores' place and `root` at its real path. The folder may be gone, so the path names the
/// store and is not checked against the grants.
fn store_place(root: &Path) -> Option<(&'static Path, PathBuf)> {
    let root = crate::verbatim::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    Some((stores_root().ok()?, root))
}

/// A folder taken off the app's folder list loses its store with its index.
pub(crate) fn forget(root: &Path) -> Result<(), String> {
    store_place(root).map_or(Ok(()), |(stores, root)| {
        UndoStore::forget(stores, &root).map_err(|error| error.to_string())
    })
}

/// Marks the store of a folder about to leave the list, so a launch can end a removal that a crash
/// cut short. Answers whether this call made the mark.
pub(crate) fn mark_taken_off(root: &Path) -> Result<bool, String> {
    store_place(root).map_or(Ok(false), |(stores, root)| {
        UndoStore::mark_taken_off(stores, &root).map_err(|error| error.to_string())
    })
}

/// The removal failed: the folder is still on the list.
pub(crate) fn unmark(root: &Path) {
    if let Some((stores, root)) = store_place(root)
        && let Err(error) = UndoStore::unmark(stores, &root)
    {
        log::warn!("the mark of a removal that failed stays until the next launch: {error}");
    }
}

/// Ends, once per launch, the removals a crash cut short: deletes each store that one marked and
/// whose folder the list leaves out. A store without a mark stays, whatever the list holds, as a
/// list can lose a folder nobody took off: one left by a crash of an earlier build, or by a turn
/// begun after the removal, goes when the person takes its folder off the list again. `spared` are
/// folders the launch grants that no list holds.
pub(crate) fn finish_removals(spared: &[PathBuf]) {
    let Ok(stores) = stores_root() else { return };
    let settled = UndoStore::settle_marked(stores, |root| {
        let is_spared = spared
            .iter()
            .any(|kept| confined_files::is_within(kept, root));
        match crate::vault::grants::is_on_the_list(root) {
            Some(true) => MarkedStore::Keep,
            Some(false) if !is_spared => MarkedStore::Delete,
            _ => MarkedStore::Leave,
        }
    });
    if let Err(error) = settled {
        log::warn!("the undo store of a folder off the list could not be deleted: {error}");
    }
}

/// The person chose a folder, perhaps one they took off the list during a turn still open.
pub(crate) fn chosen_again(root: &Path) {
    if let Ok(stores) = stores_root()
        && let Err(error) = UndoStore::chosen_again(stores, root)
    {
        log::warn!("a folder chosen again keeps the mark of its removal: {error}");
    }
}

/// The folder `root`'s store goes in, under `stores` unless another test set the place first.
#[cfg(test)]
pub(crate) fn test_store_folder(stores: &Path, root: &Path) -> PathBuf {
    initialize(stores.join("agent-undo"));
    stores_root().unwrap().join(vault_index::vault_key(root))
}

/// The vault-relative path as the store keys it: normal components joined by `/`.
fn store_key(relative_path: &str) -> Option<String> {
    let relative = normalize_relative_path(relative_path).ok()?;
    let parts: Vec<String> = relative
        .components()
        .map(|part| part.as_os_str().to_string_lossy().into_owned())
        .collect();
    (!parts.is_empty()).then(|| parts.join("/"))
}

/// Runs a person's write command (`write`) so the open agent turn, if any, leaves it out of its
/// groups; an `Err` says it changed nothing. A vault without a store, or a path the store cannot
/// name, just writes.
pub(crate) fn person_write<T, E>(
    root_path: &str,
    relative_path: &str,
    write: impl FnOnce() -> Result<T, E>,
) -> Result<T, E> {
    match (store_of(root_path), store_key(relative_path)) {
        (Ok((store, _)), Some(relative)) => store.person_write(&relative, write),
        _ => write(),
    }
}

/// A reload never sends the end of a turn its page began.
pub(crate) fn end_open_turns() {
    if let Ok(stores) = stores_root()
        && let Err(error) = UndoStore::end_open_turns(stores)
    {
        log::warn!("the undo store of a folder off the list could not be deleted: {error}");
    }
}

/// Neither does a quit: what the agent wrote since its last group closed would be in no list and
/// behind no Undo after the next launch. The scan runs within the exit's bounded wait.
pub(crate) fn end_open_turns_on_exit() {
    crate::blocking::start_blocking(end_open_turns);
}

/// Puts files back through the person's confined writer, byte for byte and with the mode the
/// file had: a note saved in another encoding comes back as it was.
struct PersonWriter {
    root_path: String,
    /// Documents the page's editor holds unsaved words for, as `document_key` spells them.
    unsaved: HashSet<String>,
}

/// A document as every spelling of it reads: without `.md`, and folded, since the disk may give a
/// Korean name in parts where the editor has it whole.
fn document_key(path: &str) -> String {
    folded_name(path.strip_suffix(".md").unwrap_or(path))
}

impl VaultWriter for PersonWriter {
    fn write(
        &self,
        path: &str,
        bytes: &[u8],
        mode: Option<u32>,
        replaces: Option<&[u8]>,
    ) -> Result<(), String> {
        if let Some((folder, _)) = path.rsplit_once('/') {
            ensure_vault_directory_blocking(&self.root_path, folder)?;
        }
        write_vault_bytes_blocking(
            self.root_path.clone(),
            path.to_string(),
            bytes,
            mode,
            replaces.map_or(Over::NewFile, Over::Bytes),
        )
    }

    fn remove(&self, path: &str, replaces: &[u8]) -> Result<(), String> {
        if !vault_path_exists_blocking(&self.root_path, path, "file")? {
            return Ok(());
        }
        remove_vault_entry_blocking(
            self.root_path.clone(),
            path.to_string(),
            Over::Bytes(replaces),
        )
    }

    fn holds_unsaved_words(&self, path: &str) -> bool {
        self.unsaved.contains(&document_key(path))
    }
}

/// The snapshot a turn starts with. An error means the turn has no undo and asks for every write.
/// `writes_through_app` says the agent writes through the app's own write commands (the API-key
/// agent), so those writes are its own rather than a person's.
#[tauri::command]
pub(crate) async fn agent_undo_begin_turn(
    root_path: String,
    conversation_id: String,
    writes_through_app: bool,
) -> Result<TurnBegun, String> {
    run_blocking(move || {
        let (store, _) = store_of(&root_path)?;
        let begun = store
            .begin_turn(&conversation_id, writes_through_app)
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

/// Whether each path, absolute or below the vault, is a file the store copies, so a write of it
/// applied without a card can be undone. A path outside the vault, or one that cannot be judged,
/// is not.
#[tauri::command]
pub(crate) async fn agent_undo_tracks(
    root_path: String,
    paths: Vec<String>,
) -> Result<Vec<bool>, String> {
    run_blocking(move || {
        let (store, root) = store_of(&root_path)?;
        Ok(paths
            .iter()
            .map(|path| {
                vault_relative(&root_path, &root, path)
                    .is_some_and(|relative| store.tracks(&relative))
            })
            .collect())
    })
    .await
}

/// `path` below the vault, `/` separated, or `None` when it names a place outside it.
fn vault_relative(root_path: &str, root: &Path, path: &str) -> Option<String> {
    let candidate = Path::new(path);
    if !candidate.is_absolute() {
        return store_key(path);
    }
    let below = candidate
        .strip_prefix(root)
        .or_else(|_| candidate.strip_prefix(root_path))
        .ok()?;
    store_key(&below.to_string_lossy())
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
/// `unsaved` names the documents the editor holds words for; a file a turn made stays under them.
#[tauri::command]
pub(crate) async fn agent_undo_undo(
    root_path: String,
    conversation_id: String,
    group_id: Option<String>,
    unsaved: Vec<String>,
) -> Result<UndoOutcome, String> {
    run_blocking(move || {
        let (store, root) = store_of(&root_path)?;
        let writer = PersonWriter {
            root_path: root.to_string_lossy().into_owned(),
            unsaved: unsaved.iter().map(|path| document_key(path)).collect(),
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
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-agent-undo");
        let stores = base.join("stores");
        std::fs::create_dir_all(base.join("vault/notes")).unwrap();
        let vault = crate::verbatim::canonicalize(base.join("vault")).unwrap();
        std::fs::write(vault.join("notes/a.md"), "before\n").unwrap();
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        let store = UndoStore::new(&stores, &vault);
        let turn = store.begin_turn("writer", false).unwrap().turn_id;
        std::fs::remove_dir_all(vault.join("notes")).unwrap();
        std::fs::write(vault.join("a.md"), "before\n").unwrap();
        store.end_turn("writer", &turn, false).unwrap();

        let writer = PersonWriter {
            root_path: vault.to_string_lossy().into_owned(),
            unsaved: HashSet::new(),
        };
        let outcome = store.undo("writer", None, &writer).unwrap();
        assert_eq!(outcome.restored.len(), 1);
        assert_eq!(
            std::fs::read_to_string(vault.join("notes/a.md")).unwrap(),
            "before\n"
        );
        assert!(!vault.join("a.md").exists());
    }

    /// Bytes that are not UTF-8 and a `0600` mode come back as they were, through the confined
    /// writer an undo uses.
    #[cfg(unix)]
    #[test]
    fn the_person_s_writer_puts_back_exact_bytes_with_their_mode() {
        use std::os::unix::fs::PermissionsExt;
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-agent-undo-bytes");
        std::fs::create_dir_all(base.join("vault")).unwrap();
        let vault = crate::verbatim::canonicalize(base.join("vault")).unwrap();
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        let writer = PersonWriter {
            root_path: vault.to_string_lossy().into_owned(),
            unsaved: HashSet::new(),
        };
        writer
            .write(
                "notes/latin.md",
                &[0x63, 0x61, 0x66, 0xe9, 0x0a],
                Some(0o600),
                None,
            )
            .unwrap();
        let path = vault.join("notes/latin.md");
        assert_eq!(
            std::fs::read(&path).unwrap(),
            [0x63, 0x61, 0x66, 0xe9, 0x0a]
        );
        assert_eq!(
            std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }

    /// A save another program made after the undo looked at the file is kept: the write is refused
    /// unless the file holds what it was told it replaces.
    #[test]
    fn the_person_s_writer_leaves_a_file_that_is_not_what_it_replaces() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let vault = crate::verbatim::canonicalize(base_temp.path()).unwrap();
        std::fs::write(vault.join("a.md"), "saved meanwhile\n").unwrap();
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        let writer = PersonWriter {
            root_path: vault.to_string_lossy().into_owned(),
            unsaved: HashSet::new(),
        };
        for replaces in [Some(&b"the agent's\n"[..]), None] {
            writer
                .write("a.md", b"before\n", None, replaces)
                .unwrap_err();
            assert_eq!(
                std::fs::read_to_string(vault.join("a.md")).unwrap(),
                "saved meanwhile\n"
            );
        }
        writer
            .write("a.md", b"before\n", None, Some(b"saved meanwhile\n"))
            .unwrap();
        assert_eq!(
            std::fs::read_to_string(vault.join("a.md")).unwrap(),
            "before\n"
        );
    }

    /// A person's save through the app's command during an open turn stays after undo.
    #[test]
    fn a_save_through_the_person_s_command_is_left_out_of_the_turn() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-agent-undo-person");
        std::fs::create_dir_all(base.join("vault")).unwrap();
        let vault = crate::verbatim::canonicalize(base.join("vault")).unwrap();
        std::fs::write(vault.join("a.md"), "before\n").unwrap();
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        initialize(base.join("stores"));
        let root_path = vault.to_string_lossy().into_owned();
        let (store, _) = store_of(&root_path).unwrap();
        let turn = store.begin_turn("saving", false).unwrap().turn_id;
        person_write(&root_path, "./a.md", || {
            crate::vault::write::write_vault_text_file_blocking(
                root_path.clone(),
                "a.md".into(),
                "the person's\n",
                Over::Bytes(b"before\n"),
            )
        })
        .unwrap();
        std::fs::write(vault.join("b.md"), "the agent's\n").unwrap();
        store.end_turn("saving", &turn, false).unwrap();
        let writer = PersonWriter {
            root_path,
            unsaved: HashSet::new(),
        };
        store.undo("saving", None, &writer).unwrap();
        assert_eq!(
            std::fs::read_to_string(vault.join("a.md")).unwrap(),
            "the person's\n"
        );
        assert!(!vault.join("b.md").exists());
    }

    /// Every command that found the agent's bytes there and wrote nothing leaves them the turn's.
    #[test]
    fn a_refused_command_leaves_the_agent_s_files_the_turn_s_to_undo() {
        use tauri::async_runtime::block_on;

        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-agent-undo-refused");
        std::fs::create_dir_all(base.join("vault")).unwrap();
        let vault = crate::verbatim::canonicalize(base.join("vault")).unwrap();
        for name in ["saved.md", "removed.md"] {
            std::fs::write(vault.join(name), "before\n").unwrap();
        }
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        initialize(base.join("stores"));
        let root_path = vault.to_string_lossy().into_owned();
        let (store, _) = store_of(&root_path).unwrap();
        let turn = store.begin_turn("refusing", false).unwrap().turn_id;
        for name in ["saved.md", "removed.md", "created.md"] {
            std::fs::write(vault.join(name), "the agent's\n").unwrap();
        }
        let over = || crate::vault::save_over::SaveOver::Text("before\n".into());
        block_on(crate::vault::write::write_vault_text_file(
            root_path.clone(),
            "saved.md".into(),
            "the person's\n".into(),
            over(),
        ))
        .unwrap_err();
        block_on(crate::vault::write::remove_vault_entry(
            root_path.clone(),
            "removed.md".into(),
            over(),
        ))
        .unwrap_err();
        let created = block_on(crate::vault::create::create_vault_text_file(
            root_path.clone(),
            "created.md".into(),
            "the person's\n".into(),
        ));
        assert_eq!(created, Ok(false));
        store.end_turn("refusing", &turn, false).unwrap();
        store
            .undo(
                "refusing",
                None,
                &PersonWriter {
                    root_path,
                    unsaved: HashSet::new(),
                },
            )
            .unwrap();
        let left = |name: &str| std::fs::read_to_string(vault.join(name)).ok();
        assert_eq!(left("saved.md").as_deref(), Some("before\n"));
        assert_eq!(left("removed.md").as_deref(), Some("before\n"));
        assert_eq!(left("created.md"), None);
    }

    #[test]
    fn a_path_outside_the_vault_is_never_tracked() {
        // An absolute path is spelled per platform: `/vault` is not absolute on Windows.
        let (vault, inside, elsewhere) = if cfg!(windows) {
            (r"C:\vault", r"C:\vault\notes\a.md", r"C:\elsewhere\a.md")
        } else {
            ("/vault", "/vault/notes/a.md", "/elsewhere/a.md")
        };
        let root = Path::new(vault);
        assert_eq!(
            vault_relative(vault, root, inside).as_deref(),
            Some("notes/a.md")
        );
        assert_eq!(
            vault_relative(vault, root, "notes/a.md").as_deref(),
            Some("notes/a.md")
        );
        assert_eq!(vault_relative(vault, root, elsewhere), None);
        assert_eq!(vault_relative(vault, root, "../a.md"), None);
    }

    /// The page lists what it was last told, and a turn whose last scan failed is on no list, so the
    /// store asks once it has recorded that turn too.
    #[test]
    fn a_file_the_turn_made_stays_while_the_editor_holds_words_for_it() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-agent-undo-unsaved");
        let stores = base.join("stores");
        std::fs::create_dir_all(base.join("vault")).unwrap();
        let vault = crate::verbatim::canonicalize(base.join("vault")).unwrap();
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        let store = UndoStore::new(&stores, &vault);
        let turn = store.begin_turn("writer", false).unwrap().turn_id;
        // As some Mac tools write it: the syllables in parts.
        let in_parts = "\u{1100}\u{1167}\u{11af}\u{110c}\u{1165}\u{11bc}.md";
        std::fs::write(vault.join(in_parts), "made\n").unwrap();
        std::fs::write(vault.join("other.md"), "made\n").unwrap();
        store.end_turn("writer", &turn, false).unwrap();

        let writer = |unsaved: &[&str]| PersonWriter {
            root_path: vault.to_string_lossy().into_owned(),
            unsaved: unsaved.iter().map(|path| document_key(path)).collect(),
        };
        let held = store
            .undo("writer", None, &writer(&["\u{acb0}\u{c815}"]))
            .unwrap();
        assert!(held.restored.is_empty());
        let reasons: Vec<agent_undo::HeldBack> = held
            .refused
            .iter()
            .flat_map(|group| group.files.iter().map(|file| file.reason))
            .collect();
        assert_eq!(
            reasons,
            [agent_undo::HeldBack::Unsaved],
            "no one edited the file itself"
        );
        assert!(vault.join(in_parts).exists() && vault.join("other.md").exists());

        let done = store.undo("writer", None, &writer(&[])).unwrap();
        assert_eq!(done.restored.len(), 1);
        assert!(!vault.join(in_parts).exists());
    }
}
