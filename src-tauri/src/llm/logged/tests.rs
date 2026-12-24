use super::*;
use std::io::{Read, Write};
use std::net::TcpListener;

/// A server on this computer that says whether anyone connected before it was asked to stop.
struct Listener(TcpListener);

impl Listener {
    fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        Self(listener)
    }

    fn host(&self) -> String {
        self.0.local_addr().unwrap().to_string()
    }

    fn was_reached(&self) -> bool {
        self.0.accept().is_ok()
    }
}

fn line_for(vault: &std::path::Path, url: &str, body: &str) -> AuditReservation {
    let draft = super::super::chat::verify_draft(url, body);
    llm_audit::reserve(vault, draft, llm_audit::START_WAIT).unwrap()
}

fn post<'a>(url: &'a str, body: &'a str) -> LoggedPost<'a> {
    LoggedPost {
        url,
        headers: &[],
        body,
        total: Duration::from_secs(10),
    }
}

#[test]
fn another_module_sends_only_the_bytes_and_to_the_host_its_line_names() {
    let vault = super::super::tests::temp_vault("line-of-another-module");
    let (named, elsewhere) = (Listener::start(), Listener::start());
    let url = format!("http://{}/judge", named.host());
    let other_url = format!("http://{}/judge", elsewhere.host());
    let body = r#"{"claim":"logged"}"#;

    for refused in [
        post(&other_url, body),
        post(&url, r#"{"claim":"a private note"}"#),
    ] {
        let line = line_for(&vault, &url, body);
        let sent = send_with_line(line, &refused, &mut |_, _| panic!("nothing answered"));
        assert_eq!(sent.unwrap_err(), "request-failed: audit-line-mismatch");
    }
    assert!(!named.was_reached() && !elsewhere.was_reached());

    let log = std::fs::read_to_string(llm_audit::audit_log_path(&vault)).unwrap();
    assert_eq!(log.matches("\"outcome\":\"error\"").count(), 2, "{log}");
}

#[test]
fn a_logged_body_reaches_its_host_once_the_line_is_on_disk() {
    let vault = super::super::tests::temp_vault("line-before-send");
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/judge", server.local_addr().unwrap());
    let body = r#"{"claim":"logged"}"#;
    let log = llm_audit::audit_log_path(&vault);
    let seen = std::thread::spawn(move || {
        let (mut peer, _) = server.accept().unwrap();
        let at_send = std::fs::read_to_string(log).unwrap();
        let mut got = Vec::new();
        while !String::from_utf8_lossy(&got).contains(body) {
            let mut part = [0u8; 1024];
            let read = peer.read(&mut part).unwrap();
            assert!(read > 0, "the request ended before its body");
            got.extend_from_slice(&part[..read]);
        }
        peer.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nno")
            .unwrap();
        at_send
    });
    let line = line_for(&vault, &url, body);
    let sent = send_with_line(line, &post(&url, body), &mut |status, text| {
        assert_eq!((status, text), (200, "no"));
        "denied"
    });
    assert_eq!(sent.unwrap(), (200, "no".to_string()));
    let at_send = seen.join().unwrap();
    assert!(at_send.contains(&llm_audit::sha256_hex(body)) && !at_send.contains("\"outcome\""));
    let log = std::fs::read_to_string(llm_audit::audit_log_path(&vault)).unwrap();
    assert!(log.contains("\"outcome\":\"denied\""), "{log}");
}
