//! What the folder watcher saw, handed to every window that holds the folder. The batch goes from
//! one part of this process to another: no page relays it.

use std::path::Path;

use open_folder::PathBatch;

use super::session::HeldFolders;
use granted_vault::VaultChangeBatch;

/// The watcher's own cap (`granted-vault/src/watch.rs`), kept for batches joined while a folder is read.
const BATCH_MAX_PATHS: usize = 10_000;

/// Adds `next` to a batch no one has read yet, so a folder behind its watcher catches up in one
/// read and one revision.
pub(super) fn join(waiting: &mut PathBatch, next: PathBatch) {
    waiting.rescan |= next.rescan;
    waiting.paths.extend(next.paths);
    waiting.own_writes.extend(next.own_writes);
    if waiting.rescan || waiting.paths.len() > BATCH_MAX_PATHS {
        waiting.rescan = true;
        waiting.paths.clear();
    }
}

impl HeldFolders {
    /// Called on the watcher's thread with the canonical folder it watches; the reading is the
    /// folder pool's. A batch past the watcher's cap comes as a rescan, which the folder answers
    /// with `reset` under a new revision.
    pub(crate) fn folder_changed(&self, root: &Path, batch: &VaultChangeBatch) {
        let changed = PathBatch {
            paths: batch
                .changes
                .iter()
                .map(|change| change.path.clone())
                .collect(),
            rescan: batch.rescan,
            ..PathBatch::default()
        };
        self.tell(root, &changed);
    }
}
