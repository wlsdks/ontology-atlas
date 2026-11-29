use super::*;

#[test]
fn curl_disables_ambient_config_before_every_other_argument() {
    let argv = curl_argv();
    assert_eq!(argv.first(), Some(&"--disable"));
    assert_eq!(argv.iter().filter(|arg| **arg == "--disable").count(), 1);
}

#[test]
fn curl_never_follows_a_redirect() {
    // A followed redirect would resend the key to a host we did not choose.
    for arg in curl_argv() {
        assert_ne!(arg, "-L");
        assert_ne!(arg, "--location");
    }
}

#[test]
fn curl_exit_codes_tell_off_from_wrong_port_from_timeout_apart() {
    // The exit code separates these cases; stderr collapses them.
    let refused = curl_failure_message(Some(7), "Couldn't connect to server");
    let unknown_host = curl_failure_message(Some(6), "Could not resolve host");
    let timeout = curl_failure_message(Some(28), "Operation timed out");
    // Codes, not wording: sentences live in `messages/<locale>.json`.
    assert_eq!(refused, "connection-refused");
    assert_eq!(unknown_host, "host-not-found");
    assert!(timeout.starts_with(TIMED_OUT_PREFIX));
    assert_ne!(refused, unknown_host);
    assert_ne!(refused, timeout);
}

#[test]
fn a_connection_that_never_happened_is_not_http_zero() {
    // curl writes `000` on connection failure; it must not read as HTTP 0.
    let refused = interpret_curl_output(Some(7), false, "\n000", "Couldn't connect to server");
    assert!(refused.is_err());
    assert_eq!(refused.unwrap_err(), "connection-refused");

    let ok = interpret_curl_output(Some(0), true, "{\"data\":[]}\n200", "").unwrap();
    assert_eq!(ok.0, 200);
    assert_eq!(ok.1, "{\"data\":[]}");
}

const PROXY_VARIABLES: [&str; 8] = [
    "http_proxy",
    "HTTP_PROXY",
    "https_proxy",
    "HTTPS_PROXY",
    "all_proxy",
    "ALL_PROXY",
    "no_proxy",
    "NO_PROXY",
];

fn args_of(command: &Command) -> Vec<String> {
    command
        .get_args()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect()
}

#[test]
fn a_loopback_request_names_no_proxy_and_inherits_no_proxy_variable() {
    for url in [
        "http://localhost:11434/v1/chat/completions",
        "http://127.0.0.1:1234/v1/models",
        "http://[::1]:11434/api/show",
        "https://LOCALHOST:8443/v1/chat/completions",
    ] {
        let command = curl_command(curl_argv(), url);
        let args = args_of(&command);
        assert_eq!(args.first().map(String::as_str), Some("--disable"), "{url}");
        assert!(
            args.windows(2).any(|pair| pair == ["--noproxy", "*"]),
            "{url}: {args:?}"
        );
        for key in PROXY_VARIABLES {
            // Windows names are case-insensitive, so `http_proxy` and `HTTP_PROXY` are one entry
            // there, kept under the first spelling removed.
            let same_name = |name: &std::ffi::OsStr| {
                if cfg!(windows) {
                    name.eq_ignore_ascii_case(key)
                } else {
                    name == key
                }
            };
            assert!(
                command
                    .get_envs()
                    .any(|(name, value)| same_name(name) && value.is_none()),
                "{url} lets curl inherit {key}"
            );
        }
        assert!(command.get_envs().all(|(_, value)| value.is_none()));
    }
}

#[test]
fn a_remote_request_keeps_the_proxy_the_person_set_up() {
    for url in [
        "https://api.openai.com/v1/models",
        "https://box.example.com:8080/v1/chat/completions",
        "https://127.0.0.1.example.com/v1/models",
    ] {
        let command = curl_command(curl_argv(), url);
        assert_eq!(args_of(&command), curl_argv(), "{url}");
        assert_eq!(command.get_envs().count(), 0, "{url}");
    }
}

/// Set only in the process `a_loopback_request_skips_a_proxy_the_app_inherited` starts.
#[cfg(unix)]
const INHERITED_PROXY_CHILD: &str = "ATLAS_INHERITED_PROXY_CHILD";

/// Answers one HTTP request on a fresh loopback port with `body`; returns the port's address.
#[cfg(unix)]
fn answer_once(body: &'static str) -> std::net::SocketAddr {
    use std::io::{Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        let Ok((mut stream, _)) = listener.accept() else {
            return;
        };
        let mut request = Vec::new();
        let mut chunk = [0u8; 1024];
        while !request.windows(4).any(|end| end == b"\r\n\r\n") {
            match stream.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(read) => request.extend_from_slice(&chunk[..read]),
            }
        }
        let _ = write!(
            stream,
            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
    });
    address
}

/// A GUI app inherits proxy variables at launch, so the real curl runs in a process
/// started with them rather than this one changing its own environment mid-run.
#[cfg(unix)]
#[test]
fn a_loopback_request_skips_a_proxy_the_app_inherited() {
    let proxy = format!("http://{}", answer_once("through-the-proxy"));
    let mut child = Command::new(std::env::current_exe().unwrap());
    child
        .args([
            "llm::curl::tests::loopback_request_under_an_inherited_proxy",
            "--exact",
            "--ignored",
            "--test-threads=1",
        ])
        .env(INHERITED_PROXY_CHILD, "1")
        .env_remove("no_proxy")
        .env_remove("NO_PROXY");
    for key in &PROXY_VARIABLES[..6] {
        child.env(key, &proxy);
    }
    let output = child.output().unwrap();
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success() && stdout.contains("1 passed"),
        "{stdout}\n{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[cfg(unix)]
#[test]
#[ignore = "runs inside a_loopback_request_skips_a_proxy_the_app_inherited"]
fn loopback_request_under_an_inherited_proxy() {
    assert!(
        std::env::var_os(INHERITED_PROXY_CHILD).is_some(),
        "started without the planted proxy environment"
    );
    assert!(std::env::var_os("http_proxy").is_some());
    let runner = format!("http://{}/v1/models", answer_once("from-the-runner"));
    let (status, body) =
        run_curl(curl_argv(), &runner, &curl_config_for(&runner, &[], None)).unwrap();
    assert_eq!((status, body.as_str()), (200, "from-the-runner"));
}
