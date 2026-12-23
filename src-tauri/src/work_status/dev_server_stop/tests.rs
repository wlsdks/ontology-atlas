use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use super::stop_log::{KEPT_LINES, StopLog};
use super::{LOOKS_FOR_ANOTHER, LOOKS_FOR_ITS_END, ServerStop, stop_offered};
use crate::work_status::load::fake_mac::{ATLAS_PID, FakeMac, MIB};
use crate::work_status::process_signal::{SignalSender, StopTarget, Surroundings};
use machine_calls::process_key::ProcessKey;
use machine_facts::AgentTool;

const SESSION: u32 = 20;
const SHELL: u32 = 21;
const SERVER: u32 = 22;
const NEXT_SERVER: u32 = 23;
const PORT: u16 = 5173;
const HMR_PORT: u16 = 24_678;
const PLANTED: &str = "atlas-planted-7f3c";

/// Notes what the log said at the moment of each signal.
struct Recorder {
    log: PathBuf,
    log_at_signal: Vec<String>,
}

impl SignalSender for Recorder {
    fn terminate(&mut self, _server: ProcessKey) -> bool {
        self.log_at_signal
            .push(std::fs::read_to_string(&self.log).unwrap_or_default());
        true
    }
}

fn worktrees() -> Vec<(PathBuf, String)> {
    vec![(PathBuf::from("/repo"), "main".to_string())]
}

fn mac() -> FakeMac {
    let mut mac = FakeMac::with_cpu();
    let folder = format!("/repo/{PLANTED}");
    mac.add(
        SESSION,
        1,
        "2.1.330",
        Some(AgentTool::ClaudeCode),
        "/repo",
        300,
    );
    mac.add(SHELL, SESSION, "zsh", None, "/repo", 1);
    mac.add(SERVER, SHELL, "node", None, &folder, 200);
    mac.ports.insert(SERVER, vec![PORT, HMR_PORT]);
    mac
}

fn offered(mac: &FakeMac) -> StopTarget {
    let listing = mac.table().expect("a listing").listing;
    Surroundings {
        by_pid: &listing.by_pid(),
        births: &listing.births,
        worktrees: &worktrees(),
        acp_pids: &[],
        atlas: ATLAS_PID,
        folder_of: &|pid| mac.folders.get(&pid).cloned(),
        ports_of: &|pid| mac.ports.get(&pid).cloned(),
    }
    .stop_target(SERVER)
    .expect("a server a shell started")
}

/// The one right before the signal: an offer is made from a reading of load.
const LISTINGS_UP_TO_THE_SIGNAL: usize = 1;

struct Stopped {
    answer: Option<ServerStop>,
    log_at_signal: Vec<String>,
    log: String,
    waits: usize,
}

/// One stop of the offered server on a machine `before_listing` changes as time passes.
fn stop(
    log_folder: &Path,
    mut before_listing: impl FnMut(&mut FakeMac, usize) + Send + 'static,
) -> Stopped {
    let mut mac = mac();
    let offered = offered(&mac);
    let computer = mac.computer();
    computer.before_each_listing(move |computer, listing| {
        before_listing(&mut mac, listing);
        mac.tell(computer);
    });
    let log = log_folder.join("server-stop.log");
    let mut recorder = Recorder {
        log: log.clone(),
        log_at_signal: vec![],
    };
    let mut waits = 0;
    let answer = stop_offered(
        &computer,
        &mut recorder,
        &offered,
        &worktrees(),
        &[],
        &StopLog::in_folder(log_folder),
        || waits += 1,
    );
    Stopped {
        answer,
        log_at_signal: recorder.log_at_signal,
        log: std::fs::read_to_string(log).unwrap_or_default(),
        waits,
    }
}

fn logged(log: &str) -> Vec<serde_json::Value> {
    log.lines()
        .map(|line| {
            let mut line: serde_json::Value = serde_json::from_str(line).expect("a JSON line");
            let at = line.as_object_mut().expect("an object").remove("at");
            assert!(at.is_some_and(|at| at.is_u64()));
            line
        })
        .collect()
}

#[test]
fn the_log_line_is_written_before_the_signal_and_completed_with_the_result() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let stopped = stop(&folder.path().join("app-data"), |mac, listing| {
        if listing > LISTINGS_UP_TO_THE_SIGNAL {
            mac.end(SERVER);
        }
    });
    assert_eq!(
        stopped.answer,
        Some(ServerStop::Stopped {
            memory_bytes: Some(200 * MIB)
        })
    );
    assert_eq!(stopped.waits, 1 + LOOKS_FOR_ANOTHER);
    let [at_signal] = stopped.log_at_signal.as_slice() else {
        panic!("one signal, not {}", stopped.log_at_signal.len());
    };
    assert_eq!(
        logged(at_signal),
        [serde_json::json!({ "ports": [PORT, HMR_PORT], "kind": "node" })]
    );
    assert_eq!(
        logged(&stopped.log),
        [serde_json::json!({ "ports": [PORT, HMR_PORT], "kind": "node", "result": "stopped" })]
    );
    assert!(!stopped.log.contains(PLANTED));
}

#[test]
fn a_server_that_stays_is_still_running_after_the_whole_wait() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let stopped = stop(folder.path(), |_, _| ());
    assert_eq!(stopped.answer, Some(ServerStop::StillRunning));
    assert_eq!(stopped.waits, LOOKS_FOR_ITS_END);
    assert_eq!(stopped.log_at_signal.len(), 1);
}

#[test]
fn another_server_of_the_session_on_either_port_reads_again() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let again = stop(folder.path(), |mac, listing| {
        if listing == LISTINGS_UP_TO_THE_SIGNAL + 1 {
            mac.end(SERVER);
        }
        if listing == LISTINGS_UP_TO_THE_SIGNAL + 3 {
            mac.add(NEXT_SERVER, SHELL, "node", None, "/repo", 90);
            mac.ports.insert(NEXT_SERVER, vec![HMR_PORT]);
        }
    });
    assert_eq!(again.answer, Some(ServerStop::Again));
}

/// The server ended, and a program it left behind outside the session keeps the port.
#[test]
fn a_port_kept_open_outside_the_session_is_still_running() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    for (port, answer) in [
        (PORT, ServerStop::StillRunning),
        (HMR_PORT, ServerStop::StillRunning),
        (
            PORT + 1,
            ServerStop::Stopped {
                memory_bytes: Some(200 * MIB),
            },
        ),
    ] {
        let stopped = stop(folder.path(), move |mac, listing| {
            if listing == LISTINGS_UP_TO_THE_SIGNAL + 1 {
                mac.end(SERVER);
                mac.add(NEXT_SERVER, 1, "node", None, "/repo", 90);
                mac.ports.insert(NEXT_SERVER, vec![port]);
            }
        });
        assert_eq!(stopped.answer, Some(answer), "{port}");
    }
}

/// The server ended, and the system refused the one listing that tells who holds its port now.
#[test]
fn a_port_nobody_could_check_after_the_end_is_neither_stopped_nor_in_use() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let stopped = stop(folder.path(), |mac, listing| {
        if listing > LISTINGS_UP_TO_THE_SIGNAL {
            mac.end(SERVER);
        }
        mac.refuse_listing = listing == LISTINGS_UP_TO_THE_SIGNAL + 2 + LOOKS_FOR_ANOTHER;
    });
    assert_eq!(stopped.answer, Some(ServerStop::EndedUnchecked));
    assert_eq!(
        logged(&stopped.log),
        [
            serde_json::json!({ "ports": [PORT, HMR_PORT], "kind": "node", "result": "endedUnchecked" })
        ]
    );
}

/// The last look that was answered decides; without one, whether the server still runs is not known.
#[test]
fn only_a_server_nobody_could_look_at_after_the_signal_is_said_to_be_unchecked() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    for (refused_from, status) in [
        (1, "sentUnchecked"),
        (2, "stillRunning"),
        (LOOKS_FOR_ITS_END, "stillRunning"),
    ] {
        let stopped = stop(folder.path(), move |mac, listing| {
            mac.refuse_listing = listing >= LISTINGS_UP_TO_THE_SIGNAL + refused_from;
        });
        let answer = serde_json::to_value(stopped.answer).expect("serializes");
        assert_eq!(answer, serde_json::json!({ "status": status }));
        assert_eq!(stopped.log_at_signal.len(), 1);
        assert_eq!(
            logged(&stopped.log).last().expect("a line")["result"],
            status
        );
    }
}

/// Nothing but the look itself may stand between the look and the signal.
#[test]
fn the_look_before_the_signal_comes_after_the_line_is_on_disk() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let log = folder.path().join("server-stop.log");
    let log_at_look = Arc::new(Mutex::new(String::new()));
    let noted = Arc::clone(&log_at_look);
    stop(folder.path(), move |_, listing| {
        if listing == LISTINGS_UP_TO_THE_SIGNAL {
            *noted.lock().expect("noted") = std::fs::read_to_string(&log).unwrap_or_default();
        }
    });
    assert_eq!(
        logged(&log_at_look.lock().expect("noted")),
        [serde_json::json!({ "ports": [PORT, HMR_PORT], "kind": "node" })]
    );
}

#[test]
fn a_server_that_changed_since_its_offer_gets_no_signal_and_the_log_says_so() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let changed = stop(folder.path(), |mac, listing| {
        if listing == LISTINGS_UP_TO_THE_SIGNAL {
            mac.process(SERVER).parent = 1;
        }
    });
    assert_eq!(changed.answer, Some(ServerStop::Changed));
    assert!(changed.log_at_signal.is_empty());
    assert_eq!(
        logged(&changed.log),
        [serde_json::json!({ "ports": [PORT, HMR_PORT], "kind": "node", "result": "changed" })]
    );
}

#[test]
fn no_signal_is_sent_when_its_line_cannot_be_written() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let not_a_folder = folder.path().join("file");
    std::fs::write(&not_a_folder, "").expect("a file");
    let refused = stop(&not_a_folder, |_, _| ());
    assert_eq!(refused.answer, None);
    assert!(refused.log_at_signal.is_empty());
}

#[test]
fn the_log_keeps_its_last_thousand_lines() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let path = folder.path().join("server-stop.log");
    let old: String = (0..KEPT_LINES)
        .map(|line| format!("{{\"at\":{line}}}\n"))
        .collect();
    std::fs::write(&path, old).expect("an old log");
    let stopped = stop(folder.path(), |_, _| ());
    let lines: Vec<&str> = stopped.log.lines().collect();
    assert_eq!(lines.len(), KEPT_LINES);
    assert_eq!(lines.first(), Some(&"{\"at\":1}"));
    assert!(
        lines
            .last()
            .is_some_and(|last| last.contains("stillRunning"))
    );
}

/// A build that writes more on a line, or a kind this one does not know, loses nothing to a stop
/// made by this one.
#[test]
fn a_newer_server_stop_log_is_kept_as_it_is() {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let newer = concat!(
        r#"{"format":2,"at":1,"port":5173,"kind":"notYetKnown","result":"notYetKnown","why":{"a":1}}"#,
        "\n{\"at\": 2, \"later\": true}\n",
    );
    std::fs::write(folder.path().join("server-stop.log"), newer).expect("a newer log");

    let stopped = stop(folder.path(), |_, _| ());

    let ours = stopped.log.strip_prefix(newer).expect("the newer lines");
    assert_eq!(ours.lines().count(), 1, "{ours}");
}

/// The kernel, the signal and the log at once, with stand-ins this test started itself.
#[cfg(target_os = "macos")]
mod on_this_mac {
    use std::os::unix::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::{Child, Command, Stdio};
    use std::time::{Duration, Instant};

    use super::super::{LOOK_GAP, ServerStop, StopLog, stop_offered};
    use crate::work_status::load::Asked;
    use crate::work_status::load::offers::Offers;
    use crate::work_status::load::stand_ins::read_of;
    use crate::work_status::process_signal::KernelSignals;
    use machine_calls::one_tree::OneTree;
    use machine_calls::signal::{exit_uncollected, kill_group};

    const TEST_NAME: &str = "a_real_server_a_shell_started_is_stopped_and_its_agent_goes_on";
    const ROLE: &str = "ATLAS_STOP_TEST_ROLE";
    const PORT_FILE: &str = "ATLAS_STOP_TEST_PORT_FILE";
    const HANG_LIMIT: Duration = Duration::from_secs(60);

    struct KilledWithItsGroup(Child);

    impl Drop for KilledWithItsGroup {
        fn drop(&mut self) {
            // The group `process_group(0)` made for this child.
            kill_group(&self.0);
            let _ = self.0.wait();
        }
    }

    /// Runs this test alone, where `ROLE` makes it play a stand-in.
    fn arguments() -> [String; 3] {
        let (_, module) = module_path!().split_once("::").expect("a module");
        [
            "--exact".into(),
            format!("{module}::{TEST_NAME}"),
            "--test-threads=1".into(),
        ]
    }

    fn play(role: &str) {
        if role == "server" {
            let server = std::net::TcpListener::bind("127.0.0.1:0").expect("a port");
            let port = server.local_addr().expect("bound").port();
            let file = PathBuf::from(std::env::var_os(PORT_FILE).expect("the port file"));
            let unfinished = file.with_extension("next");
            std::fs::write(&unfinished, port.to_string()).expect("the port is told");
            std::fs::rename(unfinished, file).expect("the port is told whole");
            std::thread::sleep(HANG_LIMIT);
        } else {
            let server = std::env::current_exe()
                .expect("this program")
                .with_file_name("node");
            let _ = Command::new("/bin/sh")
                .args(["-c", "\"$0\" \"$@\"; true"])
                .arg(server)
                .args(arguments())
                .env(ROLE, "server")
                .status();
            std::thread::sleep(HANG_LIMIT);
        }
    }

    fn port_told_in(file: &Path) -> u16 {
        let deadline = Instant::now() + HANG_LIMIT;
        loop {
            if let Ok(port) = std::fs::read_to_string(file) {
                return port.parse().expect("a port");
            }
            assert!(Instant::now() < deadline, "the server never listened");
            std::thread::sleep(LOOK_GAP);
        }
    }

    #[test]
    fn a_real_server_a_shell_started_is_stopped_and_its_agent_goes_on() {
        if let Ok(role) = std::env::var(ROLE) {
            play(&role);
            return;
        }
        let base = tempfile::tempdir().expect("a temporary folder");
        let base = crate::verbatim::canonicalize(base.path()).expect("its canonical path");
        let repository = base.join("repo");
        std::fs::create_dir_all(&repository).expect("the repository");
        let this_program = std::env::current_exe().expect("this program");
        for name in ["claude", "node"] {
            std::fs::copy(&this_program, base.join(name)).expect("a stand-in program");
        }
        let port_file = base.join("port");
        let agent = KilledWithItsGroup(
            Command::new(base.join("claude"))
                .args(arguments())
                .env(ROLE, "agent")
                .env(PORT_FILE, &port_file)
                .current_dir(&repository)
                .process_group(0)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .expect("the stand-in agent starts"),
        );
        let port = port_told_in(&port_file);

        let stand_ins = OneTree {
            root: agent.0.id(),
            keeps_beside: |_| false,
        };
        let worktrees = [(repository.clone(), "main".to_string())];
        let mut offers = Offers::default();
        let sent = [agent.0.id()];
        let asked = Asked {
            root: &repository,
            ..Asked::new(&worktrees, &[], &sent)
        };
        let read = read_of(stand_ins, asked, &mut offers).expect("this Mac");
        let rows = read.ports.expect("the ports");
        let [row] = rows.as_slice() else {
            panic!("one row, not {}", rows.len());
        };
        assert_eq!(row.ports, [port]);
        let offer = row.stop.expect("a server that may be stopped");
        let offered = offers
            .find(&repository, offer.id, Instant::now())
            .expect("held");

        let answer = stop_offered(
            &stand_ins,
            &mut KernelSignals,
            &offered,
            &worktrees,
            &[],
            &StopLog::in_folder(&base),
            || std::thread::sleep(LOOK_GAP),
        );
        assert!(
            matches!(answer, Some(ServerStop::Stopped { memory_bytes: Some(bytes) }) if bytes > 0),
            "{answer:?}"
        );
        // Not `try_wait`, which would free the number `KilledWithItsGroup` signals.
        assert_eq!(exit_uncollected(&agent.0).expect("asked"), None);
        let log = std::fs::read_to_string(base.join("server-stop.log")).expect("the log");
        assert!(log.contains("\"result\":\"stopped\""), "{log}");
        assert!(!log.contains(&*base.to_string_lossy()));
    }
}
