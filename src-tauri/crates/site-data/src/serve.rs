//! `serve`: the app's three source-text commands answered from bytes the caller holds, so the faked
//! app runtime of the browser tests gives a screen what the app gives it.
//!
//! One request per line, named as the app's command and its arguments are, with the file's bytes in
//! base64 and its modification time instead of a root on disk:
//!
//! ```text
//! {"command":"read_source_units","relativePath":"sources/notes.md","mtimeMs":978307200123,"bytes":"IyBGZWVzCg=="}
//! {"command":"read_source_passage","relativePath":…,"mtimeMs":…,"bytes":…,"anchor":"l3"}
//! {"command":"read_source_outline","relativePath":…,"mtimeMs":…,"bytes":…}
//! ```
//!
//! One answer per line, in order: `{"ok":<reply>}` with the reply the command gives a screen, or
//! `{"error":"<code>: <detail>"}` with the text the command fails with. A line that is no request is
//! answered `request-malformed`, and the next line is read.

use std::io::{self, BufRead, Write};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use confined_files::sha256_hex;
use raw_source_text::{
    read_source_outline, read_source_passage, read_whole_source, reply_for, SourceFile,
    SourceReply, UnitsError,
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

fn malformed(error: &dyn std::fmt::Display) -> serde_json::Result<Vec<u8>> {
    serde_json::to_vec(&Answer::<()>::Error(format!("{MALFORMED}: {error}")))
}
