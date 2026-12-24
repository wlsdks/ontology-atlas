//! How a body leaves with its line. A body goes out only with the line `llm_audit::reserve` already
//! wrote for it: [`send_logged`] takes that line by value, refuses another host or other bytes than
//! it names, and records its end on every exit, so a send with no line does not compile. The agent
//! turn sends through it, and another module sends one [`LoggedPost`].

use std::time::{Duration, Instant};

use super::address::Address;
use super::http::{self, Answer, Call, Failure, Stop};
use crate::llm_audit::{self, AuditEnd, AuditOutcome, AuditReservation, EndNotRecorded};

/// Codes, not sentences, so the screen can branch and translate; matching prose
/// would turn a vault-write failure into "check your network".
pub(super) const AUDIT_BLOCKED_PREFIX: &str = "audit-blocked:";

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

// Called directly, `post` would skip the address and body checks; only `send_logged` calls a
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

/// One JSON request, sent with its line. No `Debug`: its headers hold a key.
pub(crate) struct LoggedPost<'a> {
    pub url: &'a str,
    pub headers: &'a [(String, String)],
    pub body: &'a str,
    pub total: Duration,
}

/// The one function that sends. It takes the reserved line by value, so the line exists before
/// the first byte leaves, and it records what came back whatever happened. A request the line does
/// not name, or one to an address no body may go to, is not sent, and the line says so. `outcome`
/// reads the status and the text of the answer, if one came, and how long it took in milliseconds.
pub(super) fn send_logged(
    line: AuditReservation,
    post: &LoggedPost<'_>,
    transport: &dyn Transport,
    stop: Stop<'_>,
    outcome: impl FnOnce(Option<(u16, &str)>, u64) -> AuditOutcome,
) -> Sent {
    let address = match named_by(&line, post) {
        Ok(address) => address,
        Err(why) => {
            let closed =
                llm_audit::record_end(line, &AuditOutcome::not_sent(), llm_audit::END_WAIT);
            return Sent {
                answer: Err(Failure::Invalid(why.into())),
                closed,
            };
        }
    };
    let call = Call::post(&address, post.body.as_bytes())
        .headers(post.headers)
        .total(post.total);
    let started = Instant::now();
    let answer = transport
        .post(&line, &call, stop)
        .map(|answer| (answer.status, answer.text()));
    let duration_ms = llm_audit::elapsed_ms(started);
    let read = answer
        .as_ref()
        .ok()
        .map(|(status, text)| (*status, text.as_str()));
    let closed = llm_audit::record_end(line, &outcome(read, duration_ms), llm_audit::END_WAIT);
    Sent { answer, closed }
}

/// The address `post` goes to when `line` names its host and its bytes; else why it stays here.
fn named_by(line: &AuditReservation, post: &LoggedPost<'_>) -> Result<Address, &'static str> {
    let address = Address::read(post.url)?;
    if address.host() == line.host() && llm_audit::sha256_hex(post.body) == line.payload_sha256() {
        Ok(address)
    } else {
        Err("audit-line-mismatch")
    }
}

/// The line's word for an answer, from its status and text; no answer is an [`AuditEnd::Error`].
pub(crate) type EndOfAnswer<'a> = &'a mut dyn FnMut(u16, &str) -> AuditEnd;

/// Sends `post`, once, to the host and with the bytes `line` names, and records how it ended. The
/// status and text come back only when the end was recorded.
pub(crate) fn send_with_line(
    line: AuditReservation,
    post: &LoggedPost<'_>,
    end: EndOfAnswer<'_>,
) -> Result<(u16, String), String> {
    send_over(&Network, line, post, end)
}

fn send_over(
    transport: &dyn Transport,
    line: AuditReservation,
    post: &LoggedPost<'_>,
    end: EndOfAnswer<'_>,
) -> Result<(u16, String), String> {
    let sent = send_logged(line, post, transport, Stop::Never, |answer, duration_ms| {
        AuditOutcome {
            outcome: answer.map_or(AuditEnd::Error, |(status, text)| end(status, text)),
            http_status: answer.map(|(status, _)| status),
            response_chars: answer.map_or(0, |(_, text)| text.chars().count()),
            duration_ms,
        }
    });
    sent.closed?;
    sent.answer.map_err(|failure| failure.coded())
}

/// [`send_with_line`] with `answer` in the network's place, for another module's test.
#[cfg(test)]
pub(crate) fn answer_with_line(
    line: AuditReservation,
    post: &LoggedPost<'_>,
    end: EndOfAnswer<'_>,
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
    send_over(&Planted(answer.0, answer.1.into()), line, post, end)
}

#[cfg(test)]
mod tests;
