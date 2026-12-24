//! What a folder taken off the app's list during a turn leaves of its store. The turn is not cut
//! off, so the deletion waits for its end; a folder chosen again before then keeps that turn's undo
//! and nothing from before it.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use confined_files::fault_points::{Operation, perform, perform_read};
use confined_files::is_within;

use super::kept_files::{ROOT_FILE, RecordedRoot};
use super::state::{Guard, OpenTurn, StateCell, VaultState, known_under, lock, states};
use super::{CONVERSATIONS_FOLDER, UndoStore};
use crate::durable_write::write_durably;
use crate::undo_error::UndoError;

/// Beside a store whose vault is being taken off the list, until the store goes or the vault stays.
/// It alone tells a launch that the person wanted the store deleted: a list can lose a vault that
/// nobody took off.
const TAKEN_OFF_FILE: &str = "taken-off-the-list";

/// What that file holds when the person cleared everything. It is empty for one folder.
const EVERYTHING: &[u8] = b"everything";

/// What the person took off the list when a store was marked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MarkedBy {
    Folder,
    Everything,
}

/// The marks one [`UndoStore::mark_every`] made, each with the one it replaced.
#[must_use = "a clearing that failed takes its marks back"]
pub struct EveryMark(Vec<(PathBuf, Option<MarkedBy>)>);

impl EveryMark {
    /// Nothing was cleared: every store is as it was marked before.
    pub fn take_back(self) -> Result<(), UndoError> {
        let mut taken_back = Ok(());
        for (dir, before) in self.0 {
            let done = match before {
                None => remove_mark(&dir),
                Some(by) => write_mark(&dir, by),
            };
            taken_back = taken_back.and(done);
        }
        taken_back
    }
}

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

/// What a launch does with a store a removal marked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MarkedStore {
    /// The vault is on the list: the removal never reached it.
    Keep,
    /// The vault is off the list.
    Delete,
    /// Nobody can tell now; the mark stays.
    Leave,
}

fn mark_of(dir: &Path) -> io::Result<Option<MarkedBy>> {
    Ok(
        unless_gone(fs::read(dir.join(TAKEN_OFF_FILE)))?.map(|text| {
            if text == EVERYTHING {
                MarkedBy::Everything
            } else {
                MarkedBy::Folder
            }
        }),
    )
}

fn write_mark(dir: &Path, by: MarkedBy) -> Result<(), UndoError> {
    let text = match by {
        MarkedBy::Folder => b"".as_slice(),
        MarkedBy::Everything => EVERYTHING,
    };
    write_durably(&dir.join(TAKEN_OFF_FILE), text)?;
    Ok(())
}

fn remove_mark(dir: &Path) -> Result<(), UndoError> {
    let mark = dir.join(TAKEN_OFF_FILE);
    match perform(Operation::Remove, &mark, || fs::remove_file(&mark)) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error.into()),
        _ => Ok(()),
    }
}

/// The marked stores under `stores_root`.
fn marked_under(stores_root: &Path) -> Result<Vec<(PathBuf, MarkedBy)>, UndoError> {
    let stores = stores_under(stores_root)?.into_iter();
    Ok(stores
        .filter_map(|dir| {
            let by = mark_of(&dir).ok()??;
            Some((dir, by))
        })
        .collect())
}

/// The vault a store says plainly it is of.
fn vault_of(dir: &Path) -> Option<PathBuf> {
    match RecordedRoot::read(dir) {
        Ok(RecordedRoot::Own(root)) => Some(root),
        _ => None,
    }
}

/// As [`stores_under`], for what the person says of every store: a store folder that is a link is
/// refused, as what lies behind it may not be Atlas's.
fn every_store_under(stores_root: &Path) -> Result<Vec<PathBuf>, UndoError> {
    refuse_link(stores_root)?;
    stores_under(stores_root)
}

fn refuse_link(dir: &Path) -> io::Result<()> {
    match unless_gone(fs::symlink_metadata(dir))? {
        Some(found) if found.is_symlink() => Err(io::Error::other(
            "a link stands where Atlas keeps undo copies",
        )),
        _ => Ok(()),
    }
}

/// The folders under `stores_root` that have the form of a store, whatever their files say.
fn stores_under(stores_root: &Path) -> Result<Vec<PathBuf>, UndoError> {
    let folders = match perform_read(stores_root, || fs::read_dir(stores_root)) {
        Ok(folders) => folders,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.into()),
    };
    let mut stores = Vec::new();
    for folder in folders {
        let dir = folder?.path();
        if vault_index::named_by_key(&dir) {
            stores.push(dir);
        }
    }
    Ok(stores)
}

/// Deletes the folder `dir` of a store. The mark and the file that says whose it is go last, so a
/// deletion cut short leaves a store the next launch can end. Another program may delete an entry
/// first: the others still go.
fn remove_folder(dir: &Path) -> io::Result<()> {
    refuse_link(dir)?;
    let Some(entries) = unless_gone(fs::read_dir(dir))? else {
        return Ok(());
    };
    for entry in entries {
        let entry = entry?;
        if [ROOT_FILE, TAKEN_OFF_FILE]
            .iter()
            .any(|kept| entry.file_name() == *kept)
        {
            continue;
        }
        let path = entry.path();
        let Some(kind) = unless_gone(entry.file_type())? else {
            continue;
        };
        unless_gone(perform(Operation::Remove, &path, || {
            if kind.is_dir() {
                fs::remove_dir_all(&path)
            } else {
                fs::remove_file(&path)
            }
        }))?;
    }
    unless_gone(perform(Operation::Remove, dir, || fs::remove_dir_all(dir)))?;
    if dir.try_exists()? {
        return Err(io::Error::other("part of the store is still there"));
    }
    Ok(())
}

fn unless_gone<T>(told: io::Result<T>) -> io::Result<Option<T>> {
    match told {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        told => told.map(Some),
    }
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
    if let Err(error) = remove_folder(dir) {
        state.scan = None;
        state.content = None;
        return Err(error.into());
    }
    lock(states()).remove(dir);
    Ok(())
}

impl UndoStore {
    /// Deletes the store of a vault taken off the app's folder list. While a turn is open the store
    /// goes when that turn ends, however it ends, so the turn is not cut off midway.
    pub fn forget(stores_root: &Path, vault_root: &Path) -> Result<(), UndoError> {
        Self::forget_store(&Self::new(stores_root, vault_root).dir)
    }

    fn forget_store(dir: &Path) -> Result<(), UndoError> {
        let cell = lock(states()).entry(dir.to_path_buf()).or_default().clone();
        // A turn whose start is scanning is open only once that scan is done.
        let mut state = cell.wait_until(cell.lock(), |state| !state.scanning);
        if state.open.is_some() {
            state.removal = Removal::Store;
            return Ok(());
        }
        delete_store(dir, &cell, state)
    }

    /// Deletes every store, one that does not say whose it is too, each as [`Self::forget`] does.
    pub fn forget_every(stores_root: &Path) -> Result<(), UndoError> {
        let mut deleted = Ok(());
        for dir in every_store_under(stores_root)? {
            let done = Self::forget_store(&dir);
            deleted = deleted.and(done);
        }
        deleted
    }

    /// Marks every store before everything the person chose is cleared, so a launch can delete what
    /// [`Self::forget_every`] could not. Fails with no mark made.
    pub fn mark_every(stores_root: &Path) -> Result<EveryMark, UndoError> {
        let mut marks = EveryMark(Vec::new());
        for dir in every_store_under(stores_root)? {
            let before = mark_of(&dir)?;
            if before == Some(MarkedBy::Everything) {
                continue;
            }
            marks.0.push((dir.clone(), before));
            if let Err(why) = write_mark(&dir, MarkedBy::Everything) {
                marks.take_back()?;
                return Err(why);
            }
        }
        Ok(marks)
    }

    /// Whether a store the person cleared with everything is still there.
    pub fn is_clearing_unfinished(stores_root: &Path) -> Result<bool, UndoError> {
        let mut marked = marked_under(stores_root)?.into_iter();
        Ok(marked.any(|(_, by)| by == MarkedBy::Everything))
    }

    /// Whether this store is one [`Self::mark_every`] marked and nothing has deleted since.
    pub(super) fn is_cleared(&self) -> io::Result<bool> {
        Ok(mark_of(&self.dir)? == Some(MarkedBy::Everything))
    }

    /// The person chose the folder `picked` again: the vault's, or one around it. A turn still open
    /// since its vault left the list keeps its undo; what the removal was to delete besides goes when
    /// that turn ends. The mark of a removal goes too.
    pub fn chosen_again(stores_root: &Path, picked: &Path) -> Result<(), UndoError> {
        for (dir, cell) in known_under(stores_root) {
            let mut state = cell.lock();
            if !matches!(state.removal, Removal::Store) {
                continue;
            }
            let is_picked = vault_of(&dir).is_some_and(|root| is_within(picked, &root));
            if is_picked && let Some(open) = state.open.clone() {
                state.removal = Removal::AllBut(open);
            }
        }
        let mut unmarked = Ok(());
        for (dir, _) in marked_under(stores_root)? {
            if vault_of(&dir).is_some_and(|root| is_within(picked, &root)) {
                let done = remove_mark(&dir);
                unmarked = unmarked.and(done);
            }
        }
        unmarked
    }

    /// Marks the store as one whose vault is being taken off the list, before the list is written.
    /// Answers whether this call made the mark; there is none to make without a store.
    pub fn mark_taken_off(stores_root: &Path, vault_root: &Path) -> Result<bool, UndoError> {
        let dir = Self::new(stores_root, vault_root).dir;
        if !dir.try_exists()? || mark_of(&dir)?.is_some() {
            return Ok(false);
        }
        write_mark(&dir, MarkedBy::Folder)?;
        Ok(true)
    }

    /// Takes the mark of [`Self::mark_taken_off`] off again: the vault stays on the list.
    pub fn unmark(stores_root: &Path, vault_root: &Path) -> Result<(), UndoError> {
        remove_mark(&Self::new(stores_root, vault_root).dir)
    }

    /// Ends what a crash cut short: does with each marked store under `stores_root` what `decide`
    /// says of its vault. A store without a mark stays. One that does not say plainly whose it is goes
    /// only when the person cleared everything.
    pub fn settle_marked(
        stores_root: &Path,
        decide: impl Fn(&Path, MarkedBy) -> MarkedStore,
    ) -> Result<(), UndoError> {
        let mut settled = Ok(());
        for (dir, by) in marked_under(stores_root)? {
            let told = match (vault_of(&dir), by) {
                (Some(root), by) => decide(&root, by),
                (None, MarkedBy::Everything) => MarkedStore::Delete,
                (None, MarkedBy::Folder) => MarkedStore::Leave,
            };
            let done = match told {
                MarkedStore::Keep => remove_mark(&dir),
                MarkedStore::Leave => Ok(()),
                MarkedStore::Delete => {
                    let cell = lock(states()).entry(dir.clone()).or_default().clone();
                    let state = cell.wait_until(cell.lock(), |state| !state.scanning);
                    if state.open.is_some() {
                        continue;
                    }
                    delete_store(&dir, &cell, state)
                }
            };
            settled = settled.and(done);
        }
        settled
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
