use std::path::PathBuf;

use super::{SignalSender, StopTarget, Surroundings, terminate_if_unchanged};
use crate::child_process::process_key::StartTime;
use crate::work_status::agent_processes::AgentTool;
use crate::work_status::load::fake_mac::{ATLAS_PID, FakeMac};
use crate::work_status::load::source::LoadSource;

const SESSION: u32 = 20;
const ZSH: u32 = 21;
const NPM: u32 = 22;
const SH: u32 = 23;
const VITE: u32 = 24;
const PORT: u16 = 5173;
const HMR_PORT: u16 = 24_678;

/// Keeps each signal in place of sending it.
#[derive(Default)]
struct Recorder(Vec<(u32, StartTime)>);

impl SignalSender for Recorder {
    fn terminate(&mut self, pid: u32, started: StartTime) -> bool {
        self.0.push((pid, started));
        true
    }
}

fn worktrees() -> Vec<(PathBuf, String)> {
    vec![(PathBuf::from("/repo"), "main".to_string())]
}

/// agent > zsh > npm > sh > vite, the server's own parent being `sh`; Atlas runs apart.
fn dev_server_mac() -> FakeMac {
    let mut mac = FakeMac::with_cpu();
    mac.add(ATLAS_PID, 1, "ontology-atlas", None, "/", 100);
    mac.add(
        SESSION,
        1,
        "2.1.330",
        Some(AgentTool::ClaudeCode),
        "/repo",
        300,
    );
    mac.add(ZSH, SESSION, "zsh", None, "/repo", 1);
    mac.add(NPM, ZSH, "node", None, "/repo", 40);
    mac.add(SH, NPM, "sh", None, "/repo", 1);
    mac.add(VITE, SH, "node", None, "/repo", 200);
    mac.ports.insert(VITE, vec![PORT, HMR_PORT]);
    mac
}

fn target(mac: &mut FakeMac, pid: u32, acp_pids: &[u32]) -> Option<StopTarget> {
    let listing = mac.processes().expect("a listing");
    Surroundings {
        by_pid: &listing.by_pid(),
        births: &listing.births,
        worktrees: &worktrees(),
        acp_pids,
    }
    .stop_target(mac, pid)
}

/// The signals sent for the server offered on `dev_server_mac`, once `change` has happened.
fn signals_after(change: impl FnOnce(&mut FakeMac)) -> Vec<(u32, StartTime)> {
    let mut mac = dev_server_mac();
    let offered = target(&mut mac, VITE, &[]).expect("a server a shell started");
    change(&mut mac);
    let mut recorder = Recorder::default();
    let sent = terminate_if_unchanged(&mut mac, &mut recorder, &offered, &worktrees(), &[]);
    assert_eq!(sent, !recorder.0.is_empty());
    recorder.0
}

#[test]
fn an_unchanged_server_gets_one_signal_after_one_listing() {
    let mut mac = dev_server_mac();
    let offered = target(&mut mac, VITE, &[]).expect("a server a shell started");
    let listings_before = mac.listings;
    let mut recorder = Recorder::default();
    assert!(terminate_if_unchanged(
        &mut mac,
        &mut recorder,
        &offered,
        &worktrees(),
        &[]
    ));
    assert_eq!(recorder.0, [(VITE, StartTime::fixture(u64::from(VITE)))]);
    assert_eq!(mac.listings - listings_before, 1);
}

type Change = (&'static str, fn(&mut FakeMac));

#[test]
fn each_fact_that_changes_alone_leaves_the_server_unsignalled() {
    let changes: [Change; 20] = [
        ("the process ended", |mac| mac.end(VITE)),
        ("it started one microsecond later", |mac| {
            let birth = mac.births.get_mut(&VITE).expect("a birth");
            birth.started = StartTime::fixture(u64::from(VITE) + 1);
        }),
        ("another user runs it", |mac| {
            mac.births.get_mut(&VITE).expect("a birth").uid += 1;
        }),
        ("its direct parent", |mac| mac.process(VITE).parent = NPM),
        ("its kernel name", |mac| {
            mac.process(VITE).name = "python3".into();
        }),
        ("its working folder", |mac| {
            mac.folders.insert(VITE, "/repo/web".into());
        }),
        ("its working folder is refused", |mac| {
            mac.folders.remove(&VITE);
        }),
        ("one of the ports it listens on", |mac| {
            mac.ports.insert(VITE, vec![PORT + 1, HMR_PORT]);
        }),
        ("it listens on one more port", |mac| {
            mac.ports.insert(VITE, vec![PORT, HMR_PORT, HMR_PORT + 1]);
        }),
        ("it listens on one port fewer", |mac| {
            mac.ports.insert(VITE, vec![PORT]);
        }),
        ("it listens on no port", |mac| {
            mac.ports.insert(VITE, vec![]);
        }),
        ("its ports are refused", |mac| mac.refuse_ports = true),
        ("the shell above it ended, its own parent the same", |mac| {
            mac.end(ZSH);
            mac.process(NPM).parent = 1;
        }),
        ("another agent took the session's number", |mac| {
            let birth = mac.births.get_mut(&SESSION).expect("a birth");
            birth.started = StartTime::fixture(u64::from(SESSION) + 1);
        }),
        ("the session's number is no agent's", |mac| {
            mac.process(SESSION).tool = None;
        }),
        ("a nearer agent stands above it", |mac| {
            mac.process(NPM).tool = Some(AgentTool::Codex);
        }),
        ("it became an agent program", |mac| {
            mac.process(VITE).tool = Some(AgentTool::ClaudeCode);
        }),
        ("Atlas runs under it", |mac| {
            mac.process(ATLAS_PID).parent = VITE;
        }),
        ("the agent's direct child is no shell", |mac| {
            mac.process(ZSH).name = "node".into();
        }),
        ("the listing is refused", |mac| mac.refuse_listing = true),
    ];
    let signalled_despite: Vec<&str> = changes
        .into_iter()
        .filter(|(_, apply)| !signals_after(*apply).is_empty())
        .map(|(change, _)| change)
        .collect();
    assert_eq!(signalled_despite, [] as [&str; 0]);
}

/// Over IPv4 and IPv6 a port is listened on twice, and nothing promises the order of a read.
#[test]
fn the_same_ports_in_another_order_or_twice_are_the_same_server() {
    let signals = signals_after(|mac| {
        mac.ports.insert(VITE, vec![HMR_PORT, PORT, HMR_PORT]);
    });
    assert_eq!(signals, [(VITE, StartTime::fixture(u64::from(VITE)))]);
}

/// No offer is made without a port; one that had none would still not match what listens nowhere.
#[test]
fn a_server_without_a_port_is_no_target_and_an_empty_target_matches_nothing() {
    for ports_now in [vec![PORT], vec![]] {
        let mut mac = dev_server_mac();
        let offered = StopTarget {
            ports: vec![],
            ..target(&mut mac, VITE, &[]).expect("a server a shell started")
        };
        mac.ports.insert(VITE, ports_now);
        let mut recorder = Recorder::default();
        assert!(!terminate_if_unchanged(
            &mut mac,
            &mut recorder,
            &offered,
            &worktrees(),
            &[]
        ));
        assert_eq!(recorder.0, []);
    }
}

/// The session worked in this repository when the offer was made and in another now.
#[test]
fn a_session_no_longer_in_the_repository_leaves_the_server_unsignalled() {
    let mut mac = dev_server_mac();
    let offered = target(&mut mac, VITE, &[]).expect("a server a shell started");
    let mut recorder = Recorder::default();
    let elsewhere = [(PathBuf::from("/other"), "main".to_string())];
    assert!(!terminate_if_unchanged(
        &mut mac,
        &mut recorder,
        &offered,
        &elsewhere,
        &[]
    ));
    assert_eq!(recorder.0, []);
}

/// The server, or anything above it, is now an Atlas conversation's adapter.
#[test]
fn an_atlas_conversation_at_or_above_the_server_leaves_it_unsignalled() {
    for adapter in [VITE, NPM, SESSION] {
        let mut mac = dev_server_mac();
        let offered = target(&mut mac, VITE, &[]).expect("a server a shell started");
        let mut recorder = Recorder::default();
        assert!(!terminate_if_unchanged(
            &mut mac,
            &mut recorder,
            &offered,
            &worktrees(),
            &[adapter]
        ));
        assert_eq!(recorder.0, [], "{adapter}");
    }
}

#[test]
fn only_a_node_python_or_java_server_a_shell_started_is_a_target() {
    for (name, stoppable) in [
        ("node", true),
        ("python3", true),
        ("Python", true),
        ("java", true),
        ("cargo", false),
        ("git", false),
        ("xcodebuild", false),
        ("claude", false),
        ("postgres", false),
    ] {
        let mut mac = dev_server_mac();
        mac.process(VITE).name = name.into();
        assert_eq!(target(&mut mac, VITE, &[]).is_some(), stoppable, "{name}");
    }

    let mut daemon = dev_server_mac();
    daemon.process(VITE).name = "java".into();
    daemon
        .folders
        .insert(VITE, "/Users/me/.gradle/daemon/9.2.1".into());
    assert!(target(&mut daemon, VITE, &[]).is_none());

    let mut tool_server = dev_server_mac();
    tool_server.process(VITE).parent = SESSION;
    assert!(target(&mut tool_server, VITE, &[]).is_none());

    let mut atlas_itself = dev_server_mac();
    atlas_itself.process(ATLAS_PID).parent = ZSH;
    atlas_itself.process(ATLAS_PID).name = "node".into();
    atlas_itself.folders.insert(ATLAS_PID, "/repo".into());
    atlas_itself.ports.insert(ATLAS_PID, vec![PORT]);
    assert!(target(&mut atlas_itself, ATLAS_PID, &[]).is_none());
}

/// A session that sits outside the repository but runs its server inside it is in the repository.
#[test]
fn the_session_is_in_the_repository_through_its_own_folder_or_the_servers() {
    for (session, server, stoppable) in [
        ("/elsewhere", "/repo", true),
        ("/repo", "/elsewhere", true),
        ("/elsewhere", "/elsewhere", false),
    ] {
        let mut mac = dev_server_mac();
        mac.folders.insert(SESSION, session.into());
        mac.folders.insert(VITE, server.into());
        assert_eq!(
            target(&mut mac, VITE, &[]).is_some(),
            stoppable,
            "{session} {server}"
        );
    }
}

/// The kernel, with stand-ins this test started itself.
#[cfg(target_os = "macos")]
mod on_this_mac {
    use std::process::Command;

    use super::super::{KernelSignals, SignalSender};
    use crate::child_process::process_key::StartTime;

    #[test]
    fn a_stand_in_ends_by_its_own_start_and_survives_another() {
        use std::os::unix::process::ExitStatusExt;

        let mut stand_in = Command::new("/bin/sleep")
            .arg("60")
            .spawn()
            .expect("the stand-in starts");
        let started = StartTime::of(stand_in.id()).expect("its start");
        assert!(!KernelSignals.terminate(stand_in.id(), StartTime::fixture(1)));
        assert!(stand_in.try_wait().expect("asked").is_none());
        assert!(KernelSignals.terminate(stand_in.id(), started));
        let ended = stand_in.wait().expect("it ends");
        assert_eq!(ended.signal(), Some(libc::SIGTERM));
    }
}
