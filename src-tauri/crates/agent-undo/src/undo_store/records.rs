//! The conversation records as this build finds them, and the prune that keeps the newest within
//! the kept days and bytes. A record of a larger `format` is read, rewritten and pruned by no
//! build but a newer one; the copies it names are never swept.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::PathBuf;

use confined_files::fault_points::{Operation, perform, perform_read};
use confined_files::{FormatStanding, format_standing};
use serde_json::Value;

use super::state::{VaultState, now_ms};
use super::{CONVERSATIONS_FOLDER, SWEEP_AFTER_DROPPED, UndoStore};
use crate::conversation_record::ConversationRecord;
use crate::undo_error::UndoError;

/// The record format this build writes; a record that names none is of it.
const RECORD_FORMAT: u32 = 1;

/// The length of a content copy's name: a SHA-256 in lower hex.
const COPY_NAME_HEX: usize = 64;

enum StoredRecord {
    Readable(ConversationRecord),
    Newer(Value),
    Damaged(serde_json::Error),
}

impl StoredRecord {
    fn parse(bytes: &[u8]) -> Self {
        let value: Value = match serde_json::from_slice(bytes) {
            Ok(value) => value,
            Err(error) => return Self::Damaged(error),
        };
        if format_standing(&value, "format", RECORD_FORMAT) == FormatStanding::Newer {
            return Self::Newer(value);
        }
        serde_json::from_value(value).map_or_else(Self::Damaged, Self::Readable)
    }
}

/// The records a prune judges, and every copy name a newer build's record holds: this build cannot
/// read which of its strings are copies, so it keeps each one shaped like a copy's name.
pub(super) struct Records {
    readable: Vec<(PathBuf, ConversationRecord)>,
    newer_copies: HashSet<String>,
}

fn copy_names(value: &Value, names: &mut HashSet<String>) {
    match value {
        Value::String(text)
            if text.len() == COPY_NAME_HEX
                && text
                    .bytes()
                    .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)) =>
        {
            names.insert(text.clone());
        }
        Value::Array(items) => items.iter().for_each(|item| copy_names(item, names)),
        Value::Object(fields) => fields.values().for_each(|field| copy_names(field, names)),
        _ => {}
    }
}

impl UndoStore {
    pub(super) fn read_record(
        &self,
        conversation_id: &str,
    ) -> Result<Option<ConversationRecord>, UndoError> {
        let path = self.record_path(conversation_id);
        let text = match perform_read(&path, || fs::read(&path)) {
            Ok(text) => text,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        let record = match StoredRecord::parse(&text) {
            StoredRecord::Readable(record) => record,
            StoredRecord::Newer(_) => return Err(UndoError::WrittenByNewerAtlas),
            StoredRecord::Damaged(error) => return Err(error.into()),
        };
        Ok((record.conversation_id == conversation_id).then_some(record))
    }

    /// Fails when one record cannot be read: which copies it names is then not known.
    pub(super) fn records(&self) -> io::Result<Records> {
        let mut records = Records {
            readable: Vec::new(),
            newer_copies: HashSet::new(),
        };
        let folder = self.dir.join(CONVERSATIONS_FOLDER);
        let entries = match perform_read(&folder, || fs::read_dir(&folder)) {
            Ok(entries) => entries,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(records),
            Err(error) => return Err(error),
        };
        for entry in entries {
            let path = entry?.path();
            if path.extension().is_none_or(|ext| ext != "json") {
                continue;
            }
            let bytes = perform_read(&path, || fs::read(&path))?;
            match StoredRecord::parse(&bytes) {
                StoredRecord::Readable(record) => records.readable.push((path, record)),
                StoredRecord::Newer(value) => copy_names(&value, &mut records.newer_copies),
                StoredRecord::Damaged(_) => {}
            }
        }
        Ok(records)
    }

    /// Keeps the newest record always, then each next-newest while it changed within the kept days
    /// and the copies the kept records name beyond the vault as it stands fit the byte budget.
    pub(super) fn prune(&self, state: &mut VaultState) -> Result<(), UndoError> {
        let mut kept_records = self.records()?;
        let records = &mut kept_records.readable;
        records.sort_by_key(|(_, record)| std::cmp::Reverse(record.updated_at_ms));
        let content = self.content(state);
        let kept = {
            let standing: HashSet<&str> = state.scan.as_ref().map_or_else(HashSet::new, |scan| {
                scan.files
                    .values()
                    .map(|version| version.hash.as_str())
                    .collect()
            });
            let now = now_ms();
            let mut counted: HashSet<&str> = HashSet::new();
            let mut bytes = 0_u64;
            let mut kept = 0;
            for (index, (_, record)) in records.iter().enumerate() {
                if index > 0
                    && now.saturating_sub(record.updated_at_ms) > self.retention.keep_for_ms
                {
                    break;
                }
                for hash in record.hashes() {
                    if !standing.contains(hash) && counted.insert(hash) {
                        bytes += content.length_of(hash).unwrap_or(0);
                    }
                }
                if index > 0 && bytes > self.retention.keep_bytes {
                    break;
                }
                kept = index + 1;
            }
            kept
        };
        let dropped = records.split_off(kept);
        for (path, _) in &dropped {
            perform(Operation::Remove, path, || fs::remove_file(path))?;
        }
        if dropped.is_empty() && state.dropped_versions < SWEEP_AFTER_DROPPED {
            return Ok(());
        }
        self.sweep_copies(state, &kept_records)
    }

    /// Drops every copy that neither `records` nor the vault as it stands names.
    pub(super) fn sweep_copies(
        &self,
        state: &mut VaultState,
        records: &Records,
    ) -> Result<(), UndoError> {
        let content = self.content(state);
        let mut keep: HashSet<&str> = records
            .readable
            .iter()
            .flat_map(|(_, record)| record.hashes())
            .chain(records.newer_copies.iter().map(String::as_str))
            .collect();
        if let Some(scan) = &state.scan {
            keep.extend(scan.files.values().map(|version| version.hash.as_str()));
        }
        content.sweep(&keep)?;
        state.dropped_versions = 0;
        Ok(())
    }
}
