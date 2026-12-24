// The app's HTTP client (`llm/http.rs`) with three rules of its own: no proxy (an environment
// proxy would carry vault text off the machine), and a resolved name pinned to its loopback
// addresses. No redirect is followed, and the caller refuses any 3xx.

use super::super::address::Address;
use super::super::http::{self, Call, Failure, Flow, Receive, Route, Stop};
use super::EmbedError;
use super::loopback::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

pub(super) struct Request<'a> {
    pub url: &'a str,
    pub body: Option<&'a str>,
    pub timeout: Duration,
    pub pin: Option<&'a Pin>,
    /// A moment the request may not outlast, besides its own `timeout`; a question's one limit.
    pub deadline: Option<Instant>,
}

/// Bounds on a streamed answer: all bytes, the longest silence, the whole time.
#[derive(Debug, Clone, Copy)]
pub(crate) struct StreamLimits {
    pub max_bytes: u64,
    pub idle: Duration,
    pub total: Duration,
}

pub(super) trait Transport: Send + Sync {
    /// Status and body; a body over 4 MiB is an error, not a truncation.
    fn send(&self, request: &Request<'_>) -> Result<(u16, String), EmbedError>;
    /// `send` that answers `Cancelled` soon after `cancel` turns true; a transport that cannot
    /// stop a request in flight looks at it only before sending.
    fn send_until(
        &self,
        request: &Request<'_>,
        cancel: &AtomicBool,
    ) -> Result<(u16, String), EmbedError> {
        if cancel.load(Ordering::SeqCst) {
            return Err(EmbedError::Cancelled);
        }
        self.send(request)
    }
    /// Hands each body line to `on_line` until the stream ends, `on_line` returns
    /// false (then `None`), `cancel` turns true or a limit is passed; returns the
    /// status.
    fn stream(
        &self,
        request: &Request<'_>,
        limits: &StreamLimits,
        cancel: &AtomicBool,
        on_line: &mut dyn FnMut(&str) -> bool,
    ) -> Result<Option<u16>, EmbedError>;
}

pub(super) struct HttpTransport;

/// Never `Route::Environment`: a runner is on this computer whatever the proxy variables say.
pub(super) fn route<'a>(request: &Request<'a>) -> Route<'a> {
    match request.pin {
        Some(pin) => Route::Pinned {
            host: &pin.host,
            addresses: &pin.addresses,
        },
        None => Route::Direct,
    }
}

fn call<'a>(
    request: &Request<'a>,
    address: &'a Address,
    headers: &'a [(String, String)],
) -> Call<'a> {
    let call = match request.body {
        Some(body) => Call::post(address, body.as_bytes()).headers(headers),
        None => Call::get(request.url),
    };
    Call {
        route: route(request),
        ..call
    }
}

fn address_of(request: &Request<'_>) -> Result<Address, EmbedError> {
    Address::read(request.url).map_err(|code| EmbedError::Request(code.into()))
}

/// Sent only with a body, as before.
fn json_headers() -> Vec<(String, String)> {
    vec![("Content-Type".to_string(), "application/json".to_string())]
}

fn embed_error(failure: Failure) -> EmbedError {
    match failure {
        Failure::TimedOut | Failure::Deadline => EmbedError::TimedOut,
        Failure::TooLarge => EmbedError::ResponseTooLarge,
        Failure::Cancelled => EmbedError::Cancelled,
        other => EmbedError::Request(other.coded()),
    }
}

/// A pull reports progress many times a second; no single line is longer.
const MAX_STREAM_LINE_BYTES: usize = 64 * 1024;

/// Cuts a byte stream into trimmed, non-empty lines; O(received bytes), at most one line held.
struct Lines<'f> {
    partial: Vec<u8>,
    on_line: &'f mut dyn FnMut(&str) -> bool,
    stopped: bool,
    too_long: bool,
}

impl Lines<'_> {
    fn hand_over(&mut self, line: &[u8]) -> Flow {
        let text = String::from_utf8_lossy(line);
        let text = text.trim();
        if text.is_empty() || (self.on_line)(text) {
            Flow::More
        } else {
            self.stopped = true;
            Flow::Done
        }
    }

    fn finish(&mut self) {
        if !self.stopped && !self.too_long && !self.partial.is_empty() {
            let rest = std::mem::take(&mut self.partial);
            let _ = self.hand_over(&rest);
        }
    }
}

impl Receive for Lines<'_> {
    fn head(&mut self, _: u16, _: &reqwest::header::HeaderMap) -> Flow {
        Flow::More
    }

    fn chunk(&mut self, bytes: &[u8]) -> Flow {
        for piece in bytes.split_inclusive(|byte| *byte == b'\n') {
            self.partial.extend_from_slice(piece);
            if self.partial.len() > MAX_STREAM_LINE_BYTES {
                self.too_long = true;
                return Flow::Done;
            }
            if piece.ends_with(b"\n") {
                let line = std::mem::take(&mut self.partial);
                if self.hand_over(&line) == Flow::Done {
                    return Flow::Done;
                }
            }
        }
        Flow::More
    }
}

impl Transport for HttpTransport {
    fn send(&self, request: &Request<'_>) -> Result<(u16, String), EmbedError> {
        let address = address_of(request)?;
        let headers = json_headers();
        let call = call(request, &address, &headers).total(request.timeout);
        #[expect(
            clippy::disallowed_methods,
            reason = "a send inside `llm`, whose caller answers for the line"
        )]
        let sent = http::send(&call, Stop::Never, request.deadline);
        sent.map(|answer| (answer.status, answer.text()))
            .map_err(embed_error)
    }

    fn send_until(
        &self,
        request: &Request<'_>,
        cancel: &AtomicBool,
    ) -> Result<(u16, String), EmbedError> {
        let address = address_of(request)?;
        let headers = json_headers();
        let call = call(request, &address, &headers).total(request.timeout);
        #[expect(
            clippy::disallowed_methods,
            reason = "a send inside `llm`, whose caller answers for the line"
        )]
        let sent = http::send(&call, Stop::Flag(cancel), request.deadline);
        sent.map(|answer| (answer.status, answer.text()))
            .map_err(embed_error)
    }

    fn stream(
        &self,
        request: &Request<'_>,
        limits: &StreamLimits,
        cancel: &AtomicBool,
        on_line: &mut dyn FnMut(&str) -> bool,
    ) -> Result<Option<u16>, EmbedError> {
        let address = address_of(request)?;
        let headers = json_headers();
        let call = Call {
            connect: Some(request.timeout),
            idle: Some(limits.idle),
            max_body: limits.max_bytes,
            ..call(request, &address, &headers).total(limits.total)
        };
        let mut lines = Lines {
            partial: Vec::new(),
            on_line,
            stopped: false,
            too_long: false,
        };
        #[expect(
            clippy::disallowed_methods,
            reason = "a send inside `llm`, whose caller answers for the line"
        )]
        let status = http::stream(&call, Stop::Flag(cancel), request.deadline, &mut lines)
            .map_err(embed_error)?;
        if lines.too_long {
            return Err(EmbedError::ResponseTooLarge);
        }
        if lines.stopped {
            return Ok(None);
        }
        lines.finish();
        Ok((!lines.stopped).then_some(status))
    }
}
