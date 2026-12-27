//! The helper program itself, started by a program that is not Atlas: this test, which its linker signed
//! ad hoc. It reaches no app, because it ends before it asks macOS anything.
#![cfg(target_os = "macos")]

use std::io::{Read as _, Write as _};
use std::os::unix::net::UnixListener;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

const SOON: Duration = Duration::from_secs(10);

#[expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the test starts the helper it is about"
)]
fn helper(argument: &std::ffi::OsStr) -> Child {
    Command::new(env!("CARGO_BIN_EXE_atlas-hand"))
        .arg(argument)
        .stdin(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .expect("the helper starts")
}

#[expect(
    clippy::disallowed_types,
    reason = "the test starts the helper it is about"
)]
fn ends_refusing(mut helper: Child) -> String {
    let began = Instant::now();
    let status = loop {
        if let Some(status) = helper.try_wait().expect("its end") {
            break status;
        }
        if began.elapsed() > SOON {
            helper.kill().expect("ended");
        }
        std::thread::sleep(Duration::from_millis(10));
    };
    assert_eq!(status.code(), Some(1), "it ended by itself");
    let mut said = String::new();
    let mut stderr = helper.stderr.take().expect("its words");
    stderr.read_to_string(&mut said).expect("text");
    said
}

#[test]
fn a_program_that_is_not_atlas_gets_no_hello_and_no_answer() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let place = folder.path().join("s");
    let listener = UnixListener::bind(&place).expect("a socket");
    let helper = helper(place.as_os_str());
    let (mut socket, _) = listener.accept().expect("it connects");
    // It may be gone already.
    let _ = socket.write_all(b"{\"id\":1,\"ask\":\"permission\",\"app\":null,\"prompts\":false}\n");
    let mut told = Vec::new();
    let _ = socket.read_to_end(&mut told);
    assert!(told.is_empty(), "{}", String::from_utf8_lossy(&told));
    assert!(ends_refusing(helper).contains("not asked by this Atlas"));
}

#[test]
fn a_helper_that_finds_no_socket_ends() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    ends_refusing(helper(folder.path().join("none").as_os_str()));
}
