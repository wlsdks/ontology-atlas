//! The download transport against a server on 127.0.0.1.

use super::super::fetch::{self, head_of, ContentRange, Fetch, Head, HttpFetch, Rate, Sink};
use super::fake::bytes;
use super::*;
use reqwest::header::{HeaderMap, HeaderValue};
use std::io::Write as _;
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc;

struct Stub {
    addr: std::net::SocketAddr,
    heads: Arc<Mutex<Vec<String>>>,
}

fn read_request(stream: &mut TcpStream) -> String {
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        if stream.read(&mut byte).unwrap_or(0) == 0 {
            break;
        }
        head.push(byte[0]);
    }
    String::from_utf8_lossy(&head).to_string()
}

/// Records each request head before answering it, so a finished `get` has been seen.
fn stub(reply: impl Fn(&str) -> Vec<u8> + Send + Sync + 'static) -> Stub {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let heads = Arc::new(Mutex::new(Vec::new()));
    let heads_in = heads.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let head = read_request(&mut stream);
            heads_in.lock().unwrap().push(head.clone());
            let _ = stream.write_all(&reply(&head));
        }
    });
    Stub { addr, heads }
}

/// Header names of a request head, lowercased, request line left out.
fn header_names(head: &str) -> Vec<String> {
    let mut names: Vec<String> = head
        .lines()
        .skip(1)
        .filter_map(|line| line.split_once(':'))
        .map(|(name, _)| name.trim().to_ascii_lowercase())
        .collect();
    names.sort();
    names
}

const LOCAL_HTTP: HttpFetch = HttpFetch {
    https_only: false,
    connect_timeout: Duration::from_secs(2),
    idle: Duration::from_secs(2),
    slowest: Rate {
        bytes: 1,
        window: Duration::from_secs(60),
    },
    proxy_named: || false,
};

#[derive(Default)]
struct Collect {
    head: Option<Head>,
    body: Vec<u8>,
    follow_body: bool,
    /// Set after the head, as a person pressing Stop would.
    stop: Option<Arc<AtomicBool>>,
}

impl Sink for Collect {
    fn head(&mut self, head: &Head) -> Result<bool, EmbedError> {
        self.head = Some(head.clone());
        if let Some(stop) = &self.stop {
            stop.store(true, Ordering::SeqCst);
        }
        Ok(self.follow_body)
    }

    fn body(&mut self, chunk: &[u8]) -> Result<(), EmbedError> {
        self.body.extend_from_slice(chunk);
        Ok(())
    }
}

fn following() -> Collect {
    Collect {
        follow_body: true,
        ..Collect::default()
    }
}

#[test]
fn the_shipped_transport_is_https_only_with_its_limits() {
    const { assert!(fetch::HTTPS_ONLY.https_only) };
    assert_eq!(fetch::HTTPS_ONLY.connect_timeout, Duration::from_secs(20));
    assert_eq!(fetch::HTTPS_ONLY.idle, Duration::from_secs(60));
    assert_eq!(
        fetch::HTTPS_ONLY.slowest,
        Rate {
            bytes: 60,
            window: Duration::from_secs(60)
        }
    );
}

fn headers(pairs: &[(&'static str, &str)]) -> HeaderMap {
    let mut map = HeaderMap::new();
    for (name, value) in pairs {
        map.append(*name, HeaderValue::from_str(value).unwrap());
    }
    map
}

#[test]
fn response_heads_are_read_and_an_oversized_one_is_refused() {
    let head = head_of(
        206,
        &headers(&[
            ("content-range", "bytes 400-999/1000"),
            ("content-length", "600"),
        ]),
    )
    .unwrap();
    assert_eq!(head.status, 206);
    assert_eq!(head.content_length, Some(600));
    assert_eq!(
        head.content_range,
        Some(ContentRange {
            start: 400,
            end: 999,
            total: 1_000
        })
    );
    let head = head_of(
        302,
        &headers(&[("location", "https://cdn-lfs.hf.co/a?b=c:d")]),
    )
    .unwrap();
    assert_eq!(
        head.location.as_deref(),
        Some("https://cdn-lfs.hf.co/a?b=c:d")
    );
    let big = "x".repeat(70 * 1024);
    assert_eq!(
        head_of(200, &headers(&[("x-padding", &big)])),
        Err(EmbedError::ResponseTooLarge)
    );
}

#[test]
fn the_rest_of_a_file_is_asked_for_with_host_and_range_only() {
    let data = bytes(300_000, 3);
    let served = data.clone();
    let server = stub(move |head| {
        let from: usize = head
            .lines()
            .find_map(|line| {
                line.to_ascii_lowercase()
                    .strip_prefix("range: bytes=")
                    .map(str::to_string)
            })
            .and_then(|range| range.trim_end_matches('-').parse().ok())
            .unwrap_or(0);
        let body = served.get(from..).unwrap();
        let mut out = format!(
            "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {from}-{}/{}\r\nConnection: close\r\n\r\n",
            body.len(),
            served.len() - 1,
            served.len()
        )
        .into_bytes();
        out.extend_from_slice(body);
        out
    });
    let mut sink = following();
    let url = format!("http://{}/file", server.addr);
    LOCAL_HTTP.get(&url, 1_000, &never(), &mut sink).unwrap();
    let head = sink.head.unwrap();
    assert_eq!(head.status, 206);
    assert_eq!(head.content_range.unwrap().start, 1_000);
    assert_eq!(sink.body, data.get(1_000..).unwrap());

    LOCAL_HTTP.get(&url, 0, &never(), &mut following()).unwrap();
    let heads = server.heads.lock().unwrap();
    assert!(
        heads[0].to_ascii_lowercase().contains("range: bytes=1000-"),
        "{}",
        heads[0]
    );
    // No User-Agent; `Accept: */*` is the client's own and names nothing.
    assert_eq!(header_names(&heads[0]), ["accept", "host", "range"]);
    assert_eq!(header_names(&heads[1]), ["accept", "host"]);
}

#[test]
fn a_redirect_is_handed_back_without_being_followed() {
    let server = stub(|_| {
        b"HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:9/next\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            .to_vec()
    });
    let mut sink = Collect::default();
    LOCAL_HTTP
        .get(
            &format!("http://{}/file", server.addr),
            0,
            &never(),
            &mut sink,
        )
        .unwrap();
    assert_eq!(
        sink.head.unwrap().location.as_deref(),
        Some("http://127.0.0.1:9/next")
    );
    assert_eq!(server.heads.lock().unwrap().len(), 1);
}

#[test]
fn glob_characters_in_a_location_make_one_request() {
    let server =
        stub(|_| b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_vec());
    LOCAL_HTTP
        .get(
            &format!("http://{}/x?part=[1-3]{{a,b}}", server.addr),
            0,
            &never(),
            &mut following(),
        )
        .unwrap();
    let heads = server.heads.lock().unwrap();
    assert_eq!(heads.len(), 1);
    assert!(
        heads[0].starts_with("GET /x?part=[1-3]{a,b} "),
        "{}",
        heads[0]
    );
}

#[test]
fn the_shipped_transport_refuses_plain_http_before_connecting() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let mut sink = Collect::default();
    let result = fetch::HTTPS_ONLY.get(&format!("http://{addr}/file"), 0, &never(), &mut sink);
    assert!(result.is_err());
    assert!(sink.head.is_none());
    // The call has returned, so a connection it made would already be queued.
    listener.set_nonblocking(true).unwrap();
    assert!(matches!(
        listener.accept(),
        Err(error) if error.kind() == std::io::ErrorKind::WouldBlock
    ));
}

/// Answers with a head and a little of the body, then holds the connection open
/// and reports when the client goes away.
fn stalling() -> (std::net::SocketAddr, mpsc::Receiver<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let (gone, closed) = mpsc::channel();
    std::thread::spawn(move || {
        let Ok((mut stream, _)) = listener.accept() else {
            return;
        };
        read_request(&mut stream);
        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\nabcdefgh");
        let mut buffer = [0u8; 64];
        while matches!(stream.read(&mut buffer), Ok(read) if read > 0) {}
        let _ = gone.send(());
    });
    (addr, closed)
}

#[test]
fn a_stop_closes_the_connection_mid_body() {
    let (addr, closed) = stalling();
    let stop = Arc::new(AtomicBool::new(false));
    let mut sink = Collect {
        follow_body: true,
        stop: Some(stop.clone()),
        ..Collect::default()
    };
    let result = LOCAL_HTTP.get(&format!("http://{addr}/file"), 0, &stop, &mut sink);
    assert!(matches!(result, Err(EmbedError::Cancelled)), "{result:?}");
    closed
        .recv_timeout(Duration::from_secs(5))
        .expect("the connection stayed open after a stop");
}

#[test]
fn a_transfer_that_stalls_times_out() {
    let (addr, _closed) = stalling();
    let quick = HttpFetch {
        idle: Duration::from_secs(1),
        ..LOCAL_HTTP
    };
    let result = quick.get(
        &format!("http://{addr}/file"),
        0,
        &never(),
        &mut following(),
    );
    assert!(matches!(result, Err(EmbedError::TimedOut)), "{result:?}");
}

#[test]
fn a_trickle_that_never_falls_silent_still_ends() {
    // Forty bytes over two seconds, one every fifty milliseconds: never silent for long.
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        let Ok((mut stream, _)) = listener.accept() else {
            return;
        };
        read_request(&mut stream);
        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 40\r\n\r\n");
        for _ in 0..40 {
            std::thread::sleep(Duration::from_millis(50));
            if stream.write_all(b"x").is_err() {
                return;
            }
        }
    });
    // At the shipped rate scaled down: fewer than 1000 bytes in 300 ms is too slow.
    let strict = HttpFetch {
        slowest: Rate {
            bytes: 1_000,
            window: Duration::from_millis(300),
        },
        ..LOCAL_HTTP
    };
    let started = Instant::now();
    let result = strict.get(
        &format!("http://{addr}/file"),
        0,
        &never(),
        &mut following(),
    );
    assert!(matches!(result, Err(EmbedError::TimedOut)), "{result:?}");
    assert!(
        started.elapsed() < Duration::from_millis(1_500),
        "{:?}",
        started.elapsed()
    );
}

#[test]
fn a_refused_connection_is_a_failed_download_unless_a_proxy_is_named() {
    let addr = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap();
    let url = format!("http://{addr}/file");
    // Windows retries a refused connect for about two seconds before the client hears of it,
    // which `LOCAL_HTTP`'s two-second limits, the read limit included, would report as a timeout.
    let patient = HttpFetch {
        connect_timeout: Duration::from_secs(20),
        idle: Duration::from_secs(20),
        ..LOCAL_HTTP
    };
    let offline = patient.get(&url, 0, &never(), &mut following());
    assert!(
        matches!(&offline, Err(EmbedError::Request(detail)) if detail == "connect-failed"),
        "{offline:?}"
    );
    let behind_a_proxy = HttpFetch {
        proxy_named: || true,
        ..patient
    };
    let refused = behind_a_proxy.get(&url, 0, &never(), &mut following());
    assert!(
        matches!(refused, Err(EmbedError::NoDirectConnection)),
        "{refused:?}"
    );
}

#[test]
fn a_failed_connect_asks_for_a_direct_connection_only_behind_a_proxy() {
    assert!(matches!(
        fetch::connect_failed(false),
        EmbedError::Request(_)
    ));
    assert_eq!(fetch::connect_failed(true), EmbedError::NoDirectConnection);
}

#[cfg(unix)]
const PLANTED_PROXY_CHILD: &str = "ATLAS_DOWNLOAD_PROXY_CHILD";

/// The calls run in a process started with the proxy variables, as a GUI app inherits them at
/// launch, rather than this one changing its own environment mid-run.
#[cfg(unix)]
#[test]
fn a_download_goes_direct_even_with_a_proxy_named() {
    let proxy = stub(|_| b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nproxy".to_vec());
    let mut child = std::process::Command::new(std::env::current_exe().unwrap());
    child
        .args([
            "llm::embed::builtin::tests::transport::downloads_under_a_planted_proxy",
            "--exact",
            "--ignored",
            "--test-threads=1",
        ])
        .env(PLANTED_PROXY_CHILD, "1")
        .env_remove("no_proxy")
        .env_remove("NO_PROXY");
    for key in [
        "http_proxy",
        "HTTP_PROXY",
        "https_proxy",
        "HTTPS_PROXY",
        "all_proxy",
        "ALL_PROXY",
    ] {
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
    assert!(heads.is_empty(), "{heads:?}");
}

#[cfg(unix)]
#[test]
#[ignore = "runs inside a_download_goes_direct_even_with_a_proxy_named"]
fn downloads_under_a_planted_proxy() {
    assert!(
        std::env::var_os(PLANTED_PROXY_CHILD).is_some(),
        "started without the planted proxy environment"
    );
    // A name no resolver answers: only a proxy could fetch it.
    let plain = LOCAL_HTTP.get(
        "http://atlas-model.invalid/model.safetensors",
        0,
        &never(),
        &mut following(),
    );
    assert!(
        matches!(&plain, Err(EmbedError::Request(detail)) if detail == "connect-failed"),
        "{plain:?}"
    );
    let secure = fetch::HTTPS_ONLY.get(
        "https://atlas-model.invalid/model.safetensors",
        0,
        &never(),
        &mut following(),
    );
    assert!(
        matches!(secure, Err(EmbedError::NoDirectConnection)),
        "{secure:?}"
    );
}
