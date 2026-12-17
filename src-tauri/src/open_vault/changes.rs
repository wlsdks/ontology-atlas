//! What the folder watcher saw, handed to every window that holds the folder. The batch goes from
//! one part of this process to another: no page relays it.

use std::path::Path;

use open_folder::PathBatch;

use super::session::HeldFolders;
use crate::vault::watch::VaultChangeBatch;

/// The watcher's own cap (`vault/watch.rs`), kept for batches joined while a folder is read.
const BATCH_MAX_PATHS: usize = 10_000;

/// Adds `next` to a batch no one has read yet, so a folder behind its watcher catches up in one
/// read and one revision.
pub(super) fn join(waiting: &mut PathBatch, next: PathBatch) {
    waiting.rescan |= next.rescan;
    waiting.paths.extend(next.paths);
    if waiting.rescan || waiting.paths.len() > BATCH_MAX_PATHS {
        waiting.rescan = true;
        waiting.paths.clear();
    }
}

impl HeldFolders {
    /// Called on the watcher's thread; the reading is the read pool's.
    #[expect(
        dead_code,
        reason = "the watcher calls it once the app opens its folder with `open_vault_start`"
    )]
    pub(crate) fn folder_changed(&self, batch: &VaultChangeBatch) {
        let changed = PathBatch {
            paths: batch
                .changes
                .iter()
                .map(|change| change.path.clone())
                .collect(),
            rescan: batch.rescan,
        };
        self.tell(Path::new(&batch.root), &changed);
    }
}
