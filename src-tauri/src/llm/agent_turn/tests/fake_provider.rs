//! A model provider on `127.0.0.1`: it answers each chat request from a script, answers a local
//! model check as a model on this computer would, and at the moment each request arrives reads
//! the vault's audit file, so a test can see what was on disk before the provider heard a byte.
#![expect(
    clippy::disallowed_types,
    reason = "the provider's side of the socket; the turn reaches it through `ToLoopback`"
)]

use std::collections::VecDeque;
use std::io::{ErrorKind, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

/// What Ollama answers for a model installed on this computer.
pub(in super::super) const LOCAL_MODEL_SHOWN: &str =
    r#"{"details":{"family":"qwen3"},"model_info":{"general.architecture":"qwen3"}}"#;

#[derive(Debug, Clone)]
pub(in super::super) enum Reply {
    Answer {
        status: u16,
        body: String,
    },
    /// Takes the request and never answers, until the caller hangs up.
    Hold,
}

impl Reply {
    pub(in super::super) fn ok(body: &str) -> Reply {
        Reply::Answer {
            status: 200,
            body: body.to_string(),
        }
    }
}

#[derive(Debug, Clone)]
pub(in super::super) struct Received {
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: String,
    /// The audit file's last line when the request had arrived whole, before any answer.
    pub audit_tail: Option<String>,
}

impl Received {
    pub(in super::super) fn is_model_check(&self) -> bool {
        self.path.ends_with("/api/show")
    }

    pub(in super::super) fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }
}

#[derive(Default)]
struct State {
    audit: Option<PathBuf>,
    replies: VecDeque<Reply>,
    received: Vec<Received>,
    connections: usize,
    hung_up: Vec<Instant>,
}

pub(in super::super) struct FakeProvider {
    pub address: SocketAddr,
    state: Arc<Mutex<State>>,
    closing: Arc<AtomicBool>,
    accepting: Option<JoinHandle<()>>,
}

fn lock(state: &Mutex<State>) -> std::sync::MutexGuard<'_, State> {
    state
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn last_line(path: &Path) -> Option<String> {
    let text = std::fs::read_to_string(path).ok()?;
    text.lines().last().map(str::to_string)
}

/// A request's path, headers and body.
type Request = (String, Vec<(String, String)>, String);

fn read_request(stream: &mut TcpStream) -> Option<Request> {
    let mut bytes = Vec::new();
    let mut chunk = [0u8; 8192];
    let head_end = loop {
        if let Some(at) = bytes.windows(4).position(|window| window == b"\r\n\r\n") {
            break at;
        }
        let read = stream.read(&mut chunk).ok()?;
        if read == 0 {
            return None;
        }
        bytes.extend_from_slice(&chunk[..read]);
    };
    let head = String::from_utf8_lossy(&bytes[..head_end]).into_owned();
    let mut lines = head.split("\r\n");
    let path = lines.next()?.split(' ').nth(1)?.to_string();
    let headers: Vec<(String, String)> = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(name, value)| (name.trim().to_string(), value.trim().to_string()))
        .collect();
    let length: usize = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, value)| value.parse().ok())
        .unwrap_or(0);
    let mut body = bytes[head_end + 4..].to_vec();
    while body.len() < length {
        let read = stream.read(&mut chunk).ok()?;
        if read == 0 {
            return None;
        }
        body.extend_from_slice(&chunk[..read]);
    }
    Some((path, headers, String::from_utf8(body).ok()?))
}

fn answer(stream: &mut TcpStream, status: u16, body: &str) {
    let response = format!(
        "HTTP/1.1 {status} Answer\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn serve(mut stream: TcpStream, state: Arc<Mutex<State>>) {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(60)));
    let Some((path, headers, body)) = read_request(&mut stream) else {
        return;
    };
    let reply = {
        let mut state = lock(&state);
        let audit_tail = state.audit.as_deref().and_then(last_line);
        let received = Received {
            path,
            headers,
            body,
            audit_tail,
        };
        let check = received.is_model_check();
        state.received.push(received);
        if check {
            Reply::ok(LOCAL_MODEL_SHOWN)
        } else {
            state.replies.pop_front().unwrap_or(Reply::Answer {
                status: 500,
                body: r#"{"error":"no scripted answer"}"#.into(),
            })
        }
    };
    match reply {
        Reply::Answer { status, body } => answer(&mut stream, status, &body),
        Reply::Hold => {
            let mut sink = [0u8; 1024];
            while matches!(stream.read(&mut sink), Ok(read) if read > 0) {}
            lock(&state).hung_up.push(Instant::now());
        }
    }
}

impl FakeProvider {
    pub(in super::super) fn start(replies: Vec<Reply>) -> FakeProvider {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let address = listener.local_addr().unwrap();
        let state = Arc::new(Mutex::new(State {
            replies: replies.into(),
            ..State::default()
        }));
        let closing = Arc::new(AtomicBool::new(false));
        let accepting = std::thread::spawn({
            let state = Arc::clone(&state);
            let closing = Arc::clone(&closing);
            move || {
                while !closing.load(Ordering::SeqCst) {
                    match listener.accept() {
                        Ok((stream, _)) => {
                            lock(&state).connections += 1;
                            let state = Arc::clone(&state);
                            std::thread::spawn(move || serve(stream, state));
                        }
                        Err(error) if error.kind() == ErrorKind::WouldBlock => {
                            std::thread::sleep(Duration::from_millis(2));
                        }
                        Err(_) => break,
                    }
                }
            }
        });
        FakeProvider {
            address,
            state,
            closing,
            accepting: Some(accepting),
        }
    }

    /// The local model's address of this provider.
    pub(in super::super) fn base_url(&self) -> String {
        format!("http://{}", self.address)
    }

    /// Whose audit file each arriving request reads.
    pub(in super::super) fn watch_audit(&self, vault: &Path) {
        lock(&self.state).audit = Some(crate::llm_audit::audit_log_path(vault));
    }

    pub(in super::super) fn add(&self, reply: Reply) {
        lock(&self.state).replies.push_back(reply);
    }

    pub(in super::super) fn received(&self) -> Vec<Received> {
        lock(&self.state).received.clone()
    }

    pub(in super::super) fn chats(&self) -> Vec<Received> {
        self.received()
            .into_iter()
            .filter(|received| !received.is_model_check())
            .collect()
    }

    pub(in super::super) fn connections(&self) -> usize {
        lock(&self.state).connections
    }

    pub(in super::super) fn hung_up(&self) -> Vec<Instant> {
        lock(&self.state).hung_up.clone()
    }
}

impl Drop for FakeProvider {
    fn drop(&mut self) {
        self.closing.store(true, Ordering::SeqCst);
        if let Some(accepting) = self.accepting.take() {
            let _ = accepting.join();
        }
    }
}
