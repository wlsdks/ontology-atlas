//! `serve`: the app's three source-text commands, its source search and its map analysis record read
//! answered from bytes the caller holds, so the faked app runtime of the browser tests gives a screen what the app
//! gives it.
//!
//! One request per line, named as the app's command and its arguments are, with the file's bytes in
//! base64 and its modification time instead of a root on disk:
//!
//! ```text
//! {"command":"read_source_units","relativePath":"sources/notes.md","mtimeMs":978307200123,"bytes":"IyBGZWVzCg=="}
//! {"command":"read_source_passage","relativePath":…,"mtimeMs":…,"bytes":…,"anchor":"l3"}
//! {"command":"read_source_outline","relativePath":…,"mtimeMs":…,"bytes":…}
//! {"command":"search_source_units","relativePath":…,"mtimeMs":…,"bytes":…,"needle":"fees"}
//! {"command":"read_map_analysis_record","bytes":…}
//! ```
//!
//! The app searches many files a request; here it is one file a line, answered with its part of the
//! app's reply (`matches` and `unit`) or `null` when nothing in it matches.
//!
//! The record's request carries no path: the app reads one fixed file, and a faked folder without it
//! is answered `absent` by the caller. Its bytes are the whole file, read at this program's clock;
//! the faked runtime's records stay under the app's tail bound.
//!
//! One answer per line, in order: `{"ok":<reply>}` with the reply the command gives a screen, or
//! `{"error":"<code>: <detail>"}` with the text the command fails with. A line that is no request is
//! answered `request-malformed`, and the next line is read.

use std::io::{self, BufRead, Write};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use confined_files::sha256_hex;
use map_analysis_record::MapAnalysisRecordState;
use raw_source_text::{
    read_source_outline, read_source_passage, read_whole_source, reply_for, SearchableUnits,
    SourceFile, SourceReply, Unit, UnitNeedle, UnitsError,
};
use serde::{Deserialize, Serialize};

/// The line is not JSON, names no command here, or lacks an argument.
const MALFORMED: &str = "request-malformed";

#[derive(Debug, Deserialize)]
#[serde(tag = "command")]
enum Request {
    #[serde(rename = "read_source_units")]
    Units(SentFile),
    #[serde(rename = "read_source_passage")]
    Passage {
        #[serde(flatten)]
        file: SentFile,
        anchor: String,
    },
    #[serde(rename = "read_source_outline")]
    Outline(SentFile),
    #[serde(rename = "search_source_units")]
    Search {
        #[serde(flatten)]
        file: SentFile,
        needle: String,
    },
    #[serde(rename = "read_map_analysis_record")]
    MapAnalysisRecord { bytes: String },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SentFile {
    relative_path: String,
    mtime_ms: i64,
    bytes: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
enum Answer<T> {
    Ok(T),
    Error(String),
}

/// Answers every line of `input` until it ends. O(the line's bytes) a line, then the read's own cost.
pub(crate) fn answer_lines(input: &mut dyn BufRead, output: &mut dyn Write) -> io::Result<()> {
    let mut line = Vec::new();
    while input.read_until(b'\n', &mut line)? > 0 {
        let mut answer = answer_line(&line)?;
        answer.push(b'\n');
        output.write_all(&answer)?;
        output.flush()?;
        line.clear();
    }
    Ok(())
}

fn answer_line(line: &[u8]) -> serde_json::Result<Vec<u8>> {
    match serde_json::from_slice(line) {
        Ok(Request::Units(file)) => answer_read(&file, read_whole_source),
        Ok(Request::Passage { file, anchor }) => answer_read(&file, |bytes, extension| {
            read_source_passage(bytes, extension, &anchor)
        }),
        Ok(Request::Outline(file)) => answer_read(&file, read_source_outline),
        Ok(Request::Search { file, needle }) => answer_search(&file, &needle),
        Ok(Request::MapAnalysisRecord { bytes }) => answer_map_analysis_record(&bytes),
        Err(error) => malformed(&error),
    }
}

fn answer_read<T: Serialize>(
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

fn answer_search(file: &SentFile, needle: &str) -> serde_json::Result<Vec<u8>> {
    let bytes = match STANDARD.decode(&file.bytes) {
        Ok(bytes) => bytes,
        Err(error) => return malformed(&error),
    };
    serde_json::to_vec(&match SearchableUnits::read(&file.relative_path, &bytes) {
        Ok(units) => Answer::Ok(
            units
                .find(&UnitNeedle::new(needle))
                .map(|found| FoundInFile {
                    matches: found.count,
                    unit: found.first,
                }),
        ),
        Err(error) => Answer::Error(error.to_string()),
    })
}

/// The record's state as the app's `read_map_analysis_record` gives it for a file of these bytes.
fn answer_map_analysis_record(bytes: &str) -> serde_json::Result<Vec<u8>> {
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

fn malformed(error: &dyn std::fmt::Display) -> serde_json::Result<Vec<u8>> {
    serde_json::to_vec(&Answer::<()>::Error(format!("{MALFORMED}: {error}")))
}
