//! Where the copies an undo restores are kept, one store for each vault, and the way a person's own
//! write tells its vault's store, so no agent turn counts it as the agent's.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use agent_undo::UndoStore;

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

/// A folder taken off the app's folder list loses its store with its index. The folder may be
/// gone, so the path names the store and is not checked against the grants.
pub(crate) fn forget(root: &Path) -> Result<(), String> {
    let Ok(stores) = stores_root() else {
        return Ok(());
    };
    let root = crate::verbatim::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    UndoStore::forget(stores, &root).map_err(|error| error.to_string())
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
