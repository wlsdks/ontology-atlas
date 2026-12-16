//! A failed send becomes one error code by its status or by the code Rust's send put in front of
//! its message, never by prose, so an unwritable audit file is never read as a network failure.

use super::super::AUDIT_BLOCKED_PREFIX;
use super::super::cloud_model::{CLOUD_MODEL_REFUSED, CLOUD_MODEL_UNCONFIRMED};
use super::super::http::TIMED_OUT_PREFIX;
use super::protocol::TurnErrorCode;

/// The code for a send that answered `status` (when it answered) with `message`, its body or
/// its `<code>: <detail>` failure.
pub(crate) fn error_code_for(status: Option<u16>, message: &str) -> TurnErrorCode {
    match status {
        Some(429) => return TurnErrorCode::RateLimited,
        Some(401 | 403) => return TurnErrorCode::Rejected,
        _ => {}
    }
    if message.contains(AUDIT_BLOCKED_PREFIX) {
        TurnErrorCode::AuditBlocked
    } else if message.contains(CLOUD_MODEL_REFUSED) {
        TurnErrorCode::CloudModel
    } else if message.contains(CLOUD_MODEL_UNCONFIRMED) {
        TurnErrorCode::CloudModelUnconfirmed
    } else if message.contains(TIMED_OUT_PREFIX) || says_timed_out(message) {
        TurnErrorCode::TimedOut
    } else {
        TurnErrorCode::NetworkFailed
    }
}

/// `/timed?\s*out/i`: a second net under the code, for a runner that words its own timeout.
fn says_timed_out(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();
    lower.match_indices("time").any(|(at, _)| {
        let rest = lower.get(at + 4..).unwrap_or_default();
        let after_d = rest.strip_prefix('d');
        [after_d, Some(rest)].into_iter().flatten().any(|tail| {
            tail.trim_start_matches(super::js_text::is_space)
                .starts_with("out")
        })
    })
}

/// The leading code of a thrown tool failure (`/^[a-z][a-z0-9_-]{0,48}(?=:|$)/` of the trimmed
/// message); only that code goes back to the model, never what a server said.
pub(crate) fn failure_code(message: &str) -> Option<&str> {
    let message = super::js_text::trim(message);
    let first = message.bytes().next()?;
    if !first.is_ascii_lowercase() {
        return None;
    }
    let length = message
        .bytes()
        .position(|byte| {
            !(byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_' || byte == b'-')
        })
        .unwrap_or(message.len());
    let ends_well = message
        .get(length..)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with(':'));
    (length <= 49 && ends_well).then(|| message.get(..length).unwrap_or_default())
}
