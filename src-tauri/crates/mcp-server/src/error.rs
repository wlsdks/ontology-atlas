//! Why a tool call failed, as the agent reads it: a code, a message, and the fields that tell it how
//! to repair the call.
//!
//! The code is a variant of [`ErrorCode`] chosen where the failure is made, never read back out of
//! the message. The fields a message names (the unknown argument, the nearest allowed one) are typed
//! values beside the message, written into `structuredContent` from there; no message is parsed.
//! A family that needs another kind of field adds its own type to [`Details`] with the failure that
//! carries it.

mod details;

use serde::Serialize;
use thiserror::Error;

pub use details::{
    AllowedValueDetails, CompactUnavailableDetails, CurrentDetails, CurrentText,
    LargeResponseDetails, MissingNodeDetails, NameClashDetails, ProfileMissingDetails,
    ProfileNotFoundDetails, ProfileRequiredDetails, ReceivedValue, RetiredToolDetails,
    UnknownArgumentDetails, UnknownField, UnknownFieldDetails, UnknownToolDetails,
};

/// The `errorCode` values an agent reads, one per meaning of a failure. A code may be added; a
/// situation moves to another code only in a minor release whose `mcp/CHANGELOG.md` entry lists the
/// move.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    InvalidArguments,
    UnknownArgument,
    UnknownTool,
    /// A name the server used to run and now answers with the call that replaces it.
    ToolRetired,
    NotFound,
    /// The name a write would create is taken.
    AlreadyExists,
    /// The file is not what the caller or the call itself read.
    VaultConflict,
    /// A write that replaces text on disk named no version it had read.
    GuardRequired,
    /// A title, a body or a `why` over its cap.
    TooLarge,
    /// The server runs read-only, whatever the write carries.
    ReadOnly,
    ArchitectureProfileNotFound,
    ArchitectureProfileMissing,
    ArchitectureProfileRequired,
    /// Of a ticket: the server stands for no Git repository.
    NoRepository,
    /// The named folder is no worktree of the repository the server stands for.
    NotThisRepository,
    NoSuchTicket,
    /// A newer Atlas wrote the ticket.
    WrittenByNewer,
    /// The ticket's file cannot be read as one.
    Damaged,
    /// Another program was writing a ticket all the while.
    Busy,
    /// The ticket has no room left.
    Full,
    /// The disk or Git refused the ticket.
    NotWritten,
    ToolError,
    /// Only a test build has tools that are not ported yet.
    #[cfg(feature = "test-hooks")]
    NotPorted,
}

/// The fields a code derives from the call, written after the message.
#[derive(Debug, Serialize)]
#[serde(untagged)]
enum Details {
    UnknownTool(UnknownToolDetails),
    RetiredTool(RetiredToolDetails),
    UnknownArgument(UnknownArgumentDetails),
    AllowedValue(AllowedValueDetails),
    MissingNode(MissingNodeDetails),
    ProfileMissing(ProfileMissingDetails),
    ProfileNotFound(ProfileNotFoundDetails),
    ProfileRequired(ProfileRequiredDetails),
    LargeResponse(LargeResponseDetails),
    CompactUnavailable(CompactUnavailableDetails),
    NameClash(NameClashDetails),
    Current(CurrentDetails),
    UnknownFields(UnknownFieldDetails),
}

/// A handler's failure: a code, the words, and the fields the code derives from the call.
#[derive(Debug, Error)]
#[error("{message}")]
pub struct ToolError {
    code: ErrorCode,
    message: String,
    /// Boxed: most failures have none, and a `Result` of a tool is returned by every handler.
    details: Option<Box<Details>>,
}

impl ToolError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            details: None,
        }
    }

    /// Any failure with no more to say than its words, and a handler that stopped unexpectedly.
    pub fn failed(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::ToolError, message)
    }

    /// An argument the call got wrong.
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidArguments, message)
    }

    /// This failure with `words` at the end of its message.
    #[must_use]
    pub fn ending_in(mut self, words: &str) -> Self {
        self.message = format!("{} {words}", self.message);
        self
    }

    /// The failure of one row of a batch: the row's name leads its words unless they already name it.
    #[must_use]
    pub fn naming_row(mut self, row_name: &str) -> Self {
        if !self.message.contains(row_name) {
            self.message = format!("{row_name} {}", self.message);
        }
        self
    }

    pub fn code(&self) -> ErrorCode {
        self.code
    }

    pub fn message(&self) -> &str {
        &self.message
    }

    /// This failure as one row of a batch answer.
    pub fn as_row(&self) -> RowFailure<'_> {
        RowFailure {
            error: &self.message,
            error_code: self.code,
            details: self.details.as_deref(),
        }
    }

    /// What the text of a failed call says after the message: the file a refused write must be made
    /// from. A host that shows an agent only the text of a failure would otherwise hide it and leave
    /// a message that hands out a revision with nothing read.
    pub fn shown_beside_message(&self) -> Option<String> {
        match self.details.as_deref() {
            Some(Details::Current(current)) => answer_format::json::to_string(current).ok(),
            _ => None,
        }
    }

    /// The `structuredContent` of a failed call: `ok: false`, the code, the message and the fields
    /// the code derives.
    pub fn structured(&self) -> Structured<'_> {
        Structured {
            ok: false,
            error_code: self.code,
            error: &self.message,
            details: self.details.as_deref(),
        }
    }
}

/// The one place a refusal of the source-reading crate becomes a code: the kind it carries, never
/// the words it says.
impl From<source_scan::SourceScanError> for ToolError {
    fn from(error: source_scan::SourceScanError) -> Self {
        let message = error.to_string();
        match error.code() {
            source_scan::ScanErrorCode::Invalid => Self::invalid(message),
            source_scan::ScanErrorCode::NotFound => Self::new(ErrorCode::NotFound, message),
            source_scan::ScanErrorCode::Failed => Self::failed(message),
        }
    }
}

/// The one place a file the vault could not read becomes a code: one that changed while the call
/// read it is a `vault_conflict` (read it again), one that cannot be read at all a `tool_error`.
impl From<vault_document::FileReadError> for ToolError {
    fn from(error: vault_document::FileReadError) -> Self {
        let code = match &error {
            vault_document::FileReadError::Changed { .. } => ErrorCode::VaultConflict,
            vault_document::FileReadError::Unreadable { .. } => ErrorCode::ToolError,
        };
        Self::new(code, error.to_string())
    }
}

/// A backlink table asked about another read or target is a programming error in the caller,
/// so it is a `tool_error`; a file it could not read keeps that read's own code.
impl From<vault_document::BacklinkError> for ToolError {
    fn from(error: vault_document::BacklinkError) -> Self {
        match error {
            vault_document::BacklinkError::Read(read) => read.into(),
            other => Self::new(ErrorCode::ToolError, other.to_string()),
        }
    }
}

/// A failed row of a batch answer: the words and code of the failure and the fields its code
/// derives, written after the row's own `ok` and the name it was asked for.
#[derive(Serialize)]
pub struct RowFailure<'a> {
    error: &'a str,
    #[serde(rename = "errorCode")]
    error_code: ErrorCode,
    #[serde(flatten)]
    details: Option<&'a Details>,
}

/// The `structuredContent` of a failed call.
#[derive(Serialize)]
pub struct Structured<'a> {
    ok: bool,
    #[serde(rename = "errorCode")]
    error_code: ErrorCode,
    error: &'a str,
    #[serde(flatten)]
    details: Option<&'a Details>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use answer_format::json::to_string;

    #[test]
    fn a_refusal_of_the_source_reader_gets_its_code_from_its_kind_not_its_words() {
        use source_scan::SourceScanError;
        let sentence = "profile must be invalid, missing and not found all at once";
        let codes: Vec<ErrorCode> = [
            SourceScanError::invalid(sentence),
            SourceScanError::not_found(sentence),
            SourceScanError::failed(sentence),
            SourceScanError::NoCommit,
        ]
        .into_iter()
        .map(|error| ToolError::from(error).code())
        .collect();
        assert_eq!(
            codes,
            [
                ErrorCode::InvalidArguments,
                ErrorCode::NotFound,
                ErrorCode::ToolError,
                ErrorCode::ToolError
            ]
        );
    }

    #[test]
    fn a_file_that_changed_while_it_was_read_is_a_conflict_and_one_that_cannot_be_read_is_not() {
        use vault_document::FileReadError;
        let changed = ToolError::from(FileReadError::Changed {
            slug: "notes".to_string(),
        });
        let unreadable = ToolError::from(FileReadError::Unreadable {
            slug: "notes".to_string(),
            reason: "permission denied".to_string(),
        });
        assert_eq!(changed.code(), ErrorCode::VaultConflict);
        assert_eq!(unreadable.code(), ErrorCode::ToolError);
        assert!(changed.message().contains("changed on disk"));
    }

    #[test]
    fn every_code_is_written_as_agents_know_it() {
        let written: Vec<String> = [
            ErrorCode::InvalidArguments,
            ErrorCode::UnknownArgument,
            ErrorCode::UnknownTool,
            ErrorCode::ToolRetired,
            ErrorCode::NotFound,
            ErrorCode::AlreadyExists,
            ErrorCode::VaultConflict,
            ErrorCode::GuardRequired,
            ErrorCode::TooLarge,
            ErrorCode::ReadOnly,
            ErrorCode::ArchitectureProfileNotFound,
            ErrorCode::ArchitectureProfileMissing,
            ErrorCode::ArchitectureProfileRequired,
            ErrorCode::ToolError,
        ]
        .iter()
        .map(|code| to_string(code).expect("writes"))
        .collect();
        assert_eq!(
            written,
            [
                "\"invalid_arguments\"",
                "\"unknown_argument\"",
                "\"unknown_tool\"",
                "\"tool_retired\"",
                "\"not_found\"",
                "\"already_exists\"",
                "\"vault_conflict\"",
                "\"guard_required\"",
                "\"too_large\"",
                "\"read_only\"",
                "\"architecture_profile_not_found\"",
                "\"architecture_profile_missing\"",
                "\"architecture_profile_required\"",
                "\"tool_error\"",
            ]
        );
    }
}
