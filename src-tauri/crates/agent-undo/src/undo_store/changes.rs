//! What the store tells of a conversation: its groups, and each file of which nobody can tell whose it is
//! with both its texts.

use super::state::VaultState;
use super::{
    CannotTell, ChangedFile, ChangedGroup, ConversationChanges, FileChange, ShownText, UndoStore,
};
use crate::conversation_record::{ConversationRecord, GroupFile, NOT_COPIED, Place, WriteGroup};
use crate::held_back::held_back;
use crate::told_turn::WhyCannotTell;
use crate::undo_error::UndoError;

/// Of a text the person decides on.
const SHOWN_BYTES_OF_ONE: u64 = 256 * 1024;
const SHOWN_BYTES_OF_ALL: u64 = 2 * 1024 * 1024;

impl UndoStore {
    pub(super) fn changes_locked(
        &self,
        state: &mut VaultState,
        record: &ConversationRecord,
    ) -> Result<ConversationChanges, UndoError> {
        self.load_scan(state);
        let mut groups = Vec::with_capacity(record.groups.len());
        for (index, group) in record.groups.iter().enumerate() {
            let undone = group.undone_at_ms.is_some();
            let mut files = Vec::with_capacity(group.files.len());
            for file in &group.files {
                files.push(self.changed_file(state, record, Place::Group(index), group, file)?);
            }
            groups.push(ChangedGroup {
                id: group.id.clone(),
                turn: group.turn,
                undone,
                undo_unfinished: group.is_half_undone(),
                may_hold_others: group.may_hold_others,
                files,
            });
        }
        Ok(ConversationChanges {
            conversation_id: record.conversation_id.clone(),
            groups,
            unrecorded: state
                .unclosed
                .as_ref()
                .is_some_and(|unclosed| unclosed.conversation_id == record.conversation_id),
            cut_short: record.cut_short.clone(),
            not_seen: record.not_seen.clone(),
            changed_by_others: record.changed_by_others.clone(),
            cannot_tell: self.doubts(state, record)?,
        })
    }

    fn changed_file(
        &self,
        state: &VaultState,
        record: &ConversationRecord,
        place: Place,
        group: &WriteGroup,
        file: &GroupFile,
    ) -> Result<ChangedFile, UndoError> {
        Ok(ChangedFile {
            path: file.path.clone(),
            change: match (&file.before, &file.after) {
                (None, _) => FileChange::Created,
                (_, None) => FileChange::Deleted,
                _ => FileChange::Modified,
            },
            held_back: if group.undone_at_ms.is_some() || file.is_not_copied() {
                None
            } else {
                held_back(&self.root, state.scan.as_deref(), record, place, file)?
            },
        })
    }

    fn doubts(
        &self,
        state: &mut VaultState,
        record: &ConversationRecord,
    ) -> Result<Vec<CannotTell>, UndoError> {
        let content = self.content(state);
        let mut room = SHOWN_BYTES_OF_ALL;
        let mut shown = |hash: &Option<String>| {
            let Some(hash) = hash else {
                return ShownText::NoFile;
            };
            if hash == NOT_COPIED {
                return ShownText::NotKept;
            }
            let length = content.length_of(hash).unwrap_or(0);
            if length > SHOWN_BYTES_OF_ONE.min(room) {
                return ShownText::TooLong;
            }
            room -= length;
            match content.get(hash).map(String::from_utf8) {
                Ok(Ok(text)) => ShownText::Text { text },
                Ok(Err(_)) => ShownText::NotText,
                Err(_) => ShownText::NotKept,
            }
        };
        let mut doubts = Vec::new();
        for (index, group) in record.cannot_tell.iter().enumerate() {
            for file in &group.files {
                doubts.push(CannotTell {
                    id: group.id.clone(),
                    turn: group.turn,
                    undone: group.undone_at_ms.is_some(),
                    why: if file.is_not_copied() {
                        Some(WhyCannotTell::NotCopied)
                    } else {
                        group.why
                    },
                    file: self.changed_file(
                        state,
                        record,
                        Place::CannotTell(index),
                        group,
                        file,
                    )?,
                    before: shown(&file.before),
                    after: shown(&file.after),
                });
            }
        }
        Ok(doubts)
    }

    /// What `conversation_id`'s turns changed, with each file's standing now.
    pub fn changes(&self, conversation_id: &str) -> Result<ConversationChanges, UndoError> {
        let cell = self.state();
        let mut state = self.settle_cut_short(&cell, cell.lock());
        let record = self
            .read_record(conversation_id)?
            .unwrap_or_else(|| ConversationRecord::new(conversation_id));
        self.changes_locked(&mut state, &record)
    }
}
