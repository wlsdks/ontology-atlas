//! What a folder taken off the app's list during a turn leaves of its store. The turn is not cut
//! off, so the deletion waits for its end; a folder chosen again before then keeps that turn's undo
//! and nothing from before it.

use std::fs;
use std::io;
use std::path::Path;

use confined_files::fault_points::{Operation, perform, perform_read};
use confined_files::is_within;

use super::kept_files::RecordedRoot;
use super::state::{Guard, OpenTurn, StateCell, VaultState, known_under, lock, states};
use super::{CONVERSATIONS_FOLDER, UndoStore};
use crate::undo_error::UndoError;

/// What the end of the open turn deletes.
#[derive(Default)]
pub(super) enum Removal {
    #[default]
    None,
    /// The folder is off the list.
    Store,
    /// The folder is on the list again.
    AllBut(OpenTurn),
}

/// Deletes the store in `dir` with what `cell` holds of it. One that could not be deleted is still
/// to be forgotten. The global lock is never held while waiting for a vault's lock, so it may be
/// taken under one.
pub(super) fn delete_store(
    dir: &Path,
    cell: &StateCell,
    state: Guard<'_>,
) -> Result<(), UndoError> {
    let mut state = cell.wait_until(state, |state| !state.scanning);
    match perform(Operation::Remove, dir, || fs::remove_dir_all(dir)) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => {
            state.scan = None;
            state.content = None;
            Err(error.into())
        }
        _ => {
            lock(states()).remove(dir);
            Ok(())
        }
    }
}

impl UndoStore {
    /// Deletes the store of a vault taken off the app's folder list. While a turn is open the store
    /// goes when that turn ends, however it ends, so the turn is not cut off midway.
    pub fn forget(stores_root: &Path, vault_root: &Path) -> Result<(), UndoError> {
        let store = Self::new(stores_root, vault_root);
        let cell = lock(states()).entry(store.dir.clone()).or_default().clone();
        // A turn whose start is scanning is open only once that scan is done.
        let mut state = cell.wait_until(cell.lock(), |state| !state.scanning);
        if state.open.is_some() {
            state.removal = Removal::Store;
            return Ok(());
        }
        delete_store(&store.dir, &cell, state)
    }

    /// The person chose the folder `picked` again: the vault's, or one around it. A turn still open
    /// since its vault left the list keeps its undo; what the removal was to delete besides goes when
    /// that turn ends.
    pub fn chosen_again(stores_root: &Path, picked: &Path) {
        for (dir, cell) in known_under(stores_root) {
            let mut state = cell.lock();
            if !matches!(state.removal, Removal::Store) {
                continue;
            }
            let is_picked = matches!(
                RecordedRoot::read(&dir),
                Ok(RecordedRoot::Own(root)) if is_within(picked, &root)
            );
            if is_picked && let Some(open) = state.open.clone() {
                state.removal = Removal::AllBut(open);
            }
        }
    }

    /// Deletes each store under `stores_root` whose vault `is_unlisted` names, but one with a turn
    /// open. A store that does not say plainly whose it is stays.
    pub fn delete_where(
        stores_root: &Path,
        is_unlisted: impl Fn(&Path) -> bool,
    ) -> Result<(), UndoError> {
        let folders = match perform_read(stores_root, || fs::read_dir(stores_root)) {
            Ok(folders) => folders,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(error.into()),
        };
        let mut deleted = Ok(());
        for folder in folders {
            let dir = folder?.path();
            let Ok(RecordedRoot::Own(root)) = RecordedRoot::read(&dir) else {
                continue;
            };
            let cell = lock(states()).entry(dir.clone()).or_default().clone();
            let state = cell.wait_until(cell.lock(), |state| !state.scanning);
            if state.open.is_none() && is_unlisted(&root) {
                let done = delete_store(&dir, &cell, state);
                deleted = deleted.and(done);
            }
        }
        deleted
    }

    /// Deletes every conversation's record but the kept turn's, whichever Atlas wrote it, and the
    /// copies only they named. One that fails is tried again before the next turn.
    pub(super) fn delete_all_but_the_kept_turn(
        &self,
        state: &mut VaultState,
    ) -> Result<(), UndoError> {
        let Removal::AllBut(kept) = &state.removal else {
            return Ok(());
        };
        let mut own = None;
        if let Some(mut record) = self.read_record(&kept.conversation_id)?
            && record.keep_only(kept.turn)
        {
            self.write_record(&record)?;
            own = Some(self.record_path(&kept.conversation_id));
        }
        let folder = self.dir.join(CONVERSATIONS_FOLDER);
        match perform_read(&folder, || fs::read_dir(&folder)) {
            Ok(entries) => {
                for entry in entries {
                    let path = entry?.path();
                    if own.as_ref() != Some(&path) {
                        perform(Operation::Remove, &path, || fs::remove_file(&path))?;
                    }
                }
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
        self.sweep_copies(state, &self.records()?)?;
        state.removal = Removal::None;
        Ok(())
    }
}
