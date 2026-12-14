//! What a screen is told of one source: what was read and the facts of the bytes it was read from,
//! or the coded reason nothing was. The app's commands (`src-tauri/src/source_text.rs`) and the
//! `site-data` program the browser tests ask both answer with these, so the shape and the codes are
//! written once.

use std::path::Path;

use serde::Serialize;

use crate::units_error::UnitsError;
use crate::zip_archive::ArchiveFault;

/// The largest file a screen's source is read from, in bytes.
pub const SOURCE_MAX_BYTES: u64 = 64 * 1024 * 1024;

/// The file is over [`SOURCE_MAX_BYTES`]; the detail is its size and the limit, in bytes.
const FILE_TOO_LARGE: &str = "source-file-too-large";
/// The file is small enough but its text is not: a ZIP that unpacks, or repeats itself, past what
/// one read keeps.
const TEXT_TOO_LARGE: &str = "source-text-too-large";
/// A DOCX or XLSX that is not one, or is damaged.
const DAMAGED: &str = "source-damaged";

/// One version of a source file, as its caller read it.
#[derive(Debug)]
pub struct SourceFile<'a> {
    /// The name the caller asked by, not the file a link inside the vault leads to: its extension
    /// says the format.
    pub relative_path: &'a str,
    pub bytes: &'a [u8],
    /// Of `bytes`, in lowercase hex.
    pub sha256: String,
    /// Whole milliseconds since 1970, as every vault read gives a file's time.
    pub mtime_ms: i128,
}

/// What was read, and the facts of the very bytes it was read from.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceReply<T> {
    sha256: String,
    mtime_ms: i128,
    byte_length: usize,
    #[serde(flatten)]
    read: T,
}

/// Why a source's text was not given. Its text is `<code>: <detail>` on one line, the form the app's
/// screens read a command's failure in.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SourceRefusal {
    #[error("{FILE_TOO_LARGE}: {size} > {SOURCE_MAX_BYTES}")]
    FileTooLarge { size: u64 },
    #[error("{}: {}", code_of(.0), on_one_line(.0))]
    Unreadable(#[from] UnitsError),
}

/// Refuses a file of `size` bytes past [`SOURCE_MAX_BYTES`]. A caller that can ask a file's size asks
/// this before reading it, so a file of any size is refused without being held in memory.
pub fn refuse_past_limit(size: u64) -> Result<(), SourceRefusal> {
    if size > SOURCE_MAX_BYTES {
        return Err(SourceRefusal::FileTooLarge { size });
    }
    Ok(())
}

/// The reply `read` gives for `file`: one of `read_whole_source`, `read_source_passage` and
/// `read_source_outline`, asked with the file's bytes and its lowercase extension.
pub fn reply_for<T>(
    file: SourceFile<'_>,
    read: impl FnOnce(&[u8], &str) -> Result<T, UnitsError>,
) -> Result<SourceReply<T>, SourceRefusal> {
    refuse_past_limit(file.bytes.len() as u64)?;
    let extension = Path::new(file.relative_path)
        .file_name()
        .and_then(|name| name.to_str())
        .and_then(|name| name.rsplit_once('.'))
        .map_or(String::new(), |(_, extension)| extension.to_lowercase());
    Ok(SourceReply {
        read: read(file.bytes, &extension)?,
        sha256: file.sha256,
        mtime_ms: file.mtime_ms,
        byte_length: file.bytes.len(),
    })
}

fn code_of(error: &UnitsError) -> &'static str {
    match error {
        UnitsError::WholePastBudget
        | UnitsError::RowPastBudget { .. }
        | UnitsError::Archive(ArchiveFault::PastUnpackBudget { .. }) => TEXT_TOO_LARGE,
        UnitsError::Archive(_) | UnitsError::MissingPart { .. } => DAMAGED,
    }
}

/// A ZIP entry's name may hold a line end, and a failure is read as one line.
fn on_one_line(error: &UnitsError) -> String {
    let text = error.to_string();
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_that_is_too_large_and_a_damaged_file_carry_different_codes() {
        for error in [
            UnitsError::WholePastBudget,
            UnitsError::RowPastBudget {
                anchor: "s1r1".into(),
            },
            UnitsError::Archive(ArchiveFault::PastUnpackBudget {
                name: "word/document.xml".into(),
            }),
        ] {
            let refusal = SourceRefusal::from(error).to_string();
            assert!(refusal.starts_with("source-text-too-large: "), "{refusal}");
        }
        assert_eq!(
            SourceRefusal::from(UnitsError::Archive(ArchiveFault::DamagedEntry {
                name: "word/\r\n  document.xml".into(),
            }))
            .to_string(),
            "source-damaged: the entry `word/ document.xml` is damaged"
        );
    }

    #[test]
    fn a_file_past_the_limit_is_refused_unread() {
        let bytes = vec![0; usize::try_from(SOURCE_MAX_BYTES).unwrap() + 1];
        let file = SourceFile {
            relative_path: "sources/scan.pdf",
            bytes: &bytes,
            sha256: String::new(),
            mtime_ms: 0,
        };
        let refusal = reply_for(file, |_, _| -> Result<(), UnitsError> {
            panic!("the file was read")
        });
        assert_eq!(
            refusal.unwrap_err().to_string(),
            "source-file-too-large: 67108865 > 67108864"
        );
    }
}
