//! A meaning-transition record: prepared, verified and parsed by the rules the archive keeps
//! records with (the `meaning-transition-record` crate), for the page that seals a decision and
//! archives it.
//!
//! A record crosses as JSON text, not as an argument object: the IPC layer reads arguments into a
//! map sorted by key, and a record's Markdown writes its fields in the order the record holds them.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use meaning_transition_record::{Json, PrepareAnswer, VerifyAnswer};

/// Prepares a record from its input, sealing the decision artifact when the input names none.
#[tauri::command(async)]
pub(crate) fn meaning_transition_prepare(input: String) -> Result<PrepareAnswer, String> {
    meaning_transition_record::prepare_text(&input).map_err(|error| error.to_string())
}

/// Checks a record and gives its Markdown and decision artifact, or `unverified`.
#[tauri::command(async)]
pub(crate) fn meaning_transition_verify(record: String) -> Result<VerifyAnswer, String> {
    meaning_transition_record::verify_text(&record).map_err(|error| error.to_string())
}

/// Reads a record's Markdown; with `next`, also checks that `next` links to it.
#[tauri::command(async)]
pub(crate) fn meaning_transition_parse(
    markdown: String,
    next: Option<String>,
) -> Result<Json, String> {
    meaning_transition_record::parse_text(&markdown, next.as_deref())
        .map_err(|error| error.to_string())
}
