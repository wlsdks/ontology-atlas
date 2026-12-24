//! The archive of one vault: a record file read by its id, through the vault's confined folder, so
//! a link planted in the folder or at a name reaches nothing outside it and a record is never read
//! past its byte limit.

use std::path::PathBuf;

use confined_files::{SidecarError, Unsafe, VaultSidecar};
use serde::Serialize;
use thiserror::Error;

use crate::analysis_record::{AnalysisRecord, RecordKind};
use crate::archive_place::{ARCHIVE_FOLDER, MAX_RECORD_BYTES};
use crate::evidence_digest::evidence_problems;
use crate::newest_files::NewestFiles;
use crate::record_fault::RecordFault;
use crate::record_file_name::{is_record_of, is_uuid_v4, record_file_name};
use crate::record_text::parse_record;
use crate::record_value::RecordValue;

const MEANING_AUTHORITY: &str = "diagnostic-records-only";

/// Why a call to the archive was refused. The first is the caller's to fix; the rest are about the
/// vault.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum ArchiveError {
    #[error("Analysis recordId must be a UUIDv4.")]
    InvalidRecordId,
    #[error("Analysis record was not found.")]
    NotFound,
    #[error("Analysis identity is ambiguous.")]
    Ambiguous,
    #[error("Analysis archive must be a real directory inside the selected vault.")]
    FolderRefused,
    /// A record that cannot be read, or the folder that cannot be listed, with the reason.
    #[error("{0}")]
    Unreadable(String),
}

#[derive(Serialize)]
pub struct RecordAnswer {
    contract: &'static str,
    operation: &'static str,
    #[serde(rename = "fileName")]
    file_name: String,
    record: RecordValue,
    #[serde(rename = "meaningAuthority")]
    meaning_authority: &'static str,
}

/// The analysis records of one vault.
pub struct AnalysisArchive {
    folder: VaultSidecar,
}

fn listing_failure(error: SidecarError) -> ArchiveError {
    match error {
        SidecarError::Unsafe(_) => ArchiveError::FolderRefused,
        other => ArchiveError::Unreadable(format!("Analysis archive could not be read: {other}")),
    }
}

/// The sentence a record that could not be opened is listed under.
fn read_failure(error: SidecarError) -> RecordFault {
    RecordFault::new(match error {
        SidecarError::Unsafe(Unsafe::EntryNotPlainFile) | SidecarError::TooLarge(..) => {
            "Analysis record is not a bounded, independent regular file.".to_string()
        }
        SidecarError::Changed(_) => "Analysis record changed while it was read.".to_string(),
        SidecarError::Unsafe(_) => "Analysis directory changed while it was read.".to_string(),
        SidecarError::Io(error) => format!("Analysis record could not be read: {error}"),
    })
}

impl AnalysisArchive {
    pub fn new(vault: PathBuf) -> Self {
        Self::beside(&VaultSidecar::new(vault))
    }

    /// The archive below a vault's folder that is opened already.
    pub fn beside(sidecar: &VaultSidecar) -> Self {
        Self {
            folder: sidecar.below(ARCHIVE_FOLDER),
        }
    }

    /// The `most` newest record files; none when the vault keeps no archive.
    pub fn newest(&self, most: usize) -> Result<NewestFiles, ArchiveError> {
        let mut newest = NewestFiles::up_to(most);
        for name in self.folder.file_names().map_err(listing_failure)? {
            newest.add(name.map_err(|error| listing_failure(error.into()))?);
        }
        Ok(newest)
    }

    /// The record kept under `name`, if it is the record its name says and its evidence is intact.
    pub fn read_file(&self, name: &str) -> Result<AnalysisRecord, RecordFault> {
        let stored = self
            .folder
            .read_text(name, MAX_RECORD_BYTES as u64)
            .map_err(read_failure)?
            .ok_or_else(|| RecordFault::new("Analysis record disappeared while it was read."))?;
        record_of_file(name, &stored.text)
    }

    /// The one record with this id, whole.
    pub fn record(&self, id: &str) -> Result<RecordAnswer, ArchiveError> {
        if !is_uuid_v4(id) {
            return Err(ArchiveError::InvalidRecordId);
        }
        let mut names: Vec<String> = Vec::new();
        for name in self.folder.file_names().map_err(listing_failure)? {
            let name = name.map_err(|error| listing_failure(error.into()))?;
            if is_record_of(&name, id) {
                names.push(name);
                if names.len() > 1 {
                    break;
                }
            }
        }
        let name = match names.as_slice() {
            [] => return Err(ArchiveError::NotFound),
            [only] => only.clone(),
            _ => return Err(ArchiveError::Ambiguous),
        };
        let record = self
            .read_file(&name)
            .map_err(|fault| ArchiveError::Unreadable(fault.to_string()))?;
        Ok(RecordAnswer {
            contract: "analysisRecordRead:v1",
            operation: "analysis_record",
            file_name: name,
            record: record.into_value(),
            meaning_authority: MEANING_AUTHORITY,
        })
    }
}

/// The record in `text`, if it is the one the name of its file says and its evidence is intact.
pub fn record_of_file(name: &str, text: &str) -> Result<AnalysisRecord, RecordFault> {
    let record = parse_record(text)?;
    if record_file_name(record.created_at(), record.id()) != name {
        return Err(RecordFault::new(
            "Analysis file identity does not match its metadata.",
        ));
    }
    if record.kind() == RecordKind::Run {
        let problems = evidence_problems(&record);
        if !problems.is_empty() {
            return Err(RecordFault::new(format!(
                "Analysis evidence integrity failed: {}",
                problems.join(", ")
            )));
        }
    }
    Ok(record)
}
