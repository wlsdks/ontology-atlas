//! The client against servers on 127.0.0.1.

use super::*;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::AtomicUsize;
use std::sync::{Arc, Mutex, mpsc};

// The sends under test, each allowed once here; they shadow the glob import above, so nothing
// else in this file is allowed a refused call.
#[expect(
    clippy::disallowed_methods,
    reason = "these tests drive the send itself"
)]
fn send(
    call: &Call<'_>,
    stop: Stop<'_>,
    deadline: Option<std::time::Instant>,
) -> Result<Answer, Failure> {
    super::send(call, stop, deadline)
}

#[expect(
    clippy::disallowed_methods,
    reason = "these tests drive the send itself"
)]
fn stream(
    call: &Call<'_>,
    stop: Stop<'_>,
    deadline: Option<std::time::Instant>,
    receive: &mut dyn Receive,
) -> Result<u16, Failure> {
    super::stream(call, stop, deadline, receive)
}

#[expect(
    clippy::disallowed_methods,
    reason = "these tests drive the send itself"
)]
fn send_text(call: &Call<'_>, stop: Stop<'_>) -> Result<(u16, String), String> {
    super::send_text(call, stop)
}

thread_local! {
    /// A resolver a test plants for the calls this thread prepares.
    static PLANTED: std::cell::RefCell<Option<Arc<dyn reqwest::dns::Resolve>>> =
        const { std::cell::RefCell::new(None) };
}

pub(super) fn planted_resolver() -> Option<Arc<dyn reqwest::dns::Resolve>> {
    PLANTED.with(|planted| planted.borrow().clone())
}

/// Answers every lookup with an address in a block reserved for documentation.
#[cfg(unix)]
struct AnsweringResolver;

#[cfg(unix)]
impl reqwest::dns::Resolve for AnsweringResolver {
    fn resolve(&self, _: reqwest::dns::Name) -> reqwest::dns::Resolving {
        let address = SocketAddr::from(([192, 0, 2, 1], 0));
        Box::pin(async move { Ok(Box::new(std::iter::once(address)) as reqwest::dns::Addrs) })
    }
}

/// Fails every lookup, as a resolver with no entry for the name would.
struct RefusingResolver;

impl reqwest::dns::Resolve for RefusingResolver {
    fn resolve(&self, _: reqwest::dns::Name) -> reqwest::dns::Resolving {
        Box::pin(async { Err("planted resolver knows no name".into()) })
    }
}

/// A server on a fresh loopback port: each connection's request head is recorded, then `reply`
/// owns the socket.
struct Server {
    addr: SocketAddr,
    hits: Arc<AtomicUsize>,
    heads: Arc<Mutex<Vec<String>>>,
}

impl Server {
    fn start(reply: impl Fn(TcpStream, &str) + Send + Sync + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let heads = Arc::new(Mutex::new(Vec::new()));
        let reply = Arc::new(reply);
        let (hits_in, heads_in) = (hits.clone(), heads.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                hits_in.fetch_add(1, Ordering::SeqCst);
                let (reply, heads) = (reply.clone(), heads_in.clone());
                std::thread::spawn(move || {
                    let head = read_head(&mut stream);
                    heads.lock().unwrap().push(head.clone());
                    reply(stream, &head);
                });
            }
        });
        Self { addr, hits, heads }
    }

    fn url(&self, path: &str) -> String {
        format!("http://{}{path}", self.addr)
    }

    fn hits(&self) -> usize {
        self.hits.load(Ordering::SeqCst)
    }
}

fn read_head(stream: &mut TcpStream) -> String {
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        if stream.read(&mut byte).unwrap_or(0) == 0 {
            break;
        }
        head.push(byte[0]);
    }
    String::from_utf8_lossy(&head).into_owned()
}

/// Reads the body the head declares. A server that closes with a body unread makes Windows
/// reset the connection, so the client sees a broken answer instead of the one written.
fn read_declared_body(stream: &mut TcpStream, head: &str) -> Vec<u8> {
    let length: usize = head
        .lines()
        .find_map(|line| {
            line.to_ascii_lowercase()
                .strip_prefix("content-length: ")
                .map(str::to_owned)
        })
        .and_then(|value| value.trim().parse().ok())
        .unwrap_or(0);
    let mut body = vec![0u8; length];
    let _ = stream.read_exact(&mut body);
    body
}

fn answer(status: &str, extra_headers: &str, body: &[u8]) -> Vec<u8> {
    let mut out = format!(
        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n{extra_headers}\r\n",
        body.len()
    )
    .into_bytes();
    out.extend_from_slice(body);
    out
}

/// Holds the socket without answering until the client goes away, then reports it.
fn silent() -> (Server, mpsc::Receiver<()>) {
    let (gone, closed) = mpsc::channel();
    let gone = Mutex::new(gone);
    let server = Server::start(move |mut stream, _| {
        let mut buffer = [0u8; 64];
        let _ = stream.set_read_timeout(Some(Duration::from_secs(20)));
        while matches!(stream.read(&mut buffer), Ok(read) if read > 0) {}
        let _ = gone.lock().unwrap().send(());
    });
    (server, closed)
}

/// How long a call may run before the test calls it hung, the bound the other calls here carry.
const HANG_LIMIT: Duration = Duration::from_secs(10);

/// Runs `call` on its own thread and returns what it returned. A call whose limit broke would
/// otherwise hold the test run open forever; past `HANG_LIMIT` the test fails instead.
fn unless_hung<T: Send + 'static>(call: impl FnOnce() -> T + Send + 'static) -> T {
    let (done, result) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = done.send(call());
    });
    result
        .recv_timeout(HANG_LIMIT)
        .expect("the call outlived its own limit")
}

fn key() -> Vec<(String, String)> {
    vec![("x-api-key".into(), "sk-planted-key".into())]
}

#[test]
fn a_whole_answer_arrives_with_its_status_and_headers() {
    let server = Server::start(|mut stream, _| {
        let _ = stream.write_all(&answer("201 Created", "X-Seen: yes\r\n", b"{\"ok\":1}"));
    });
    let url = server.url("/v1/models");
    let answer = send(&Call::get(&url), Stop::Never, None).unwrap();
    assert_eq!(answer.status, 201);
    assert_eq!(answer.text(), "{\"ok\":1}");
    assert_eq!(answer.headers["x-seen"], "yes");
}

#[test]
fn a_post_carries_its_body_and_headers_and_the_app_name() {
    let (body_tx, body_rx) = mpsc::channel();
    let body_tx = Mutex::new(body_tx);
    let server = Server::start(move |mut stream, head| {
        let body = read_declared_body(&mut stream, head);
        let _ = body_tx.lock().unwrap().send(body);
        let _ = stream.write_all(&answer("200 OK", "", b""));
    });
    let url = server.url("/v1/chat/completions");
    let headers = key();
    let body = "{\"text\":\"first\\nsecond \\\"quoted\\\"\"}";
    send(
        &Call::post(&Address::read(&url).unwrap(), body.as_bytes()).headers(&headers),
        Stop::Never,
        None,
    )
    .unwrap();
    assert_eq!(body_rx.recv().unwrap(), body.as_bytes());
    let head = server.heads.lock().unwrap()[0].to_ascii_lowercase();
    assert!(head.starts_with("post /v1/chat/completions "), "{head}");
    assert!(head.contains("x-api-key: sk-planted-key\r\n"), "{head}");
    assert!(
        head.contains(&format!("user-agent: {USER_AGENT}\r\n")),
        "{head}"
    );
}

#[test]
fn a_header_value_cannot_start_another_header() {
    let server = Server::start(|mut stream, _| {
        let _ = stream.write_all(&answer("200 OK", "", b""));
    });
    let url = server.url("/");
    let headers = vec![("x-api-key".to_string(), "sk\r\nx-evil: 1".to_string())];
    let result = send(&Call::get(&url).headers(&headers), Stop::Never, None);
    assert!(matches!(result, Err(Failure::Invalid(_))), "{result:?}");
    assert_eq!(server.hits(), 0);
}

#[test]
fn a_silent_server_ends_at_the_call_limit() {
    let (server, _closed) = silent();
    let url = server.url("/");
    // The server never answers, so only the call's own limit can end it.
    let result = unless_hung(move || {
        send(
            &Call::get(&url).total(Duration::from_millis(300)),
            Stop::Never,
            None,
        )
    });
    assert_eq!(result.unwrap_err(), Failure::TimedOut);
    assert!(Failure::TimedOut.coded().starts_with(TIMED_OUT_PREFIX));
}

#[test]
fn a_silent_server_ends_at_the_caller_deadline() {
    let (server, _closed) = silent();
    let url = server.url("/");
    let deadline = Instant::now() + Duration::from_millis(300);
    // `Deadline`, not the call limit's `TimedOut`: the caller's deadline is what ended it.
    let result = unless_hung(move || {
        send(
            &Call::get(&url).total(Duration::from_secs(30)),
            Stop::Never,
            Some(deadline),
        )
    });
    assert_eq!(result.unwrap_err(), Failure::Deadline);
}

#[test]
fn a_stopped_call_closes_its_connection() {
    let (server, closed) = silent();
    let url = server.url("/");
    let flag = AtomicBool::new(false);
    let result = std::thread::scope(|scope| {
        scope.spawn(|| {
            while server.hits() == 0 {
                std::thread::sleep(Duration::from_millis(5));
            }
            flag.store(true, Ordering::SeqCst);
        });
        send(
            &Call::get(&url).total(Duration::from_secs(30)),
            Stop::Flag(&flag),
            None,
        )
    });
    assert_eq!(result.unwrap_err(), Failure::Cancelled);
    closed
        .recv_timeout(Duration::from_secs(5))
        .expect("the connection stayed open after a stop");
}

#[test]
fn a_signalled_call_ends_and_a_signal_before_it_sends_nothing() {
    let (server, closed) = silent();
    let url = server.url("/");
    let (sender, mut receiver) = tokio::sync::oneshot::channel();
    let result = std::thread::scope(|scope| {
        scope.spawn(|| {
            while server.hits() == 0 {
                std::thread::sleep(Duration::from_millis(5));
            }
            let _ = sender.send(());
        });
        send(&Call::get(&url), Stop::Signal(&mut receiver), None)
    });
    assert_eq!(result.unwrap_err(), Failure::Cancelled);
    closed.recv_timeout(Duration::from_secs(5)).unwrap();

    let (sender, mut receiver) = tokio::sync::oneshot::channel();
    sender.send(()).unwrap();
    let result = send(&Call::get(&url), Stop::Signal(&mut receiver), None);
    assert_eq!(result.unwrap_err(), Failure::Cancelled);
    assert_eq!(server.hits(), 1);
}

#[test]
fn a_redirect_comes_back_and_the_key_never_reaches_the_other_host() {
    let elsewhere = Server::start(|mut stream, _| {
        let _ = stream.write_all(&answer("200 OK", "", b"elsewhere"));
    });
    let target = format!("http://localhost:{}/steal", elsewhere.addr.port());
    let server = Server::start(move |mut stream, head| {
        read_declared_body(&mut stream, head);
        let _ = stream.write_all(&answer(
            "307 Temporary Redirect",
            &format!("Location: {target}\r\n"),
            b"",
        ));
    });
    let url = server.url("/v1/messages");
    let address = Address::read(&url).unwrap();
    let headers = key();
    let answer = send(
        &Call::post(&address, b"{}").headers(&headers),
        Stop::Never,
        None,
    )
    .unwrap();
    assert_eq!(answer.status, 307);
    assert_eq!(server.hits(), 1);
    assert_eq!(elsewhere.hits(), 0);

    // A call with a key or a body of its own cannot ask to follow at all: a 307 or 308 would
    // resend both.
    let with_key = Call {
        redirects: Redirects::FollowHttps(5),
        ..Call::get(&url).headers(&headers)
    };
    let with_body = Call {
        redirects: Redirects::FollowHttps(5),
        ..Call::post(&address, b"vault text")
    };
    for following in [with_key, with_body] {
        assert!(matches!(
            send(&following, Stop::Never, None),
            Err(Failure::Invalid(_))
        ));
    }
    assert_eq!(server.hits(), 1);
}

#[test]
fn a_followed_redirect_must_stay_on_https() {
    let elsewhere = Server::start(|mut stream, _| {
        let _ = stream.write_all(&answer("200 OK", "", b"elsewhere"));
    });
    let target = elsewhere.url("/plain");
    let server = Server::start(move |mut stream, _| {
        let _ = stream.write_all(&answer(
            "302 Found",
            &format!("Location: {target}\r\n"),
            b"",
        ));
    });
    let url = server.url("/archive");
    let call = Call {
        redirects: Redirects::FollowHttps(5),
        ..Call::get(&url)
    };
    assert!(send(&call, Stop::Never, None).is_err());
    assert_eq!(elsewhere.hits(), 0);
}

#[test]
fn an_answer_past_the_size_bound_is_refused_not_cut() {
    let declared = Server::start(|mut stream, _| {
        let _ = stream.write_all(&answer("200 OK", "", &[b'x'; 2049]));
    });
    // No length declared: the bound must hold while reading, too.
    let undeclared = Server::start(|mut stream, _| {
        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n");
        let _ = stream.write_all(&[b'x'; 2049]);
    });
    let exact = Server::start(|mut stream, _| {
        let _ = stream.write_all(&answer("200 OK", "", &[b'x'; 2048]));
    });
    for server in [&declared, &undeclared] {
        let url = server.url("/");
        let call = Call {
            max_body: 2048,
            ..Call::get(&url)
        };
        assert_eq!(
            send(&call, Stop::Never, None).unwrap_err(),
            Failure::TooLarge
        );
    }
    let url = exact.url("/");
    let call = Call {
        max_body: 2048,
        ..Call::get(&url)
    };
    assert_eq!(send(&call, Stop::Never, None).unwrap().body.len(), 2048);
}

struct Collect {
    status: Option<u16>,
    chunks: Vec<String>,
    /// Lets the server write its next piece only once this one arrived.
    arrived: mpsc::Sender<()>,
}

impl Receive for Collect {
    fn head(&mut self, status: u16, _: &HeaderMap) -> Flow {
        self.status = Some(status);
        Flow::More
    }

    fn chunk(&mut self, bytes: &[u8]) -> Flow {
        self.chunks
            .push(String::from_utf8_lossy(bytes).into_owned());
        let _ = self.arrived.send(());
        Flow::More
    }
}

#[test]
fn streamed_pieces_arrive_in_order_while_the_server_still_writes() {
    let pieces = ["first\n", "second\n", "third\n"];
    let (arrived, heard) = mpsc::channel::<()>();
    let heard = Mutex::new(heard);
    let server = Server::start(move |mut stream, _| {
        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n");
        for piece in pieces {
            let _ = stream.write_all(piece.as_bytes());
            let _ = stream.flush();
            // A client that waited for the whole answer never reports this piece.
            if heard
                .lock()
                .unwrap()
                .recv_timeout(Duration::from_secs(3))
                .is_err()
            {
                return;
            }
        }
    });
    let url = server.url("/api/pull");
    let mut collect = Collect {
        status: None,
        chunks: Vec::new(),
        arrived,
    };
    let call = Call::get(&url).total(Duration::from_secs(10));
    let status = stream(&call, Stop::Never, None, &mut collect).unwrap();
    assert_eq!((status, collect.status), (200, Some(200)));
    assert_eq!(collect.chunks, pieces);
}

#[test]
fn a_stream_ends_at_its_byte_bound_and_at_a_silence() {
    let flood = Server::start(|mut stream, _| {
        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n");
        let _ = stream.write_all(&[b'x'; 8192]);
    });
    let url = flood.url("/");
    let (arrived, _heard) = mpsc::channel();
    let mut collect = Collect {
        status: None,
        chunks: Vec::new(),
        arrived,
    };
    let call = Call {
        max_body: 1024,
        ..Call::get(&url)
    };
    assert_eq!(
        stream(&call, Stop::Never, None, &mut collect).unwrap_err(),
        Failure::TooLarge
    );

    // The server goes quiet until the test is done with it; were the silence not ended by the
    // client, the server's close would end the stream with an answer instead of `TimedOut`.
    let (release, held) = mpsc::channel::<()>();
    let held = Mutex::new(held);
    let quiet = Server::start(move |mut stream, _| {
        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\nstart\n");
        let _ = held.lock().unwrap().recv_timeout(HANG_LIMIT);
    });
    let url = quiet.url("/");
    let (result, collect) = unless_hung(move || {
        let (arrived, _heard) = mpsc::channel();
        let mut collect = Collect {
            status: None,
            chunks: Vec::new(),
            arrived,
        };
        let call = Call {
            idle: Some(Duration::from_millis(400)),
            ..Call::get(&url).total(Duration::from_secs(30))
        };
        let result = stream(&call, Stop::Never, None, &mut collect);
        (result, collect)
    });
    let _ = release.send(());
    assert_eq!(result.unwrap_err(), Failure::TimedOut);
    assert_eq!(collect.chunks, ["start\n"]);
}

#[test]
fn failures_before_an_answer_keep_the_codes_the_screen_reads() {
    let closed = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap();
    let refused = send(
        &Call::get(&format!("http://{closed}/")).total(Duration::from_secs(10)),
        Stop::Never,
        None,
    );
    assert_eq!(refused.unwrap_err().coded(), "connection-refused");

    let unknown = send(
        &Call::get("http://atlas-no-such-host.invalid/").total(Duration::from_secs(10)),
        Stop::Never,
        None,
    );
    assert_eq!(unknown.unwrap_err().coded(), "host-not-found");

    // A plain-text server where TLS was asked for: it answers before reading the handshake.
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let plain = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let _ = stream.write_all(&answer("200 OK", "", b"plain"));
            std::thread::sleep(Duration::from_secs(1));
        }
    });
    let tls = send(
        &Call::get(&format!("https://{plain}/")).total(Duration::from_secs(10)),
        Stop::Never,
        None,
    );
    assert_eq!(tls.unwrap_err().coded(), "tls-failed");
}

/// Accepts one connection and ends it mid-handshake: with `reset` the client's hello stays unread,
/// so the close sends a reset; otherwise the hello is read and the close is a clean EOF.
fn handshake_ender(reset: bool) -> SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            std::thread::sleep(Duration::from_millis(200));
            if !reset {
                let _ = stream.set_read_timeout(Some(Duration::from_millis(200)));
                let _ = stream.read(&mut [0u8; 4096]);
            }
        }
    });
    addr
}

#[test]
fn a_handshake_cut_by_reset_or_eof_is_a_tls_failure() {
    for reset in [true, false] {
        let addr = handshake_ender(reset);
        let url = format!("https://{addr}/");
        let call = Call::get(&url).total(Duration::from_secs(10));
        let failure = send(&call, Stop::Never, None).unwrap_err();
        assert_eq!(failure.coded(), "tls-failed", "reset={reset}: {failure:?}");
    }
}

#[test]
fn https_only_refuses_plain_http_before_connecting() {
    let server = Server::start(|mut stream, _| {
        let _ = stream.write_all(&answer("200 OK", "", b""));
    });
    let url = server.url("/");
    let call = Call {
        https_only: true,
        ..Call::get(&url)
    };
    assert!(matches!(
        send(&call, Stop::Never, None),
        Err(Failure::Invalid(_))
    ));
    assert_eq!(server.hits(), 0);
}

#[test]
fn a_pinned_name_connects_only_to_its_addresses() {
    let server = Server::start(|mut stream, _| {
        let _ = stream.write_all(&answer("200 OK", "", b"pinned"));
    });
    // A name no resolver answers: only the pin can reach the server.
    let host = "atlas-pinned.invalid";
    let url = format!("http://{host}:{}/api/version", server.addr.port());
    let addresses = [IpAddr::from([127, 0, 0, 1])];
    let pinned = Call {
        route: Route::Pinned {
            host,
            addresses: &addresses,
        },
        ..Call::get(&url).total(Duration::from_secs(10))
    };
    assert_eq!(send(&pinned, Stop::Never, None).unwrap().text(), "pinned");
    let head = server.heads.lock().unwrap()[0].to_ascii_lowercase();
    assert!(
        head.contains(&format!("host: {host}:{}", server.addr.port())),
        "{head}"
    );

    let unpinned = Call {
        route: Route::Direct,
        ..Call::get(&url).total(Duration::from_secs(10))
    };
    assert_eq!(
        send(&unpinned, Stop::Never, None).unwrap_err(),
        Failure::HostNotFound
    );

    let other_name = Call {
        route: Route::Pinned {
            host: "127.0.0.1",
            addresses: &addresses,
        },
        ..Call::get(&url)
    };
    assert!(matches!(
        send(&other_name, Stop::Never, None),
        Err(Failure::Invalid(_))
    ));
    assert_eq!(server.hits(), 1);
}

#[test]
fn localhost_is_this_computer_whatever_the_resolver_says() {
    let server = Server::start(|mut stream, _| {
        let _ = stream.write_all(&answer("200 OK", "", b"this-computer"));
    });
    PLANTED.with(|planted| *planted.borrow_mut() = Some(Arc::new(RefusingResolver)));
    let local = format!("http://LocalHost:{}/v1/models", server.addr.port());
    let answered = send(
        &Call::get(&local).total(Duration::from_secs(10)),
        Stop::Never,
        None,
    );
    // The planted resolver is in force: any other name fails to resolve.
    let other = format!("http://atlas-elsewhere.test:{}/", server.addr.port());
    let elsewhere = send(
        &Call::get(&other).total(Duration::from_secs(10)),
        Stop::Never,
        None,
    );
    PLANTED.with(|planted| *planted.borrow_mut() = None);
    assert_eq!(answered.unwrap().text(), "this-computer");
    assert_eq!(elsewhere.unwrap_err(), Failure::HostNotFound);
}

#[test]
fn only_a_loopback_address_goes_direct_by_default() {
    for url in [
        "http://localhost:11434/v1/chat/completions",
        "http://127.0.0.1:1234/v1/models",
        "http://[::1]:11434/api/show",
        "https://LOCALHOST:8443/v1/chat/completions",
    ] {
        assert_eq!(Route::for_url(url), Route::Direct, "{url}");
    }
    for url in [
        "https://api.openai.com/v1/models",
        "https://127.0.0.1.example.com/v1/models",
    ] {
        assert_eq!(Route::for_url(url), Route::Environment, "{url}");
    }
}

#[test]
fn a_call_from_a_runtime_worker_does_not_stall_the_runtime() {
    let server = Server::start(|mut stream, _| {
        let _ = stream.write_all(&answer("200 OK", "", b"from-a-worker"));
    });
    let url = server.url("/");
    // A `#[tauri::command(async)]` body runs on a worker, not the blocking pool.
    let text = tauri::async_runtime::block_on(tauri::async_runtime::spawn(async move {
        send_text(&Call::get(&url), Stop::Never)
    }))
    .unwrap()
    .unwrap();
    assert_eq!(text, (200, "from-a-worker".to_string()));
}

/// Set only in the process `the_environment_proxy_applies_only_beyond_this_computer` starts.
#[cfg(unix)]
const PLANTED_PROXY_CHILD: &str = "ATLAS_PLANTED_PROXY_CHILD";

#[cfg(unix)]
const PROXY_VARIABLES: [&str; 6] = [
    "http_proxy",
    "HTTP_PROXY",
    "https_proxy",
    "HTTPS_PROXY",
    "all_proxy",
    "ALL_PROXY",
];

/// A GUI app inherits proxy variables at launch, so the calls run in a process started with them
/// rather than this one changing its own environment mid-run.
#[cfg(unix)]
#[test]
fn the_environment_proxy_applies_only_beyond_this_computer() {
    let proxy = Server::start(|mut stream, head| {
        let reply = if head.starts_with("CONNECT ") {
            answer("403 Forbidden", "", b"")
        } else {
            answer("200 OK", "", b"through-the-proxy")
        };
        let _ = stream.write_all(&reply);
    });
    let mut child = std::process::Command::new(std::env::current_exe().unwrap());
    child
        .args([
            "llm::http::tests::calls_under_a_planted_proxy",
            "--exact",
            "--ignored",
            "--test-threads=1",
        ])
        .env(PLANTED_PROXY_CHILD, "1")
        .env_remove("no_proxy")
        .env_remove("NO_PROXY");
    for key in PROXY_VARIABLES {
        child.env(key, format!("http://{}", proxy.addr));
    }
    let output = child.output().unwrap();
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success() && stdout.contains("1 passed"),
        "{stdout}\n{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let heads = proxy.heads.lock().unwrap();
    assert_eq!(heads.len(), 2, "{heads:?}");
    let asked = |start: &str| heads.iter().any(|head| head.starts_with(start));
    assert!(
        asked("GET http://atlas-remote.invalid/v1/models "),
        "{heads:?}"
    );
    assert!(asked("CONNECT atlas-remote.invalid:443 "), "{heads:?}");
}

#[cfg(unix)]
#[test]
#[ignore = "runs inside the_environment_proxy_applies_only_beyond_this_computer"]
fn calls_under_a_planted_proxy() {
    assert!(
        std::env::var_os(PLANTED_PROXY_CHILD).is_some(),
        "started without the planted proxy environment"
    );
    let runner = Server::start(|mut stream, _| {
        let _ = stream.write_all(&answer("200 OK", "", b"from-the-runner"));
    });
    let local = runner.url("/v1/models");
    assert_eq!(
        send_text(&Call::get(&local), Stop::Never).unwrap(),
        (200, "from-the-runner".to_string())
    );
    let remote = "http://atlas-remote.invalid/v1/models";
    assert_eq!(
        send_text(&Call::get(remote), Stop::Never).unwrap(),
        (200, "through-the-proxy".to_string())
    );
    // A proxy that refuses the tunnel is no answer, not a refused connection.
    let tunnel = send_text(
        &Call::get("https://atlas-remote.invalid/v1/models"),
        Stop::Never,
    );
    assert_eq!(tunnel.unwrap_err(), "no-response: proxy-tunnel");
    let direct = Call {
        route: Route::Direct,
        ..Call::get(remote)
    };
    assert_eq!(
        send(&direct, Stop::Never, None).unwrap_err(),
        Failure::HostNotFound
    );
}

#[cfg(unix)]
const SOCKS_CASE: &str = "ATLAS_PLANTED_SOCKS_CASE";

/// A SOCKS5 server that takes the greeting, then refuses every CONNECT.
#[cfg(unix)]
fn refusing_socks_proxy() -> SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut buffer = [0u8; 512];
            let _ = stream.read(&mut buffer);
            let _ = stream.write_all(&[5, 0]);
            let _ = stream.read(&mut buffer);
            let _ = stream.write_all(&[5, 5, 0, 1, 0, 0, 0, 0, 0, 0]);
        }
    });
    addr
}

/// Each case runs in a process started with its own proxy, as the app would be.
#[cfg(unix)]
#[test]
fn a_failed_socks_proxy_keeps_the_codes_the_screen_reads() {
    let closed = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap();
    let refusing = refusing_socks_proxy();
    for (proxy, case) in [
        (format!("socks5://{closed}"), "answer:connection-refused"),
        (format!("socks5://{closed}"), "refuse:host-not-found"),
        (
            format!("socks5h://{refusing}"),
            "none:no-response: proxy-tunnel",
        ),
    ] {
        let mut child = std::process::Command::new(std::env::current_exe().unwrap());
        child
            .args([
                "llm::http::tests::calls_under_a_planted_socks_proxy",
                "--exact",
                "--ignored",
                "--test-threads=1",
            ])
            .env(SOCKS_CASE, case)
            .env_remove("no_proxy")
            .env_remove("NO_PROXY");
        for key in PROXY_VARIABLES {
            child.env(key, &proxy);
        }
        let output = child.output().unwrap();
        let stdout = String::from_utf8_lossy(&output.stdout);
        assert!(
            output.status.success() && stdout.contains("1 passed"),
            "{proxy} {case}\n{stdout}\n{}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
}

#[cfg(unix)]
#[test]
#[ignore = "runs inside a_failed_socks_proxy_keeps_the_codes_the_screen_reads"]
fn calls_under_a_planted_socks_proxy() {
    let case = std::env::var(SOCKS_CASE).expect("started without a planted SOCKS proxy");
    let (resolver, expected) = case.split_once(':').unwrap();
    let planted: Option<Arc<dyn reqwest::dns::Resolve>> = match resolver {
        "answer" => Some(Arc::new(AnsweringResolver)),
        "refuse" => Some(Arc::new(RefusingResolver)),
        _ => None,
    };
    PLANTED.with(|slot| *slot.borrow_mut() = planted);
    let call = Call::get("https://atlas-remote.invalid/v1/models").total(Duration::from_secs(10));
    assert_eq!(send_text(&call, Stop::Never).unwrap_err(), expected);
}

/// The first record a client sends to `listener` when it believes the address speaks TLS.
fn first_tls_record_sent_to(listener: TcpListener) -> mpsc::Receiver<Vec<u8>> {
    const RECORD_HEAD: usize = 5;
    let (record_out, record_in) = mpsc::channel();
    std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        let mut record = Vec::new();
        let mut chunk = [0u8; 4096];
        let whole = |record: &[u8]| {
            record.len() >= RECORD_HEAD
                && record.len()
                    >= RECORD_HEAD + usize::from(u16::from_be_bytes([record[3], record[4]]))
        };
        while !whole(&record) {
            match stream.read(&mut chunk) {
                Ok(read) if read > 0 => record.extend_from_slice(&chunk[..read]),
                _ => break,
            }
        }
        let _ = record_out.send(record);
    });
    record_in
}

#[test]
fn an_https_call_offers_a_post_quantum_key_exchange() {
    const HANDSHAKE_RECORD: u8 = 0x16;
    /// The key share of X25519MLKEM768: its TLS group number, then the length of its 1,216 bytes
    /// (an ML-KEM-768 key and an X25519 key).
    const X25519_MLKEM768_SHARE: [u8; 4] = [0x11, 0xEC, 0x04, 0xC0];
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("https://{}/", listener.local_addr().unwrap());
    let record = first_tls_record_sent_to(listener);
    let _ = send(
        &Call::get(&url).total(Duration::from_secs(10)),
        Stop::Never,
        None,
    );
    let hello = record.recv_timeout(Duration::from_secs(20)).unwrap();
    assert_eq!(
        hello.first(),
        Some(&HANDSHAKE_RECORD),
        "{} bytes",
        hello.len()
    );
    assert!(
        hello.windows(4).any(|head| head == X25519_MLKEM768_SHARE),
        "the hello carries no post-quantum key share ({} bytes)",
        hello.len()
    );
}
