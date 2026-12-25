//! What a save or a removal was made over. Every write of a file below the open folder states it,
//! and the writer refuses when the name holds anything else at the moment of the rename: there is
//! no default, and no way to leave it out.

use serde::Deserialize;
#[cfg(any(test, feature = "typescript"))]
use ts_rs::TS;

/// What the page says a save replaces. A save that cannot say it has read a copy that is too old or
/// incomplete, and is not made.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(TS))]
#[serde(rename_all = "camelCase")]
pub enum SaveOver {
    /// The exact text the save was made from, a leading BOM kept.
    Text(String),
    /// The `lastModified` of a read whose bytes are not UTF-8, which no text can carry.
    ReadAt(f64),
    /// Nothing: the save makes the file.
    NewFile,
    /// Whatever this build or an older one left there: one of [`APP_RECORDS`]. Refused for any other
    /// path, and for a record a newer Atlas wrote.
    UncheckedAppRecord,
}

impl SaveOver {
    pub(crate) fn as_over(&self) -> Over<'_> {
        match self {
            Self::Text(text) => Over::Bytes(text.as_bytes()),
            Self::ReadAt(milliseconds) => Over::ReadAt(*milliseconds),
            Self::NewFile => Over::NewFile,
            Self::UncheckedAppRecord => Over::Unchecked(Unchecked::AppRecord),
        }
    }
}

/// What an edit of a note's keys, or its move, is asked for: the reader may hold no text of the note,
/// only the time of the version on the screen.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(TS))]
#[serde(rename_all = "camelCase")]
pub enum EditOf {
    /// The `lastModified` of the version the person saw. A note changed since is refused.
    SeenAt(f64),
    /// Nothing is written: the reply says what the edit would do.
    Preview,
}

impl EditOf {
    /// Whether the edit was asked for on the version whose time is `modified_ms`. A preview is asked
    /// for on any.
    pub fn is_made_from(self, modified_ms: i64) -> bool {
        match self {
            Self::SeenAt(expected) => {
                super::write::is_the_version_read(expected, Some(modified_ms))
            }
            Self::Preview => true,
        }
    }
}

/// [`SaveOver`] as the writer checks it, and as a writer in Rust states it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Over<'a> {
    /// The exact bytes the file must still hold, compared byte for byte, never decoded.
    Bytes(&'a [u8]),
    /// The sha256, in lower hex, of the bytes the file must still hold, for a file too large to be
    /// carried whole.
    Sha256(&'a str),
    /// The modification time, in milliseconds, the file must still have.
    ReadAt(f64),
    /// Nothing may be at the name.
    NewFile,
    Unchecked(Unchecked),
}

/// The folder Atlas keeps its own files in. A removal never follows a link in its place.
pub(super) const SIDECAR_FOLDER: &str = ".ontology-atlas";

/// The files that only the app writes, whole, and that hold no word of a person: that an agent is at
/// work now, and the last finished map check. `vault-writes.contract.test.ts` names who writes each.
const APP_RECORDS: [&str; 2] = [
    ".ontology-atlas/agent-activity.json",
    ".ontology-atlas/map-check-result.json",
];

/// Why a write may replace what it has not read. A new reason is a new way to lose somebody's words.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unchecked {
    /// See [`SaveOver::UncheckedAppRecord`].
    AppRecord,
}

impl Over<'_> {
    /// Refuses an unchecked write its reason does not cover.
    pub(super) fn check_reason(&self, relative_path: &str) -> Result<(), String> {
        let is_app_record = APP_RECORDS.contains(&relative_path);
        if *self == Self::Unchecked(Unchecked::AppRecord) && !is_app_record {
            return Err(format!(
                "{relative_path} is not the app's own record, so it is not replaced unread"
            ));
        }
        Ok(())
    }

    /// The time the conflict reports as the one expected.
    pub(super) fn expected_time(&self) -> Option<f64> {
        match self {
            Self::ReadAt(milliseconds) => Some(*milliseconds),
            _ => None,
        }
    }
}
