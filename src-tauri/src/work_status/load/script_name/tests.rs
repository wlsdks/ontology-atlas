use super::{name_in, node_option_takes_next};
use crate::work_status::agent_sessions::plain_text::PlainText;
use crate::work_status::load::attribute::ToolGroup;

const NODE: &str = "/opt/runtime/bin/node";
const PYTHON: &str = "/opt/runtime/bin/python3.13";
const ENVIRONMENT: [&str; 2] = ["API_KEY=marker4.mjs", "HOME=/Users/me"];

/// The block as macOS writes it: the count, the path, filling to a multiple of eight, the
/// arguments and the environment.
fn block_counting(count: usize, program: &str, arguments: &[&str]) -> Vec<u8> {
    let mut strings = program.as_bytes().to_vec();
    strings.resize((program.len() / 8 + 1) * 8, 0);
    for word in arguments.iter().chain(&ENVIRONMENT) {
        strings.extend(word.as_bytes());
        strings.push(0);
    }
    let count = i32::try_from(count).expect("a small count");
    [count.to_ne_bytes().to_vec(), strings].concat()
}

/// The name read from `written`, in a buffer that is checked to hold only zeros afterwards.
fn read(kind: ToolGroup, written: &[u8]) -> Option<String> {
    let mut buffer = vec![0xAA; written.len() + 64];
    let name = name_in(&mut buffer, kind, |block| {
        block[..written.len()].copy_from_slice(written);
        Some(written.len())
    });
    assert!(buffer.iter().all(|byte| *byte == 0), "the block stayed");
    name.as_ref().map(PlainText::text).map(str::to_string)
}

fn node(arguments: &[&str]) -> Option<String> {
    let arguments = [&["node"], arguments].concat();
    read(
        ToolGroup::Node,
        &block_counting(arguments.len(), NODE, &arguments),
    )
}

fn python(arguments: &[&str]) -> Option<String> {
    let arguments = [&["python3"], arguments].concat();
    read(
        ToolGroup::Python,
        &block_counting(arguments.len(), PYTHON, &arguments),
    )
}

#[test]
fn the_script_is_the_first_word_that_is_no_option_and_no_options_value() {
    for (arguments, name) in [
        (
            &["/work/shop/node_modules/vite/bin/vite.js", "--port", "1"][..],
            "vite.js",
        ),
        (&["server"], "server"),
        (&["--import", "tsx", "src/dev.ts"], "dev.ts"),
        (&["-r", "./setup.cjs", "--require=./b.cjs", "a.js"], "a.js"),
        (&["--env-file", ".env", "--watch", "a.js"], "a.js"),
        (&["--inspect", "a.js"], "a.js"),
        (&["--inspect=127.0.0.1:9229", "a.js"], "a.js"),
        (
            &["--max_old_space_size=4096", "--no-warnings", "a.js"],
            "a.js",
        ),
        (&["--", "-odd-name.js"], "-odd-name.js"),
        (&["/work/한글 서버.mjs"], "한글 서버.mjs"),
    ] {
        assert_eq!(node(arguments).as_deref(), Some(name), "{arguments:?}");
    }
    for (arguments, name) in [
        (&["manage.py", "runserver"][..], "manage.py"),
        (&["-u", "/work/serve.py"], "serve.py"),
        (&["-Bu", "-W", "ignore", "serve.py"], "serve.py"),
        (&["-Wignore", "-X", "dev", "serve.py"], "serve.py"),
        (&["-uX", "dev", "serve.py"], "serve.py"),
        (
            &["--check-hash-based-pycs", "never", "serve.py"],
            "serve.py",
        ),
    ] {
        assert_eq!(python(arguments).as_deref(), Some(name), "{arguments:?}");
    }
}

#[test]
fn code_standard_input_and_an_option_that_is_not_listed_have_no_name() {
    for arguments in [
        &[][..],
        &["-e", "marker5"],
        &["--eval=marker5"],
        &["-p", "marker5"],
        &["-"],
        &["--token", "marker1", "a.js"],
        &["--token=marker1", "a.js"],
        // Its value belongs to it only after a `=`, so what comes next is not known to be a script.
        &["--max-old-space-size", "4096", "a.js"],
        &["inspect", "a.js"],
        &["--import"],
        &["--import", "marker2"],
        &["", "a.js"],
        &["."],
        &["dist/"],
    ] {
        assert_eq!(node(arguments), None, "{arguments:?}");
    }
    for arguments in [
        &["-c", "marker5"][..],
        &["-m", "marker5"],
        &["-Bm", "marker5"],
        &["-um", "marker5"],
        &["-"],
        &["--token", "marker1", "a.py"],
        &["-W"],
    ] {
        assert_eq!(python(arguments), None, "{arguments:?}");
    }
}

#[test]
fn a_word_that_may_hold_a_secret_has_no_name() {
    let token = format!("ghp_{}", "a1".repeat(18));
    let split_token = format!("ghp_\u{202e}{}", "a1".repeat(18));
    let longer_than_a_path = format!("/{}/a.js", "x".repeat(1_024));
    for word in [
        "API_KEY=marker4.mjs",
        "/work/a=b/server.js",
        "https://me:marker1@host/server.js",
        &token,
        &split_token,
        &longer_than_a_path,
    ] {
        assert_eq!(node(&[word, "a.js"]), None, "{word}");
        assert_eq!(python(&["-u", word]), None, "{word}");
    }
    let mut no_utf8 = block_counting(2, NODE, &["node", "a?.js"]);
    let at = no_utf8
        .iter()
        .position(|byte| *byte == b'?')
        .expect("the mark");
    no_utf8[at] = 0xFF;
    assert_eq!(read(ToolGroup::Node, &no_utf8), None);
}

/// A program that renames itself writes the name over its arguments and zeros what is left.
#[test]
fn a_program_that_renamed_itself_is_told_by_the_first_word_of_that_name() {
    let renamed = |title: &str, count: usize| {
        let zeroed = [title, "", "", "", "", ""];
        read(ToolGroup::Node, &block_counting(count, NODE, &zeroed))
    };
    assert_eq!(renamed("server marker6", 3).as_deref(), Some("server"));
    assert_eq!(
        renamed("next-server (v15.1.0)", 2).as_deref(),
        Some("next-server")
    );
    for title in [
        "",
        "Marker6",
        "a:marker6",
        "/bin/marker6",
        "-node",
        "node",
        "node marker6",
        "node --x marker6",
    ] {
        assert_eq!(renamed(title, 3), None, "{title}");
    }
    // It filled all the room, so the environment follows at once, though three words were counted.
    let full = block_counting(3, NODE, &["server marker6"]);
    assert_eq!(read(ToolGroup::Node, &full).as_deref(), Some("server"));
}

#[test]
fn nothing_past_the_count_of_arguments_is_a_name() {
    let odd_environment = ["node", "marker4.mjs"];
    assert_eq!(
        read(ToolGroup::Node, &block_counting(1, NODE, &odd_environment)),
        None
    );
    // `node "" marker3` with an empty name of its own: the count starts at that empty name.
    let nameless = block_counting(2, NODE, &["", "-", "marker4.mjs"]);
    assert_eq!(read(ToolGroup::Node, &nameless), None);
    // Every length of path, so the filling is counted right.
    for length in 1..=9 {
        let program = format!("/{}/node", "x".repeat(length));
        let written = block_counting(2, &program, &["node", "a.js"]);
        assert_eq!(read(ToolGroup::Node, &written).as_deref(), Some("a.js"));
    }
}

#[test]
fn a_block_of_another_program_or_a_broken_one_has_no_name() {
    let written = block_counting(2, NODE, &["node", "a.js"]);
    assert_eq!(read(ToolGroup::Python, &written), None);
    assert_eq!(read(ToolGroup::Other, &written), None);
    let other = block_counting(2, "/opt/runtime/bin/claude", &["node", "a.js"]);
    assert_eq!(read(ToolGroup::Node, &other), None);
    let negative = [(-1_i32).to_ne_bytes().to_vec(), written[4..].to_vec()].concat();
    assert_eq!(read(ToolGroup::Node, &negative), None);
    // Cut anywhere, it has no name or the right one.
    let end_of_script = written
        .windows(5)
        .position(|part| part == b"a.js\0")
        .expect("the script")
        + 5;
    for length in 0..written.len() {
        let expected = (length >= end_of_script).then(|| "a.js".to_string());
        assert_eq!(
            read(ToolGroup::Node, &written[..length]),
            expected,
            "{length}"
        );
    }
}

/// The read may have written before it was refused, and may claim more than there is.
#[test]
fn the_block_is_erased_when_the_read_fails_too() {
    for claimed in [None, Some(usize::MAX)] {
        let mut buffer = [0xAA; 256];
        let name = name_in(&mut buffer, ToolGroup::Node, |block| {
            block.fill(b'm');
            claimed
        });
        assert_eq!(name, None);
        assert_eq!(buffer, [0; 256]);
    }
    let mut buffer = [0xAA; 256];
    let panicked = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        name_in(&mut buffer, ToolGroup::Node, |_| {
            panic!("a read that breaks")
        })
    }));
    assert!(panicked.is_err());
    assert_eq!(buffer, [0; 256]);
}

#[test]
fn an_option_is_known_in_either_spelling_and_not_by_its_beginning() {
    assert_eq!(node_option_takes_next("--env_file"), Some(true));
    assert_eq!(node_option_takes_next("--env-file="), Some(false));
    assert_eq!(node_option_takes_next("--no-deprecation"), Some(false));
    for unlisted in [
        "--env",
        "--env-file-x",
        "--no-",
        "--no-import",
        "--inspectx",
        "--",
        "-x",
    ] {
        assert_eq!(node_option_takes_next(unlisted), None, "{unlisted}");
    }
}

/// Real programs of this test's own, named `node` and `python3`, each holding a listening port and
/// started with planted words.
#[cfg(target_os = "macos")]
mod on_this_mac {
    use std::io::Write;
    use std::net::TcpListener;
    use std::os::fd::OwnedFd;
    use std::path::Path;
    use std::process::{Child, Command, Stdio};
    use std::time::{Duration, Instant};

    use super::*;
    use crate::system_calls::macos::program_arguments::program_arguments;
    use crate::work_status::load::offers::Offers;
    use crate::work_status::load::ports::PortRow;
    use crate::work_status::load::stand_ins::StandInsOnly;
    use crate::work_status::load::{Asked, LoadRead, sample};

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
        let mut mac = StandInsOnly {
            root: std::process::id(),
            keeps_beside: |_| false,
        };
        let asked = Asked::new(&[], &[]);
        sample(
            &mut mac,
            &[],
            asked,
            None,
            &mut Offers::default(),
            Instant::now(),
            0,
        )
        .expect("a sample")
        .0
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
                Some("server"),
            ),
            // It has room for less than the name, and the environment starts right behind it.
            (
                "node",
                &["marker3"],
                Some("server marker6 marker6"),
                Some("server"),
            ),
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

        let mut buffer = vec![0xAA; crate::work_status::load::script_name::BLOCK_BYTES];
        for (stand_in, (name, _, _, script)) in stand_ins.iter().zip(&cases) {
            let kind = if *name == "node" {
                ToolGroup::Node
            } else {
                ToolGroup::Python
            };
            let pid = libc::pid_t::try_from(stand_in.process.id()).expect("a pid");
            let name = name_in(&mut buffer, kind, |block| program_arguments(pid, block));
            assert_eq!(name.as_ref().map(PlainText::text), *script);
            assert!(buffer.iter().all(|byte| *byte == 0), "the block stayed");
            // The kernel writes the end of a block that is too long, where the environment is.
            let mut short = [0xAA; 64];
            assert_eq!(program_arguments(pid, &mut short), None);
        }
    }
}
