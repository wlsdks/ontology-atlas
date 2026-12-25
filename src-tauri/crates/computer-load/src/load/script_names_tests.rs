//! Real programs of this test's own, named `node` and `python3`, each holding a listening port and
//! started with planted words.

use std::io::Write;
use std::net::TcpListener;
use std::os::fd::OwnedFd;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use super::ports::PortRow;
use super::stand_ins::read_of;
use super::{Asked, LoadRead};
use agents_at_work::plain_text::PlainText;
use agents_at_work::script_name::{BLOCK_BYTES, name_in};
use machine_calls::one_tree::OneTree;
use machine_calls::processes::KernelProcesses;
use machine_calls::resources::ProgramArguments as _;
use machine_facts::Runtime;

/// Sleeps, after writing `TITLE` over its arguments as Node.js does when a program names itself.
const STAND_IN: &str = r#"
    #include <stdlib.h>
    #include <string.h>
    #include <unistd.h>
    int main(int argc, char **argv) {
        const char *title = getenv("TITLE");
        if (title) {
            char *end = argv[argc - 1] + strlen(argv[argc - 1]) + 1;
            size_t room = end - argv[0];
            memset(argv[0], 0, room);
            strncpy(argv[0], title, room - 1);
        }
        write(1, ".", 1);
        for (;;) pause();
    }"#;

struct StandIn {
    process: Child,
    port: u16,
}

impl Drop for StandIn {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

/// The stand-in under `name`, built by the compiler that links this test.
fn build(folder: &Path, name: &str) {
    let mut compiler = Command::new("cc")
        .args(["-x", "c", "-", "-o", name])
        .current_dir(folder)
        .stdin(Stdio::piped())
        .spawn()
        .expect("the compiler starts");
    let mut source = compiler.stdin.take().expect("its input");
    source.write_all(STAND_IN.as_bytes()).expect("the source");
    drop(source);
    assert!(compiler.wait().expect("the compiler ends").success());
}

/// Its standard input is a listening socket, so the kernel lists the port as its own.
fn start(folder: &Path, name: &str, arguments: &[&str], title: Option<&str>) -> StandIn {
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let port = listener.local_addr().expect("its address").port();
    let mut command = Command::new(folder.join(name));
    command
        .args(arguments)
        .env("API_KEY", "marker4.mjs")
        .current_dir(folder)
        .stdin(Stdio::from(OwnedFd::from(listener)))
        .stdout(Stdio::piped());
    if let Some(title) = title {
        command.env("TITLE", title);
    }
    let mut process = command.spawn().expect("the stand-in starts");
    let mut ready = process.stdout.take().expect("its output");
    std::io::Read::read_exact(&mut ready, &mut [0]).expect("the stand-in runs");
    StandIn { process, port }
}

fn read_stand_ins() -> LoadRead {
    let tree = OneTree {
        root: std::process::id(),
        keeps_beside: |_| false,
    };
    read_of(tree, Asked::new(&[], &[], &[])).expect("this Mac")
}

#[test]
fn no_planted_word_leaves_a_real_program_and_its_block_is_erased() {
    let temporary = tempfile::tempdir().expect("a temporary folder");
    let folder = temporary.path().join("needs-context");
    std::fs::create_dir(&folder).expect("the folder");
    build(&folder, "node");
    build(&folder, "python3");
    let cases = [
        (
            "node",
            &["--import", "marker2", "/work/server.mjs", "marker3"][..],
            None,
            Some("server.mjs"),
        ),
        (
            "node",
            &[
                "--token",
                "marker1",
                "--import",
                "marker2",
                "server.mjs",
                "marker3",
            ],
            None,
            None,
        ),
        ("node", &["-e", "marker5"], None, None),
        ("node", &[], None, None),
        (
            "node",
            &["/work/long/enough/for/a/name.js", "marker3"],
            Some("server marker6"),
            None,
        ),
        // It has room for less than the name, and the environment starts right behind it.
        ("node", &["marker3"], Some("server marker6 marker6"), None),
        (
            "python3",
            &["-u", "serve.py", "marker3"],
            None,
            Some("serve.py"),
        ),
        ("python3", &["-m", "marker5"], None, None),
    ];
    let stand_ins: Vec<StandIn> = cases
        .iter()
        .map(|(name, arguments, title, _)| start(&folder, name, arguments, *title))
        .collect();

    let deadline = Instant::now() + Duration::from_secs(30);
    let (read, rows) = loop {
        let read = read_stand_ins();
        let ports = read.ports.clone().expect("the ports");
        let rows: Vec<Option<PortRow>> = stand_ins
            .iter()
            .map(|stand_in| {
                let is_its = |row: &&PortRow| row.ports.contains(&stand_in.port);
                ports.iter().find(is_its).cloned()
            })
            .collect();
        if rows.iter().all(Option::is_some) || Instant::now() > deadline {
            break (read, rows);
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    for ((name, _, _, script), row) in cases.iter().zip(&rows) {
        let row = row.as_ref().expect("a row for each");
        assert_eq!(row.script.as_ref().map(PlainText::text), *script, "{name}");
    }
    for told in [
        serde_json::to_string(&read).expect("serializes"),
        format!("{read:?}"),
    ] {
        assert!(!told.contains("marker"), "a planted word is told");
    }

    let mut buffer = vec![0xAA; BLOCK_BYTES];
    for (stand_in, (name, _, _, script)) in stand_ins.iter().zip(&cases) {
        let runtime = if *name == "node" {
            Runtime::Node
        } else {
            Runtime::Python
        };
        let pid = stand_in.process.id();
        let name = name_in(&mut buffer, runtime, |block| {
            KernelProcesses.arguments(pid, block)
        });
        assert_eq!(name.as_ref().map(PlainText::text), *script);
        assert!(buffer.iter().all(|byte| *byte == 0), "the block stayed");
        // The kernel writes the end of a block that is too long, where the environment is.
        let mut short = [0xAA; 64];
        assert_eq!(KernelProcesses.arguments(pid, &mut short), None);
    }
}
