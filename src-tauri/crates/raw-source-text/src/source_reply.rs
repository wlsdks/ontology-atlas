//! What a screen is told of one source: what was read and the facts of the bytes it was read from,
//! or the coded reason nothing was. The app's commands (`src-tauri/src/source_text.rs`) and the
//! `site-data` program the browser tests ask both answer with these, so the shape and the codes are
//! written once.

use serde::Serialize;

use crate::source_format::{extension_of, SourceFormat};
use crate::units_error::UnitsError;
use crate::zip_archive::ArchiveFault;

/// The largest file a source's text is read from, in bytes: by a screen, by the MCP server's
/// `read_source` and by the organization folder's quote check. The sentence a screen shows for
/// [`SourceRefusal::FileTooLarge`] names it (`messages/*/nativeErrors.json`).
pub const SOURCE_MAX_BYTES: u64 = 100 * 1024 * 1024;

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
    /// Empty for a format with no reader ([`SourceFormat::has_reader`]), whose file is hashed and not
    /// held.
    pub bytes: &'a [u8],
    /// Of the whole file, as the hash is.
    pub byte_length: u64,
    /// In lowercase hex.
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
    byte_length: u64,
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

/// Refuses a file of `size` bytes past [`SOURCE_MAX_BYTES`] when its format has a reader. A caller
/// that can ask a file's size asks this before reading it, so a file of any size is refused without
/// being held in memory.
pub fn refuse_past_limit(relative_path: &str, size: u64) -> Result<(), SourceRefusal> {
    if size > SOURCE_MAX_BYTES && SourceFormat::of_file(relative_path).has_reader() {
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
    refuse_past_limit(file.relative_path, file.byte_length)?;
    Ok(SourceReply {
        read: read(file.bytes, &extension_of(file.relative_path))?,
        sha256: file.sha256,
        mtime_ms: file.mtime_ms,
        byte_length: file.byte_length,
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
    use crate::{read_source_outline, read_source_passage, read_whole_source, PassageState};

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
    fn a_file_past_the_limit_is_refused_unread_when_its_format_has_a_reader() {
        let of = |relative_path| SourceFile {
            relative_path,
            bytes: &[],
            byte_length: SOURCE_MAX_BYTES + 1,
            sha256: String::new(),
            mtime_ms: 0,
        };
        let refusal = reply_for(of("sources/rates.CSV"), |_, _| -> Result<(), UnitsError> {
            panic!("the file was read")
        });
        assert_eq!(
            refusal.unwrap_err().to_string(),
            "source-file-too-large: 104857601 > 104857600"
        );
        for unread in ["sources/scan.PDF", "sources/deck.pptx", "sources/README"] {
            let passage = reply_for(of(unread), |bytes, extension| {
                read_source_passage(bytes, extension, "p2")
            })
            .unwrap();
            assert_eq!(passage.read.state, PassageState::NoText, "{unread}");
            assert_eq!(passage.byte_length, SOURCE_MAX_BYTES + 1, "{unread}");
            let outline = reply_for(of(unread), read_source_outline).unwrap();
            assert!(outline.read.unreadable, "{unread}");
            let whole = reply_for(of(unread), read_whole_source).unwrap();
            assert!(whole.read.units.is_empty(), "{unread}");
        }
    }

    /// Each number written right before `MB`, as `100 MB` or `100MB`.
    fn megabyte_figures(sentence: &str) -> Vec<u64> {
        sentence
            .match_indices("MB")
            .filter_map(|(at, _)| {
                let before = sentence[..at].strip_suffix(' ').unwrap_or(&sentence[..at]);
                let digits =
                    before.len() - before.trim_end_matches(|c: char| c.is_ascii_digit()).len();
                before[before.len() - digits..].parse().ok()
            })
            .collect()
    }

    /// Read when the test runs rather than embedded, so the catalogue stays a file Git may check
    /// out with either line end.
    #[test]
    #[allow(
        clippy::disallowed_methods,
        reason = "a test reads the repository's message catalogue with the standard library"
    )]
    fn every_language_names_the_size_limit_a_source_is_held_to() {
        const MEBIBYTE: u64 = 1024 * 1024;
        assert_eq!(SOURCE_MAX_BYTES % MEBIBYTE, 0);
        let limit = SOURCE_MAX_BYTES / MEBIBYTE;
        let messages_folder =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../messages");
        for locale in ["en", "ko", "ja", "zh"] {
            let catalogue =
                std::fs::read_to_string(messages_folder.join(locale).join("nativeErrors.json"))
                    .unwrap();
            let messages: serde_json::Value = serde_json::from_str(&catalogue).unwrap();
            let sentence = messages[FILE_TOO_LARGE].as_str().unwrap();
            let figures = megabyte_figures(sentence);
            assert!(!figures.is_empty(), "{locale}: {sentence}");
            assert!(
                figures.iter().all(|&figure| figure == limit),
                "{locale}: {sentence}"
            );
        }
    }
}
