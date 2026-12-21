//! The faked runtime's answer to the meaning-transition record, by the rules the app's own
//! commands call. Each line carries the command's arguments as the app's command takes them,
//! records as JSON text.

use meaning_transition_record::{Json, PrepareAnswer, RecordError, VerifyAnswer};
use serde::Deserialize;

/// What a `meaning_transition_prepare` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct PrepareAsked {
    input: String,
}

pub(super) fn prepare(asked: &PrepareAsked) -> Result<PrepareAnswer, RecordError> {
    meaning_transition_record::prepare_text(&asked.input)
}

/// What a `meaning_transition_verify` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct VerifyAsked {
    record: String,
}

pub(super) fn verify(asked: &VerifyAsked) -> Result<VerifyAnswer, RecordError> {
    meaning_transition_record::verify_text(&asked.record)
}

/// What a `meaning_transition_parse` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct ParseAsked {
    markdown: String,
    #[serde(default)]
    next: Option<String>,
}

pub(super) fn parse(asked: &ParseAsked) -> Result<Json, RecordError> {
    meaning_transition_record::parse_text(&asked.markdown, asked.next.as_deref())
}
