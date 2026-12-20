// One GET per call through the app's HTTP client, which follows no redirect, so the caller checks
// each Location's host first. No proxy is used, and the request names nothing about the app: it
// carries Host, the client's `Accept: */*` and, when resuming, Range.

use super::super::super::http::{self, Call, Failure, Flow, Receive, Route, Stop};
use super::super::EmbedError;
use reqwest::header::HeaderMap;
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};

/// `Content-Range: bytes <start>-<end>/<total>`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ContentRange {
    pub start: u64,
    pub end: u64,
    pub total: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Head {
    pub status: u16,
    pub location: Option<String>,
    pub content_length: Option<u64>,
    pub content_range: Option<ContentRange>,
}

/// Receives one response: the head first, then the body in order.
pub(crate) trait Sink {
    /// `Ok(false)` ends the request after the head (a redirect, say).
    fn head(&mut self, head: &Head) -> Result<bool, EmbedError>;
    fn body(&mut self, chunk: &[u8]) -> Result<(), EmbedError>;
}

pub(crate) trait Fetch: Send + Sync {
    /// GETs `url` from byte `from` (a Range header when above 0) without
    /// following redirects. Returns `Cancelled` once `cancel` turns true.
    fn get(
        &self,
        url: &str,
        from: u64,
        cancel: &AtomicBool,
        sink: &mut dyn Sink,
    ) -> Result<(), EmbedError>;
}

const MAX_HEAD_BYTES: usize = 64 * 1024;

pub(crate) struct HttpFetch {
    /// Refuses a plain `http` address; off only in tests against a local server.
    pub https_only: bool,
    pub connect_timeout: Duration,
    /// The longest a transfer may stay silent.
    pub idle: Duration,
    /// The slowest a transfer may go: a trickle that never falls silent still ends.
    pub slowest: Rate,
    /// Whether the environment the app sees names a proxy; read only when a connect failed.
    pub proxy_named: fn() -> bool,
}

pub(crate) const HTTPS_ONLY: HttpFetch = HttpFetch {
    https_only: true,
    connect_timeout: Duration::from_secs(20),
    idle: Duration::from_secs(60),
    slowest: Rate {
        bytes: 60,
        window: Duration::from_secs(60),
    },
    proxy_named: proxy_in_env,
};

/// At least `bytes` in each `window` of the body.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Rate {
    pub bytes: u64,
    pub window: Duration,
}

/// The variables a proxy for an https download is named in.
const PROXY_VARIABLES: [&str; 4] = ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"];

pub(crate) fn proxy_in_env() -> bool {
    PROXY_VARIABLES
        .iter()
        .any(|name| std::env::var_os(name).is_some_and(|value| !value.is_empty()))
}

/// A host that could not be looked up or reached. Offline is a failed download; only when a proxy
/// is named, so the network may allow no direct connection, is it `NoDirectConnection`.
pub(crate) fn connect_failed(proxy_named: bool) -> EmbedError {
    if proxy_named {
        EmbedError::NoDirectConnection
    } else {
        EmbedError::Request("connect-failed".into())
    }
}

impl HttpFetch {
    fn call<'a>(&self, url: &'a str, range: &'a [(String, String)]) -> Call<'a> {
        Call {
            route: Route::Direct,
            https_only: self.https_only,
            user_agent: false,
            connect: Some(self.connect_timeout),
            idle: Some(self.idle),
            max_body: u64::MAX,
            ..Call::get(url).headers(range)
        }
    }
}

/// The Range header asking for the rest of a file from byte `from`; none from the start.
fn range_from(from: u64) -> Vec<(String, String)> {
    if from > 0 {
        vec![("Range".to_string(), format!("bytes={from}-"))]
    } else {
        Vec::new()
    }
}

/// Hands a response to a `Sink`, keeping the first error it raises, and ends a body that
/// arrives slower than `slowest`.
struct ToSink<'s> {
    sink: &'s mut dyn Sink,
    error: Option<EmbedError>,
    slowest: Rate,
    /// When the current window began and the bytes it has had.
    window: (Instant, u64),
}

impl Receive for ToSink<'_> {
    fn head(&mut self, status: u16, headers: &HeaderMap) -> Flow {
        self.window = (Instant::now(), 0);
        match head_of(status, headers).and_then(|head| self.sink.head(&head)) {
            Ok(true) => Flow::More,
            Ok(false) => Flow::Done,
            Err(error) => {
                self.error = Some(error);
                Flow::Done
            }
        }
    }

    fn chunk(&mut self, bytes: &[u8]) -> Flow {
        let (began, had) = self.window;
        let had = had + bytes.len() as u64;
        self.window = (began, had);
        if began.elapsed() >= self.slowest.window {
            if had < self.slowest.bytes {
                self.error = Some(EmbedError::TimedOut);
                return Flow::Done;
            }
            self.window = (Instant::now(), 0);
        }
        match self.sink.body(bytes) {
            Ok(()) => Flow::More,
            Err(error) => {
                self.error = Some(error);
                Flow::Done
            }
        }
    }
}

impl Fetch for HttpFetch {
    fn get(
        &self,
        url: &str,
        from: u64,
        cancel: &AtomicBool,
        sink: &mut dyn Sink,
    ) -> Result<(), EmbedError> {
        let range = range_from(from);
        let mut to_sink = ToSink {
            sink,
            error: None,
            slowest: self.slowest,
            window: (Instant::now(), 0),
        };
        #[expect(
            clippy::disallowed_methods,
            reason = "the app's own send; only the agent turn is held to `send_logged`"
        )]
        let streamed = http::stream(
            &self.call(url, &range),
            Stop::Flag(cancel),
            None,
            &mut to_sink,
        );
        if let Some(error) = to_sink.error {
            return Err(error);
        }
        streamed.map(|_| ()).map_err(|failure| match failure {
            Failure::TimedOut | Failure::Deadline => EmbedError::TimedOut,
            Failure::Cancelled => EmbedError::Cancelled,
            Failure::HostNotFound | Failure::ConnectionRefused => {
                connect_failed((self.proxy_named)())
            }
            other => EmbedError::Request(other.coded()),
        })
    }
}

/// The parts of a response head the download reads; a head over 64 KiB is refused.
pub(crate) fn head_of(status: u16, headers: &HeaderMap) -> Result<Head, EmbedError> {
    let size: usize = headers
        .iter()
        .map(|(name, value)| name.as_str().len() + value.len() + 4)
        .sum();
    if size > MAX_HEAD_BYTES {
        return Err(EmbedError::ResponseTooLarge);
    }
    let text = |name: &str| {
        headers
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(str::trim)
    };
    Ok(Head {
        status,
        location: text("location").map(str::to_string),
        content_length: text("content-length").and_then(|value| value.parse().ok()),
        content_range: text("content-range").and_then(parse_content_range),
    })
}

fn parse_content_range(value: &str) -> Option<ContentRange> {
    let rest = value.strip_prefix("bytes ")?;
    let (span, total) = rest.split_once('/')?;
    let (start, end) = span.split_once('-')?;
    Some(ContentRange {
        start: start.trim().parse().ok()?,
        end: end.trim().parse().ok()?,
        total: total.trim().parse().ok()?,
    })
}
