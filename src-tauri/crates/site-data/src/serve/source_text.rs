//! The commands that read one sent file: its units, a passage, its outline, a search in it, and the
//! map analysis record, the activity log and the sent log.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use confined_files::sha256_hex;
use map_analysis_record::MapAnalysisRecordState;
use raw_source_text::{
    SearchableUnits, SourceFile, SourceReply, Unit, UnitNeedle, UnitsError, reply_for,
};
use serde::{Deserialize, Serialize};
use vault_records::activity::{ActivityLog, ENTRIES_SHOWN};
use vault_records::finished_check::FinishedCheckRead;
use vault_records::heartbeat::HeartbeatRead;
use vault_records::ledger::{LINES_TOLD, RoundsLedger};
use vault_records::log::Pass;
use vault_records::sent::{ROWS_SHOWN, SentLog};

use super::{Answer, malformed, written};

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

/// The log as the app's `vault_activity_log` tells it for a file of these bytes.
pub(super) fn answer_activity_log(bytes: &str) -> serde_json::Result<Vec<u8>> {
    answer_log(bytes, |log| ActivityLog::read(log, ENTRIES_SHOWN, || false))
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

/// The run history as the app's `vault_rounds_ledger` tells it for a file of these bytes.
pub(super) fn answer_rounds_ledger(bytes: &str) -> serde_json::Result<Vec<u8>> {
    answer_log(bytes, |ledger| {
        RoundsLedger::read(ledger, LINES_TOLD, || false)
    })
}

/// The check as the app's `vault_finished_check` tells it for a file of these bytes.
pub(super) fn answer_finished_check(bytes: &str) -> serde_json::Result<Vec<u8>> {
    answer_log(bytes, |file| {
        FinishedCheckRead::read(file).map(Pass::ToTheEnd)
    })
}

/// The heartbeat as the app's `vault_agent_heartbeat` tells it for a file of these bytes.
pub(super) fn answer_heartbeat(bytes: &str) -> serde_json::Result<Vec<u8>> {
    answer_log(bytes, |file| HeartbeatRead::read(file).map(Pass::ToTheEnd))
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
