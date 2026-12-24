//! How a body leaves with its line. A body goes out only with the line `llm_audit::reserve` already
//! wrote for it: [`send_logged`] takes that line by value, refuses another host or other bytes than
//! it names, and records its end on every exit, so a send with no line does not compile. The agent
//! turn sends through it, and another module sends one [`LoggedPost`].

use std::time::{Duration, Instant};

use super::http::{self, Answer, Call, Failure, Stop};
use crate::llm_audit::{self, AuditOutcome, AuditReservation, EndNotRecorded};

/// Codes, not sentences, so the screen can branch and translate; matching prose
/// would turn a vault-write failure into "check your network".
pub(super) const AUDIT_BLOCKED_PREFIX: &str = "audit-blocked:";

/// Derived from the URL so the audit `host` and the screen never drift from the real target.
pub(super) fn host_of(url: &str) -> &str {
    let without_scheme = url.split_once("://").map_or(url, |(_, rest)| rest);
    without_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or(without_scheme)
}

/// Carries one call to its host. `line` is the call's audit line, already on disk: nothing can
/// ask for a send without holding one.
pub(super) trait Transport: Send + Sync {
    fn post(
        &self,
        line: &AuditReservation,
        call: &Call<'_>,
        stop: Stop<'_>,
    ) -> Result<Answer, Failure>;
}

/// The app's transport: `http::send`, which follows no redirect for a call with headers.
pub(super) struct Network;

// Called directly, `post` would skip the host and body checks; only `send_logged` calls a
// transport (`agent_turn/tests/door_scan.rs`).
impl Transport for Network {
    #[expect(
        clippy::disallowed_methods,
        reason = "the one send of a logged body; `send_logged` hands it a reserved line"
    )]
    fn post(
        &self,
        _line: &AuditReservation,
        call: &Call<'_>,
        stop: Stop<'_>,
    ) -> Result<Answer, Failure> {
        http::send(call, stop, None)
    }
}

/// What came back from one send, its status and text or why there was none, and whether its
/// line was finished: an answer whose line could not be finished is never read.
#[derive(Debug)]
pub(super) struct Sent {
    pub answer: Result<(u16, String), Failure>,
    /// `Err` when the end could not be recorded.
    pub closed: Result<(), EndNotRecorded>,
}

/// The one function that sends. It takes the reserved line by value, so the line exists before
/// the first byte leaves, and it records what came back whatever happened. `outcome` reads the
/// status and the text of the answer, if one came, and how long it took in milliseconds.
pub(super) fn send_logged(
    line: AuditReservation,
    call: &Call<'_>,
    transport: &dyn Transport,
    stop: Stop<'_>,
    outcome: impl FnOnce(Option<(u16, &str)>, u64) -> AuditOutcome,
) -> Sent {
    let started = Instant::now();
    // The line names the host and the bytes it was written for; any others are refused, and the
    // line says so.
    let logged = host_of(call.url) == line.host()
        && std::str::from_utf8(call.body.unwrap_or_default())
            .is_ok_and(|body| llm_audit::sha256_hex(body) == line.payload_sha256());
    let answer = if logged {
        transport
            .post(&line, call, stop)
            .map(|answer| (answer.status, answer.text()))
    } else {
        Err(Failure::Invalid("audit-line-mismatch".into()))
    };
    let duration_ms = llm_audit::elapsed_ms(started);
    let read = answer
        .as_ref()
        .ok()
        .map(|(status, text)| (*status, text.as_str()));
    let closed = llm_audit::record_end(line, &outcome(read, duration_ms), llm_audit::END_WAIT);
    Sent { answer, closed }
}

/// One JSON request another module sends with its line. No `Debug`: its headers hold a key.
pub(crate) struct LoggedPost<'a> {
    pub url: &'a str,
    pub headers: &'a [(String, String)],
    pub body: &'a str,
    pub total: Duration,
}

/// The line's word for an answer, from its status and text; no answer is an `error`.
pub(crate) type OutcomeWord<'a> = &'a mut dyn FnMut(u16, &str) -> &'static str;

/// Sends `post`, once, to the host and with the bytes `line` names, and records how it ended. The
/// status and text come back only when the end was recorded.
pub(crate) fn send_with_line(
    line: AuditReservation,
    post: &LoggedPost<'_>,
    word: OutcomeWord<'_>,
) -> Result<(u16, String), String> {
    send_over(&Network, line, post, word)
}

fn send_over(
    transport: &dyn Transport,
    line: AuditReservation,
    post: &LoggedPost<'_>,
    word: OutcomeWord<'_>,
) -> Result<(u16, String), String> {
    let call = Call::post(post.url, post.body.as_bytes())
        .headers(post.headers)
        .total(post.total);
    let sent = send_logged(
        line,
        &call,
        transport,
        Stop::Never,
        |answer, duration_ms| AuditOutcome {
            outcome: answer
                .map_or("error", |(status, text)| word(status, text))
                .into(),
            http_status: answer.map(|(status, _)| status),
            response_chars: answer.map_or(0, |(_, text)| text.chars().count()),
            duration_ms,
        },
    );
    sent.closed?;
    sent.answer.map_err(|failure| failure.coded())
}

/// [`send_with_line`] with `answer` in the network's place, for another module's test.
#[cfg(test)]
pub(crate) fn answer_with_line(
    line: AuditReservation,
    post: &LoggedPost<'_>,
    word: OutcomeWord<'_>,
    answer: (u16, &str),
) -> Result<(u16, String), String> {
    struct Planted(u16, String);
    impl Transport for Planted {
        fn post(
            &self,
            _line: &AuditReservation,
            _call: &Call<'_>,
            _stop: Stop<'_>,
        ) -> Result<Answer, Failure> {
            Ok(Answer {
                status: self.0,
                headers: reqwest::header::HeaderMap::new(),
                body: self.1.clone().into_bytes(),
            })
        }
    }
    send_over(&Planted(answer.0, answer.1.into()), line, post, word)
}

#[cfg(test)]
mod tests;
