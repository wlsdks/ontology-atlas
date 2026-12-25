// Every HTTP request the app makes itself, on reqwest over rustls and Tauri's runtime: a key or
// vault text stays in this process until written to the connection. Each call states its proxy
// route, redirect rule and bounds: docs/records/decisions/2026-12-10-http-in-process-on-reqwest-3ac8ace0-8e42-4486-9330-a055783e1d69.md

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use std::future::Future;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use super::address::Address;

/// The screen matches `timed-out:` by prefix, colon included.
pub(crate) const TIMED_OUT_PREFIX: &str = "timed-out:";
/// A whole answer read into memory is refused past this, not cut short.
pub(crate) const MAX_BODY_BYTES: u64 = 4 * 1024 * 1024;
const LOCALHOST: &str = "localhost";
/// Port 0: the address keeps the port the URL names.
const LOCALHOST_ADDRESSES: [SocketAddr; 2] = [
    SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 0),
    SocketAddr::new(IpAddr::V6(Ipv6Addr::LOCALHOST), 0),
];
/// How often a waiting call looks at a stop flag.
const STOP_POLL: Duration = Duration::from_millis(50);
/// GitHub refuses a request without one.
/// The version is the app's, which `build.rs` reads: this crate's own never changes.
pub const USER_AGENT: &str = concat!("ontology-atlas/", env!("ATLAS_APP_VERSION"));

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Method {
    Get,
    Post,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Route<'a> {
    /// Through the proxy `HTTPS_PROXY`, `ALL_PROXY` or `HTTP_PROXY` names, unless `NO_PROXY`
    /// lists the host (either case, read as the call starts); never the OS proxy settings.
    Environment,
    /// Straight to the host, whatever the environment names.
    Direct,
    /// Direct, and `host` connects only to `addresses`, so a later lookup cannot move it.
    Pinned {
        host: &'a str,
        addresses: &'a [IpAddr],
    },
}

impl Route<'_> {
    /// The screen promises a loopback request stays on this computer, so it never meets a proxy;
    /// any other host keeps the environment the person set up for it.
    pub(crate) fn for_url(url: &str) -> Self {
        if super::local_endpoint::is_loopback_url(url) {
            Route::Direct
        } else {
            Route::Environment
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Redirects {
    /// A 3xx comes back as the answer.
    Refuse,
    /// Up to this many hops, each to https; only for a call with no headers of its own, so a
    /// key never reaches a host the caller did not name.
    FollowHttps(usize),
}

/// Where a call goes. One with a body has an [`Address`], which is not read a second time.
#[derive(Clone, Copy)]
pub enum Place<'a> {
    Text(&'a str),
    Read(&'a reqwest::Url),
}

impl Place<'_> {
    #[cfg(any(test, feature = "test-hooks"))]
    pub fn as_str(&self) -> &str {
        match self {
            Self::Text(text) => text,
            Self::Read(url) => url.as_str(),
        }
    }

    fn url(self) -> Result<reqwest::Url, Failure> {
        match self {
            Self::Text(text) => {
                reqwest::Url::parse(text).map_err(|error| Failure::Invalid(error.to_string()))
            }
            Self::Read(url) => Ok(url.clone()),
        }
    }
}

/// One request and every bound on it. No `Debug`: its headers hold keys. Only this crate makes one.
#[derive(Clone, Copy)]
pub struct Call<'a> {
    pub(crate) method: Method,
    pub place: Place<'a>,
    pub(crate) headers: &'a [(String, String)],
    pub body: Option<&'a [u8]>,
    pub(crate) route: Route<'a>,
    pub(crate) redirects: Redirects,
    /// Refuses an `http` address before connecting.
    pub(crate) https_only: bool,
    /// Off for the model download, which names nothing about the app.
    pub(crate) user_agent: bool,
    pub(crate) connect: Option<Duration>,
    pub total: Option<Duration>,
    /// The longest the answer may stay silent.
    pub(crate) idle: Option<Duration>,
    pub(crate) max_body: u64,
}

impl<'a> Call<'a> {
    pub(crate) fn get(url: &'a str) -> Self {
        Self {
            method: Method::Get,
            place: Place::Text(url),
            headers: &[],
            body: None,
            route: Route::for_url(url),
            redirects: Redirects::Refuse,
            https_only: false,
            user_agent: true,
            connect: None,
            total: None,
            idle: None,
            max_body: MAX_BODY_BYTES,
        }
    }

    pub(crate) fn post(address: &'a Address, body: &'a [u8]) -> Self {
        let url = address.url();
        Self {
            method: Method::Post,
            place: Place::Read(url),
            body: Some(body),
            ..Self::get(url.as_str())
        }
    }

    pub(crate) fn headers(self, headers: &'a [(String, String)]) -> Self {
        Self { headers, ..self }
    }

    pub(crate) fn total(self, total: Duration) -> Self {
        Self {
            total: Some(total),
            ..self
        }
    }
}

/// What ends a call early besides its own limits.
pub enum Stop<'a> {
    Never,
    /// Someone sets this flag.
    Flag(&'a AtomicBool),
    /// A message arrives, or its sender goes away.
    Signal(&'a mut tokio::sync::oneshot::Receiver<()>),
}

impl Stop<'_> {
    fn already(&mut self) -> bool {
        match self {
            Stop::Never => false,
            Stop::Flag(flag) => flag.load(Ordering::SeqCst),
            Stop::Signal(receiver) => !matches!(
                receiver.try_recv(),
                Err(tokio::sync::oneshot::error::TryRecvError::Empty)
            ),
        }
    }

    async fn reached(self) {
        match self {
            Stop::Never => std::future::pending().await,
            Stop::Flag(flag) => {
                while !flag.load(Ordering::SeqCst) {
                    tokio::time::sleep(STOP_POLL).await;
                }
            }
            Stop::Signal(receiver) => {
                let _ = receiver.await;
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Failure {
    /// The call could not be built: an address, header or redirect rule the client refuses.
    Invalid(String),
    HostNotFound,
    /// Nothing accepted the connection, or the network could not reach the host.
    ConnectionRefused,
    Tls,
    /// The call's own total, connect or silence limit passed.
    TimedOut,
    /// The caller's deadline passed.
    Deadline,
    Cancelled,
    TooLarge,
    /// Connected, then the exchange broke off.
    Broken(String),
}

impl Failure {
    /// The codes the screen already branches on (`messages/<locale>/failures.json`).
    #[expect(
        clippy::use_self,
        reason = "agent-notice-codes.contract.test.ts reads the timeout arms by their type name"
    )]
    pub fn coded(&self) -> String {
        use atlas_contract::coded_error::coded;
        match self {
            Self::Invalid(detail) => coded("request-failed", detail),
            Self::HostNotFound => coded("host-not-found", ""),
            Self::ConnectionRefused => coded("connection-refused", ""),
            Self::Tls => coded("tls-failed", ""),
            Failure::TimedOut => format!("{TIMED_OUT_PREFIX} request limit"),
            Failure::Deadline => format!("{TIMED_OUT_PREFIX} deadline"),
            Self::Cancelled => coded("cancelled", ""),
            Self::TooLarge => coded("no-response", "body_limit_bytes"),
            Self::Broken(detail) => coded("no-response", detail),
        }
    }
}

/// A whole answer: any status, a 3xx included.
#[derive(Debug)]
pub struct Answer {
    pub status: u16,
    pub headers: HeaderMap,
    pub body: Vec<u8>,
}

impl Answer {
    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }
}

/// Whether a streamed answer should keep coming.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Flow {
    More,
    Done,
}

/// Receives one streamed answer: the head first, then the body in order.
pub trait Receive {
    fn head(&mut self, status: u16, headers: &HeaderMap) -> Flow;
    fn chunk(&mut self, bytes: &[u8]) -> Flow;
}

/// [`send`] with `call` going to `url` instead, its headers, body and bounds kept: a test's own
/// server in the vendor's place.
#[cfg(feature = "test-hooks")]
pub fn send_elsewhere(call: &Call<'_>, url: &str, stop: Stop<'_>) -> Result<Answer, Failure> {
    let rerouted = Call {
        place: Place::Text(url),
        route: Route::for_url(url),
        ..*call
    };
    #[expect(
        clippy::disallowed_methods,
        reason = "the stand-in of a test for `Network::post`, to its own server"
    )]
    send(&rerouted, stop, None)
}

/// Sends `call` and reads its whole answer, at most `call.max_body` bytes.
pub(crate) fn send(
    call: &Call<'_>,
    stop: Stop<'_>,
    deadline: Option<Instant>,
) -> Result<Answer, Failure> {
    let max = call.max_body;
    let prepared = prepare(call)?;
    bounded(stop, deadline, async move {
        let mut response = prepared.run().await?;
        if response.content_length().is_some_and(|length| length > max) {
            return Err(Failure::TooLarge);
        }
        let status = response.status().as_u16();
        let headers = std::mem::take(response.headers_mut());
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(classify)? {
            if (body.len() + chunk.len()) as u64 > max {
                return Err(Failure::TooLarge);
            }
            body.extend_from_slice(&chunk);
        }
        Ok(Answer {
            status,
            headers,
            body,
        })
    })
}

/// Sends `call` and hands its answer to `receive` as it arrives; returns the status. Ends early,
/// with `Ok`, once `receive` answers `Flow::Done`.
pub(crate) fn stream(
    call: &Call<'_>,
    stop: Stop<'_>,
    deadline: Option<Instant>,
    receive: &mut dyn Receive,
) -> Result<u16, Failure> {
    let max = call.max_body;
    let prepared = prepare(call)?;
    bounded(stop, deadline, async move {
        let mut response = prepared.run().await?;
        let status = response.status().as_u16();
        if receive.head(status, response.headers()) == Flow::Done {
            return Ok(status);
        }
        let mut seen = 0u64;
        while let Some(chunk) = response.chunk().await.map_err(classify)? {
            seen = seen.saturating_add(chunk.len() as u64);
            if seen > max {
                return Err(Failure::TooLarge);
            }
            if receive.chunk(&chunk) == Flow::Done {
                return Ok(status);
            }
        }
        Ok(status)
    })
}

/// `send` for the callers that want status and text and the screen's error codes.
pub(crate) fn send_text(call: &Call<'_>, stop: Stop<'_>) -> Result<(u16, String), String> {
    #[expect(
        clippy::disallowed_methods,
        reason = "a send inside `llm`, whose caller answers for the line"
    )]
    let sent = send(call, stop, None);
    sent.map(|answer| (answer.status, answer.text()))
        .map_err(|failure| failure.coded())
}

struct Prepared {
    client: reqwest::Client,
    request: reqwest::Request,
}

impl Prepared {
    async fn run(self) -> Result<reqwest::Response, Failure> {
        #[expect(
            clippy::disallowed_methods,
            reason = "a send inside `llm`, whose caller answers for the line"
        )]
        let sent = self.client.execute(self.request).await;
        sent.map_err(classify)
    }
}

fn prepare(call: &Call<'_>) -> Result<Prepared, Failure> {
    let url = call.place.url()?;
    if !matches!(url.scheme(), "http" | "https") || (call.https_only && url.scheme() != "https") {
        return Err(Failure::Invalid("scheme-refused".into()));
    }
    // A followed 307 or 308 resends the body, and any hop would carry the headers.
    if matches!(call.redirects, Redirects::FollowHttps(_))
        && (!call.headers.is_empty() || call.body.is_some())
    {
        return Err(Failure::Invalid("redirect-with-content".into()));
    }
    let mut headers = HeaderMap::new();
    for (name, value) in call.headers {
        let name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| Failure::Invalid("header-name".into()))?;
        // `from_str` refuses CR, LF and other controls, so a value cannot start another header.
        let value =
            HeaderValue::from_str(value).map_err(|_| Failure::Invalid("header-value".into()))?;
        headers.append(name, value);
    }
    let client = client(call, &url)?;
    let method = match call.method {
        Method::Get => reqwest::Method::GET,
        Method::Post => reqwest::Method::POST,
    };
    let mut request = client.request(method, url).headers(headers);
    if let Some(body) = call.body {
        request = request.body(body.to_vec());
    }
    let request = request
        .build()
        .map_err(|error| Failure::Invalid(innermost(&error)))?;
    Ok(Prepared { client, request })
}

fn client(call: &Call<'_>, url: &reqwest::Url) -> Result<reqwest::Client, Failure> {
    install_tls_provider();
    let mut builder = reqwest::Client::builder()
        .redirect(redirect_policy(call.redirects))
        .https_only(call.https_only)
        // One connection per call, closed with it: nothing outlives the call.
        .pool_max_idle_per_host(0)
        // Each send is one audit line: the client never sends a copy of its own accord, whatever
        // protocol features are turned on later.
        .retry(reqwest::retry::never());
    if call.user_agent {
        builder = builder.user_agent(USER_AGENT);
    }
    if !matches!(call.route, Route::Pinned { .. })
        && url
            .host_str()
            .is_some_and(|host| host.eq_ignore_ascii_case(LOCALHOST))
    {
        // `localhost` is this computer whatever a resolver or hosts file answers.
        builder = builder.resolve_to_addrs(LOCALHOST, &LOCALHOST_ADDRESSES);
    }
    #[cfg(test)]
    if let Some(resolver) = tests::planted_resolver() {
        builder = builder.dns_resolver(resolver);
    }
    builder = match call.route {
        Route::Environment => builder,
        Route::Direct => builder.no_proxy(),
        Route::Pinned { host, addresses } => {
            if !url
                .host_str()
                .is_some_and(|named| named.eq_ignore_ascii_case(host))
                || addresses.is_empty()
            {
                return Err(Failure::Invalid("pin-mismatch".into()));
            }
            // Port 0: the address keeps the port the URL names.
            let pinned: Vec<SocketAddr> = addresses
                .iter()
                .map(|address| SocketAddr::new(*address, 0))
                .collect();
            builder.no_proxy().resolve_to_addrs(host, &pinned)
        }
    };
    if let Some(connect) = call.connect {
        builder = builder.connect_timeout(connect);
    }
    if let Some(total) = call.total {
        builder = builder.timeout(total);
    }
    if let Some(idle) = call.idle {
        builder = builder.read_timeout(idle);
    }
    builder
        .build()
        .map_err(|error| Failure::Invalid(innermost(&error)))
}

fn redirect_policy(redirects: Redirects) -> reqwest::redirect::Policy {
    match redirects {
        Redirects::Refuse => reqwest::redirect::Policy::none(),
        Redirects::FollowHttps(limit) => reqwest::redirect::Policy::custom(move |attempt| {
            if attempt.previous().len() > limit {
                attempt.error("too-many-redirects")
            } else if attempt.url().scheme() != "https" {
                attempt.error("redirect-left-https")
            } else {
                attempt.follow()
            }
        }),
    }
}

/// reqwest, here and in the updater plugin, links rustls with no provider of its own and panics
/// on its first client without a process default. The app installs it as it starts; a caller that
/// never ran the app's start, such as a test, installs it here.
pub fn install_tls_provider() {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        // Losing a race to another installer leaves an equal provider in place.
        let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    }
}

/// Runs `work` until it ends, `stop` is reached or `deadline` passes, whichever is first; an
/// unfinished `work` is dropped, which closes its connection.
fn bounded<T>(
    mut stop: Stop<'_>,
    deadline: Option<Instant>,
    work: impl Future<Output = Result<T, Failure>>,
) -> Result<T, Failure> {
    if stop.already() {
        return Err(Failure::Cancelled);
    }
    if deadline.is_some_and(|deadline| Instant::now() >= deadline) {
        return Err(Failure::Deadline);
    }
    block_on(async move {
        use futures_util::future::{Either, select};
        let late = async move {
            match deadline {
                Some(deadline) => tokio::time::sleep_until(deadline.into()).await,
                None => std::future::pending().await,
            }
        };
        let stopped = std::pin::pin!(stop.reached());
        let late = std::pin::pin!(late);
        let work = std::pin::pin!(work);
        match select(select(stopped, late), work).await {
            Either::Left((Either::Left(_), _)) => Err(Failure::Cancelled),
            Either::Left((Either::Right(_), _)) => Err(Failure::Deadline),
            Either::Right((result, _)) => result,
        }
    })
}

/// Callers wait synchronously, some on a runtime worker (`#[tauri::command(async)]` bodies), some
/// on the blocking pool or a plain thread; each gives up its worker slot and drives `work` on the
/// app's one runtime, so no second runtime exists.
fn block_on<F: Future>(work: F) -> F::Output {
    let runtime = tauri::async_runtime::handle();
    tokio::task::block_in_place(move || runtime.block_on(work))
}

/// The screen's categories, told apart by the error's causes rather than its wording.
#[expect(
    clippy::needless_pass_by_value,
    reason = "a `map_err` adapter takes the error it is handed"
)]
fn classify(error: reqwest::Error) -> Failure {
    if error.is_timeout() {
        return Failure::TimedOut;
    }
    if causes(&error).any(is_tls) {
        return Failure::Tls;
    }
    // hyper-util and reqwest name connect steps only in text, and a SOCKS error hides its
    // cause; no type they export says which step failed.
    let text = |test: &dyn Fn(&str) -> bool| causes(&error).any(|cause| test(&cause.to_string()));
    if text(&|cause| cause == "dns error" || cause == "error resolving for socks proxy") {
        return Failure::HostNotFound;
    }
    if text(&|cause| cause == "SOCKS error: failed to create underlying connection") {
        // The SOCKS proxy itself could not be reached, as with a down HTTP proxy.
        return Failure::ConnectionRefused;
    }
    let tcp = text(&|cause| cause.starts_with("tcp "));
    if !tcp
        && text(&|cause| cause.starts_with("tunnel error: ") || cause.starts_with("SOCKS error: "))
    {
        // The proxy was reached and refused the tunnel or broke it off.
        return Failure::Broken("proxy-tunnel".into());
    }
    if error.is_connect() {
        let https = error.url().is_some_and(|url| url.scheme() == "https");
        return if https && !tcp && causes(&error).any(is_cut_off) {
            // Connected, then the handshake ended before any certificate: a reset or EOF.
            Failure::Tls
        } else {
            Failure::ConnectionRefused
        };
    }
    if error.is_redirect() || error.is_builder() {
        return Failure::Invalid(innermost(&error));
    }
    Failure::Broken(innermost(&error))
}

fn causes<'e>(
    error: &'e (dyn std::error::Error + 'static),
) -> impl Iterator<Item = &'e (dyn std::error::Error + 'static)> {
    std::iter::successors(Some(error), |cause| {
        // `io::Error::source` skips the error it wraps; `get_ref` reaches it.
        match cause.downcast_ref::<std::io::Error>() {
            Some(io) => io
                .get_ref()
                .map(|inner| inner as &(dyn std::error::Error + 'static)),
            None => cause.source(),
        }
    })
}

fn is_tls(cause: &(dyn std::error::Error + 'static)) -> bool {
    cause.downcast_ref::<rustls::Error>().is_some()
}

fn is_cut_off(cause: &(dyn std::error::Error + 'static)) -> bool {
    cause.downcast_ref::<std::io::Error>().is_some_and(|io| {
        matches!(
            io.kind(),
            std::io::ErrorKind::ConnectionReset
                | std::io::ErrorKind::ConnectionAborted
                | std::io::ErrorKind::UnexpectedEof
        )
    })
}

/// The deepest cause, which names what broke without the URL reqwest's own message carries.
fn innermost(error: &(dyn std::error::Error + 'static)) -> String {
    causes(error)
        .last()
        .map_or_default(|cause| atlas_contract::coded_error::squeeze(&cause.to_string()))
}

#[cfg(test)]
mod tests;
