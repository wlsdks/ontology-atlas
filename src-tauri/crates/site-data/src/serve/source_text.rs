//! The commands that read one sent file: its units, a passage, its outline, a search in it, and the
//! map analysis record, the files a vault keeps for the app and the sent log.

use std::collections::BTreeMap;

use analysis_archive_format::{NewestFiles, record_of_file};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use confined_files::{VaultConflict, sha256_hex};
use map_analysis_record::MapAnalysisRecordState;
use raw_source_text::{
    SearchableUnits, SourceFile, SourceReply, Unit, UnitNeedle, UnitsError, reply_for,
};
use serde::{Deserialize, Serialize};
use vault_records::VaultRecord;
use vault_records::analyses::{Analyses, FILES_TOLD};
use vault_records::connectors::{ConnectorsChangeAsked, ConnectorsFile};
use vault_records::log::Pass;
use vault_records::sent::{ROWS_SHOWN, SentLog};

use super::{Answer, MALFORMED, malformed, written};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SentFile {
    relative_path: String,
    mtime_ms: i64,
    bytes: String,
}

pub(super) fn answer_read<T: Serialize>(
    file: &SentFile,
    read: impl FnOnce(&[u8], &str) -> Result<T, UnitsError>,
) -> serde_json::Result<Vec<u8>> {
    let bytes = match STANDARD.decode(&file.bytes) {
        Ok(bytes) => bytes,
        Err(error) => return malformed(&error),
    };
    let sent = SourceFile {
        relative_path: &file.relative_path,
        bytes: &bytes,
        byte_length: bytes.len() as u64,
        sha256: sha256_hex(&bytes),
        mtime_ms: file.mtime_ms,
    };
    serde_json::to_vec(&match reply_for(sent, read) {
        Ok(reply) => Answer::Ok(reply),
        Err(refusal) => Answer::<SourceReply<T>>::Error(refusal.to_string()),
    })
}

/// What the app's search finds in one file.
#[derive(Debug, Serialize)]
struct FoundInFile {
    matches: usize,
    unit: Unit,
}

pub(super) fn answer_search(file: &SentFile, needle: &str) -> serde_json::Result<Vec<u8>> {
    let bytes = match STANDARD.decode(&file.bytes) {
        Ok(bytes) => bytes,
        Err(error) => return malformed(&error),
    };
    written(
        SearchableUnits::read(&file.relative_path, &bytes).map(|units| {
            units
                .find(&UnitNeedle::new(needle))
                .map(|found| FoundInFile {
                    matches: found.count,
                    unit: found.first,
                })
        }),
    )
}

/// The record's state as the app's `read_map_analysis_record` gives it for a file of these bytes.
pub(super) fn answer_map_analysis_record(bytes: &str) -> serde_json::Result<Vec<u8>> {
    let bytes = match STANDARD.decode(bytes) {
        Ok(bytes) => bytes,
        Err(error) => return malformed(&error),
    };
    let now_ms = confined_files::epoch_milliseconds(std::time::SystemTime::now()).max(0);
    let text = String::from_utf8_lossy(&bytes);
    serde_json::to_vec(&Answer::<MapAnalysisRecordState>::Ok(
        MapAnalysisRecordState::from_text(Some(&text), now_ms),
    ))
}

/// A record as the app's fetch of it tells it for a file of these bytes.
pub(super) fn answer_record<Told: VaultRecord>(bytes: &str) -> serde_json::Result<Vec<u8>> {
    answer_log(bytes, |file| Told::read(file, || false))
}

/// What the app's `vault_connectors_change` would write over a file of these bytes, and what it answers.
#[derive(Debug, Serialize)]
pub(super) struct ConnectorsChanged {
    /// None when nothing is written.
    text: Option<String>,
    told: ConnectorsFile,
}

pub(super) fn connectors_change(
    bytes: Option<&str>,
    asked: &ConnectorsChangeAsked,
) -> Result<ConnectorsChanged, String> {
    let held = bytes.map(|bytes| STANDARD.decode(bytes)).transpose();
    let held = held.map_err(|error| format!("{MALFORMED}: {error}"))?;
    let text = asked
        .over(held.as_deref())
        .map_err(|refused| refused.to_string())?;
    if !asked.is_made_on(held.as_deref()) {
        let changed = VaultConflict {
            slug: ".ontology-atlas/connectors.json".into(),
            expected_modified: None,
            current_modified: None,
        };
        return Err(changed.to_string());
    }
    let after = text.as_deref().map(str::as_bytes).or(held.as_deref());
    let told = ConnectorsFile::of(after);
    Ok(ConnectorsChanged { text, told })
}

/// The archive as the app's `vault_analyses` tells it for a folder of these files.
pub(super) fn answer_analyses(files: &BTreeMap<String, String>) -> serde_json::Result<Vec<u8>> {
    let mut newest = NewestFiles::up_to(FILES_TOLD);
    for name in files.keys() {
        newest.add(name.clone());
    }
    let read = |name: &str| record_of_file(name, files.get(name).map_or("", String::as_str));
    match Analyses::of(newest, read, || false) {
        Pass::ToTheEnd(told) => serde_json::to_vec(&Answer::Ok(told)),
        Pass::OutOfTime => malformed(&"no time was set"),
    }
}

/// The log as the app's `vault_sent_log` tells it for a file of these bytes.
pub(super) fn answer_sent_log(bytes: &str) -> serde_json::Result<Vec<u8>> {
    answer_log(bytes, |log| {
        Ok(match SentLog::read(log, ROWS_SHOWN, || false)? {
            Pass::ToTheEnd((log, _)) => Pass::ToTheEnd(log),
            Pass::OutOfTime => Pass::OutOfTime,
        })
    })
}

fn answer_log<Log: Serialize>(
    bytes: &str,
    read: impl FnOnce(&[u8]) -> std::io::Result<Pass<Log>>,
) -> serde_json::Result<Vec<u8>> {
    let bytes = match STANDARD.decode(bytes) {
        Ok(bytes) => bytes,
        Err(error) => return malformed(&error),
    };
    match read(&bytes) {
        Ok(Pass::ToTheEnd(log)) => serde_json::to_vec(&Answer::Ok(log)),
        Ok(Pass::OutOfTime) => malformed(&"no time was set"),
        Err(error) => malformed(&error),
    }
}
