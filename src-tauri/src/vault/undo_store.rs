//! Where the copies an undo restores are kept, one store for each vault, and the way a person's own
//! write tells its vault's store, so no agent turn counts it as the agent's.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use agent_undo::{EveryMark, MarkedBy, MarkedStore, TurnBegun, UndoStore};
use turn_judge::Copies;

use super::scope::{canonical_root, normalize_relative_path};

static STORES_ROOT: OnceLock<PathBuf> = OnceLock::new();

/// Where every vault's store goes: `<app data>/agent-undo`. Set once at launch.
pub(crate) fn initialize(stores_root: PathBuf) {
    let _ = STORES_ROOT.set(stores_root);
}

pub(crate) fn stores_root() -> Result<&'static Path, String> {
    STORES_ROOT
        .get()
        .map(PathBuf::as_path)
        .ok_or_else(|| "store-unavailable".to_string())
}

pub(crate) fn store_of(root_path: &str) -> Result<(UndoStore, PathBuf), String> {
    let root = canonical_root(root_path)?;
    Ok((UndoStore::new(stores_root()?, &root), root))
}

/// The snapshot a turn starts with.
pub(crate) fn begin_turn(
    root_path: &str,
    conversation_id: &str,
    writes_through_app: bool,
) -> Result<(UndoStore, TurnBegun), String> {
    let (store, _) = store_of(root_path)?;
    let begun = store
        .begin_turn(conversation_id, writes_through_app)
        .map_err(|error| error.to_string())?;
    log::info!(
        "agent undo snapshot: {} files, {} read, {} bytes stored, {} ms",
        begun.cost.files,
        begun.cost.read_files,
        begun.cost.stored_bytes,
        begun.elapsed_ms
    );
    Ok((store, begun))
}

/// Whether the store copies each of `files`, absolute or below the vault, so a write of it applied
/// without a card can be undone. A path outside the vault, or one that cannot be judged, is not.
pub(crate) fn copied_files<File: AsRef<str>>(
    root_path: &str,
    files: &[File],
) -> Result<Vec<bool>, String> {
    let (store, root) = store_of(root_path)?;
    let is_copied = |file: &File| {
        vault_relative(root_path, &root, file.as_ref())
            .is_some_and(|relative| store.tracks(&relative))
    };
    Ok(files.iter().map(is_copied).collect())
}

/// [`copied_files`] of one write. A vault that is no longer granted has no store to ask.
pub(crate) fn copies_of<File: AsRef<str>>(root_path: &str, files: &[File]) -> Copies {
    match copied_files(root_path, files) {
        Ok(copied) if !copied.is_empty() && copied.iter().all(|is_copied| *is_copied) => {
            Copies::EveryFile
        }
        _ => Copies::NotEvery,
    }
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

/// The stores' place and `root` at its real path. The folder may be gone, so the path names the
/// store and is not checked against the grants.
fn store_place(root: &Path) -> Option<(&'static Path, PathBuf)> {
    let root = crate::verbatim::as_once_canonical(root);
    Some((stores_root().ok()?, root))
}

/// A folder taken off the app's folder list loses its store with its index.
pub(crate) fn forget(root: &Path) -> Result<(), String> {
    store_place(root).map_or(Ok(()), |(stores, root)| {
        UndoStore::forget(stores, &root).map_err(|error| error.to_string())
    })
}

/// As [`forget`], of a place that now leads to another folder, whose store stays.
pub(crate) fn forget_at(place: &Path) -> Result<(), String> {
    stores_root().map_or(Ok(()), |stores| {
        UndoStore::forget(stores, place).map_err(|error| error.to_string())
    })
}

/// Every folder left the list: no row is there to delete a store by.
pub(crate) fn forget_every() -> Result<(), String> {
    stores_root().map_or(Ok(()), |stores| {
        UndoStore::forget_every(stores).map_err(|error| error.to_string())
    })
}

/// Marks every store before every folder leaves the list, so a launch can delete what
/// [`forget_every`] could not. One that takes no mark is left to that deletion alone.
pub(crate) fn mark_every() -> Option<EveryMark> {
    let (marks, marked) = UndoStore::mark_every(stores_root().ok()?);
    if let Err(error) = marked {
        log::warn!("no launch deletes an undo store that could not be marked: {error}");
    }
    Some(marks)
}

/// The folders are still on the list.
pub(crate) fn unmark_every(marks: Option<EveryMark>) {
    if let Some(Err(error)) = marks.map(EveryMark::take_back) {
        log::warn!("the marks of a clearing that failed stay until the next launch: {error}");
    }
}

/// Whether a store that [`forget_every`] was to delete is still there, or nobody can tell.
pub(crate) fn is_clearing_unfinished() -> bool {
    stores_root().is_ok_and(|stores| UndoStore::is_clearing_unfinished(stores).unwrap_or(true))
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
/// folders the launch grants that no list holds: only clearing everything says that theirs goes. While
/// the list cannot be read nothing goes.
pub(crate) fn finish_removals(spared: &[PathBuf]) {
    let Ok(stores) = stores_root() else { return };
    let settled = UndoStore::settle_marked(stores, |root, by| {
        let is_spared = |root: &Path| {
            spared
                .iter()
                .any(|kept| confined_files::is_within(kept, root))
        };
        match (
            root.map(|root| (root, super::grants::is_on_the_list(root))),
            by,
        ) {
            (Some((_, Some(true))), _) => MarkedStore::Keep,
            (_, MarkedBy::Everything) if super::grants::is_list_readable() => MarkedStore::Delete,
            (Some((root, Some(false))), MarkedBy::Folder) if !is_spared(root) => {
                MarkedStore::Delete
            }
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
pub(crate) fn store_key(relative_path: &str) -> Option<String> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_outside_the_vault_is_never_copied() {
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
}
