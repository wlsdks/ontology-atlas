//! The commands that read one sent file: its units, a passage, its outline, a search in it, and the
//! map analysis record.

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use confined_files::sha256_hex;
use map_analysis_record::MapAnalysisRecordState;
use raw_source_text::{
    reply_for, SearchableUnits, SourceFile, SourceReply, Unit, UnitNeedle, UnitsError,
};
use serde::{Deserialize, Serialize};

use super::{answered, malformed, Answer};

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
        mtime_ms: i128::from(file.mtime_ms),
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
    answered(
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
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX)
        });
    let text = String::from_utf8_lossy(&bytes);
    serde_json::to_vec(&Answer::<MapAnalysisRecordState>::Ok(
        MapAnalysisRecordState::from_text(Some(&text), now_ms),
    ))
}
