//! Tracks each folder's imports: the stop flag of one in flight, the one-copy-per-folder claim, and
//! what the last one wrote.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};

use super::import_undo::LastImport;

pub(super) fn running_imports() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    static RUNNING: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
    RUNNING.get_or_init(|| Mutex::new(HashMap::new()))
}

/// One copy into a folder at a time: two copies would race for the same free names.
pub(super) struct ImportingFolder(PathBuf);

impl ImportingFolder {
    /// The lock is released before a claim is built, since a refused claim's drop takes it again.
    pub(super) fn claim(root: PathBuf) -> Option<Self> {
        let claimed = folder_imports().importing.insert(root.clone());
        claimed.then(|| Self(root))
    }
}

impl Drop for ImportingFolder {
    fn drop(&mut self) {
        folder_imports().importing.remove(&self.0);
    }
}

/// What this process knows of the imports into each open folder.
#[derive(Default)]
pub(super) struct FolderImports {
    importing: HashSet<PathBuf>,
    /// The last import of each folder that brought in a new copy.
    pub last: HashMap<PathBuf, LastImport>,
}

pub(super) fn folder_imports() -> MutexGuard<'static, FolderImports> {
    static IMPORTING: OnceLock<Mutex<FolderImports>> = OnceLock::new();
    IMPORTING
        .get_or_init(Mutex::default)
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Stops the named import after the file it is copying; what landed stays.
#[tauri::command]
pub fn stop_source_import(import_id: String) -> bool {
    let running = running_imports()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    match running.get(&import_id) {
        Some(stop) => {
            stop.store(true, Ordering::Relaxed);
            true
        }
        None => false,
    }
}

#[cfg(test)]
mod tests;
