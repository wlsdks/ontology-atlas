//! Undo: a write group put back whole or refused whole.

use super::state::{VaultState, now_ms};
use super::{RefusedFile, RefusedGroup, UndoOutcome, UndoStore};
use crate::content_store::ContentStore;
use crate::conversation_record::{ConversationRecord, GroupFile, WriteGroup};
use crate::held_back::{HeldBack, held_back};
use crate::undo_error::UndoError;
use crate::vault_scan::{FileVersion, current_hash, current_version};
use crate::vault_writer::VaultWriter;

/// A file an undo has put back, with what it held before that.
pub(super) struct Moved<'g> {
    file: &'g GroupFile,
    before: &'g Option<Vec<u8>>,
    held: Option<(FileVersion, Vec<u8>)>,
}

pub(super) enum StopReason {
    /// Another program changed the file after it was checked.
    Edited(String),
    Failed(UndoError),
}

pub(super) struct StoppedPutBack {
    reason: StopReason,
    /// Every file this undo had moved holds the turn's bytes again.
    all_returned: bool,
}

impl UndoStore {
    /// Puts back the group `group_id` of `conversation_id`, or with `None` every group still
    /// standing, newest first. A group is put back whole or refused whole: refused when any of its
    /// files no longer holds the bytes the turn left. Logs the store never copied (the audit and
    /// activity files) are never touched.
    pub fn undo(
        &self,
        conversation_id: &str,
        group_id: Option<&str>,
        writer: &dyn VaultWriter,
    ) -> Result<UndoOutcome, UndoError> {
        let cell = self.state();
        let state = self.settle_cut_short(&cell, cell.lock());
        if state.open.is_some() {
            return Err(UndoError::TurnRunning);
        }
        // A failed last close is recorded first, or its writes would be put back by no group.
        let (mut state, settled) = self.settle_unclosed(&cell, state);
        settled?;
        // The settling scan ran with no lock held; a turn may have opened meanwhile.
        if state.open.is_some() {
            return Err(UndoError::TurnRunning);
        }
        let mut record = self
            .read_record(conversation_id)?
            .ok_or(UndoError::UnknownConversation)?;
        let targets: Vec<usize> = match group_id {
            Some(id) => vec![
                record
                    .groups
                    .iter()
                    .position(|group| group.id == id)
                    .ok_or(UndoError::UnknownGroup)?,
            ],
            None => (0..record.groups.len()).rev().collect(),
        };
        self.load_scan(&mut state);
        let content = self.content(&mut state);
        let mut restored = Vec::new();
        let mut refused = Vec::new();
        let mut stopped = None;
        for index in targets {
            let Some(id) = record
                .groups
                .get(index)
                .filter(|group| group.undone_at_ms.is_none())
                .map(|group| group.id.clone())
            else {
                continue;
            };
            match self.undo_group(&state, &mut record, index, &content, writer) {
                Ok(files) if files.is_empty() => restored.push(id),
                Ok(files) => refused.push(RefusedGroup { id, files }),
                Err(error) => {
                    stopped = Some(error);
                    break;
                }
            }
        }
        record.updated_at_ms = now_ms();
        // Written when an undo stopped too: the groups already back are undone, whatever came after.
        let written = self.write_record(&record);
        if let Some(error) = stopped.or_else(|| written.err()) {
            let some_files_moved =
                !restored.is_empty() || record.groups.iter().any(WriteGroup::is_half_undone);
            return Err(if some_files_moved {
                UndoError::Partway(Box::new(error))
            } else {
                error
            });
        }
        let changes = self.changes_locked(&mut state, &record)?;
        Ok(UndoOutcome {
            restored,
            refused,
            changes,
        })
    }

    /// Puts back the group at `index` whole, or names the files that hold it back, which leave it as
    /// it stands. The record says the undo began before the first file moves, so an undo cut short (the
    /// app closed, the power went) is finished by the next press instead of being refused as edited.
    fn undo_group(
        &self,
        state: &VaultState,
        record: &mut ConversationRecord,
        index: usize,
        content: &ContentStore,
        writer: &dyn VaultWriter,
    ) -> Result<Vec<RefusedFile>, UndoError> {
        let Some(group) = record.groups.get(index).cloned() else {
            return Err(UndoError::UnknownGroup);
        };
        let mut refused = Vec::new();
        for file in &group.files {
            let unsaved = || {
                (file.before.is_none() && writer.holds_unsaved_words(&file.path))
                    .then_some(HeldBack::Unsaved)
            };
            if let Some(reason) =
                held_back(&self.root, state.scan.as_deref(), record, index, file)?.or_else(unsaved)
            {
                refused.push(RefusedFile {
                    path: file.path.clone(),
                    reason,
                });
            }
        }
        if !refused.is_empty() {
            return Ok(refused);
        }
        // Every copy is read before any file moves, so a damaged one refuses the group untouched.
        let befores = group
            .files
            .iter()
            .map(|file| {
                file.before
                    .as_deref()
                    .map(|hash| content.get(hash))
                    .transpose()
            })
            .collect::<Result<Vec<_>, _>>()?;
        let mark = |record: &mut ConversationRecord, began: Option<i64>, undone: Option<i64>| {
            if let Some(group) = record.groups.get_mut(index) {
                group.undo_began_at_ms = began;
                group.undone_at_ms = undone;
            }
        };
        if !group.is_half_undone() {
            mark(record, Some(now_ms()), None);
            if let Err(error) = self.write_record(record) {
                mark(record, None, None);
                return Err(error);
            }
        }
        match self.put_back(&group, &befores, writer) {
            Ok(()) => {
                mark(record, None, Some(now_ms()));
                Ok(Vec::new())
            }
            Err(stopped) => {
                if stopped.all_returned && !group.is_half_undone() {
                    mark(record, None, None);
                }
                match stopped.reason {
                    StopReason::Edited(path) if stopped.all_returned => Ok(vec![RefusedFile {
                        path,
                        reason: HeldBack::Edited,
                    }]),
                    StopReason::Edited(path) => Err(UndoError::FileKeptChanging(path)),
                    StopReason::Failed(error) => Err(error),
                }
            }
        }
    }

    /// Writes every file of `group` back to its `before`: the files that come back first and those
    /// the turn created last, so a rename cut short leaves the person's text under one name at least.
    /// Each file is read again right before it moves and the writer is told what it replaces, so a
    /// save another program made since is kept. A file that cannot be written returns the files
    /// already moved to the bytes the turn left.
    fn put_back(
        &self,
        group: &WriteGroup,
        befores: &[Option<Vec<u8>>],
        writer: &dyn VaultWriter,
    ) -> Result<(), StoppedPutBack> {
        let files = || group.files.iter().zip(befores);
        let ordered = files()
            .filter(|(_, before)| before.is_some())
            .chain(files().filter(|(_, before)| before.is_none()));
        let mut moved: Vec<Moved<'_>> = Vec::new();
        for (file, before) in ordered {
            let reason = match current_version(&self.root, &file.path) {
                Ok(held) => {
                    let hash = held.as_ref().map(|(version, _)| &version.hash);
                    if group.is_half_undone() && hash == file.before.as_ref() {
                        continue;
                    }
                    if hash == file.after.as_ref() {
                        let bytes = held.as_ref().map(|(_, bytes)| bytes.as_slice());
                        let result = match before {
                            Some(before) => {
                                writer.write(&file.path, before, file.before_mode, bytes)
                            }
                            None => bytes.map_or(Ok(()), |bytes| writer.remove(&file.path, bytes)),
                        };
                        let moving = Moved { file, before, held };
                        match result {
                            Ok(()) => {
                                moved.push(moving);
                                continue;
                            }
                            Err(message) if self.holds(&file.path, file.after.as_ref()) => {
                                StopReason::Failed(UndoError::Write {
                                    path: file.path.clone(),
                                    message,
                                })
                            }
                            Err(_) if self.holds(&file.path, file.before.as_ref()) => {
                                moved.push(moving);
                                continue;
                            }
                            Err(_) => StopReason::Edited(file.path.clone()),
                        }
                    } else {
                        StopReason::Edited(file.path.clone())
                    }
                }
                Err(UndoError::FileKeptChanging(path) | UndoError::FileTooLarge(path)) => {
                    StopReason::Edited(path)
                }
                Err(error) => StopReason::Failed(error),
            };
            let returned = moved
                .iter()
                .rev()
                .filter(|moved| self.return_to_the_turn(moved, writer))
                .count();
            return Err(StoppedPutBack {
                reason,
                all_returned: returned == moved.len(),
            });
        }
        Ok(())
    }

    /// Gives a file an undo had moved the bytes the turn left again. One changed since is left alone.
    fn return_to_the_turn(&self, moved: &Moved<'_>, writer: &dyn VaultWriter) -> bool {
        let path = &moved.file.path;
        if !self.holds(path, moved.file.before.as_ref()) {
            return false;
        }
        match &moved.held {
            Some((version, bytes)) => writer
                .write(path, bytes, version.mode, moved.before.as_deref())
                .is_ok(),
            None => (moved.before.as_deref())
                .is_none_or(|restored| writer.remove(path, restored).is_ok()),
        }
    }

    /// Whether the file at `path` holds the bytes named `hash` now, `None` meaning it is absent.
    fn holds(&self, path: &str, hash: Option<&String>) -> bool {
        current_hash(&self.root, path, None).is_ok_and(|held| held.as_ref() == hash)
    }
}
