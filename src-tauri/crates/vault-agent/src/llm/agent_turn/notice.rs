//! A failed send becomes one error code by what failed, never by prose: the send names its cause
//! as a `SendFailure`, and an answered error by its status and the provider's own error type, so
//! nothing a provider wrote can make an unwritable audit file or a refused key of it.

use super::ordered_json::{self, Json};
use super::protocol::TurnErrorCode;
use super::rounds::SendFailure;

/// The longest provider message shown under Details, in characters.
const SHOWN_MESSAGE_CHARS: usize = 200;

/// The error types by which OpenAI (`code`), Anthropic and OpenAI-compatible runners (`type`)
/// and Gemini (`status`) say a model name is not theirs.
const MODEL_UNKNOWN_TYPES: [&str; 3] = ["model_not_found", "not_found_error", "NOT_FOUND"];

/// The code and detail of a send that brought back no answer; `None` for one Stop dropped.
pub(crate) fn send_failure_error(failure: &SendFailure) -> Option<(TurnErrorCode, Option<String>)> {
    let code = match failure {
        SendFailure::Cancelled => return None,
        SendFailure::KeyUnreadable => TurnErrorCode::KeyUnreadable,
        SendFailure::ModelInvalid => TurnErrorCode::ModelInvalid,
        SendFailure::CloudModel => TurnErrorCode::CloudModel,
        SendFailure::CloudModelUnconfirmed => TurnErrorCode::CloudModelUnconfirmed,
        SendFailure::AuditBlocked => TurnErrorCode::AuditBlocked,
        SendFailure::Unreachable => TurnErrorCode::NetworkFailed,
        SendFailure::TimedOut => TurnErrorCode::TimedOut,
        SendFailure::AnswerUnrecorded(why) => {
            return Some((TurnErrorCode::AnswerUnrecorded, Some(why.clone())));
        }
        SendFailure::Failed(detail) => return Some((TurnErrorCode::Failed, Some(detail.clone()))),
    };
    Some((code, None))
}

/// The code and detail of an answer whose status is not 2xx. 429 and 401/403 keep their own
/// sentences; any other status says the provider answered, with the status and, when it is safe
/// to show, the provider's own short message under Details.
pub(crate) fn answered_error(
    status: u16,
    body: &str,
    mentions_key: bool,
) -> (TurnErrorCode, Option<String>) {
    match status {
        429 => return (TurnErrorCode::RateLimited, None),
        401 | 403 => return (TurnErrorCode::Rejected, None),
        _ => {}
    }
    let error = ordered_json::parse(body).and_then(|answer| answer.get("error").cloned());
    let model_unknown = matches!(status, 400 | 404)
        && error.as_ref().is_some_and(|error| {
            ["code", "type", "status"].iter().any(|field| {
                error
                    .get(field)
                    .and_then(Json::as_str)
                    .is_some_and(|kind| MODEL_UNKNOWN_TYPES.contains(&kind))
            })
        });
    let message = error
        .as_ref()
        .and_then(|error| match error {
            Json::String(text) => Some(text.as_str()),
            _ => error.get("message").and_then(Json::as_str),
        })
        .filter(|_| !mentions_key)
        .and_then(shown_message);
    let detail = match message {
        Some(message) => format!("HTTP {status}: {message}"),
        None => format!("HTTP {status}"),
    };
    let code = if model_unknown {
        TurnErrorCode::ModelUnknown
    } else {
        TurnErrorCode::ProviderError
    };
    (code, Some(detail))
}

/// A provider's message as one line a person may read: control characters gone, spaces
/// squeezed, at most `SHOWN_MESSAGE_CHARS` characters.
pub(crate) fn shown_message(message: &str) -> Option<String> {
    let plain: String = message
        .chars()
        .map(|character| {
            if character.is_control() {
                ' '
            } else {
                character
            }
        })
        .collect();
    let line = plain.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.is_empty() {
        return None;
    }
    Some(match line.char_indices().nth(SHOWN_MESSAGE_CHARS) {
        Some((cut, _)) => format!("{}…", line[..cut].trim_end()),
        None => line,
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

#[cfg(test)]
mod tests {
    use super::{SendFailure, TurnErrorCode, send_failure_error};

    /// A ledger line that could not be reserved is said as such, never as a network failure:
    /// `send_failure_error` matches every `SendFailure` with no catch-all arm, so a new cause
    /// cannot fall into another's sentence unnoticed.
    #[test]
    fn a_line_that_could_not_be_reserved_reads_as_audit_blocked() {
        let (code, detail) = send_failure_error(&SendFailure::AuditBlocked).unwrap();
        assert_eq!(code, TurnErrorCode::AuditBlocked);
        assert_eq!(serde_json::to_value(code).unwrap(), "audit-blocked");
        assert_eq!(detail, None);
    }
}
