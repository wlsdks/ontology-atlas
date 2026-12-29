use std::path::PathBuf;

use super::{StopTarget, Surroundings, target_now};
use crate::load::fake_mac::{ATLAS_PID, FakeMac, started_at};
use agents_at_work::computer::running_now;
use machine_facts::{AgentTool, Program};

const SESSION: u32 = 20;
const ZSH: u32 = 21;
const NPM: u32 = 22;
const SH: u32 = 23;
const VITE: u32 = 24;
const PORT: u16 = 5173;
const HMR_PORT: u16 = 24_678;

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

fn target(mac: &FakeMac, pid: u32) -> Option<StopTarget> {
    let listing = mac.table().expect("a listing").listing;
    Surroundings {
        by_pid: &listing.by_pid(),
        births: &listing.births,
        worktrees: &worktrees(),
        atlas: ATLAS_PID,
        folder_of: &|pid| mac.folders.get(&pid).cloned(),
        ports_of: &|pid| mac.ports.get(&pid).cloned(),
        is_a_persons_own: &|pid| {
            let file = mac.executables.get(&pid);
            file.is_some_and(|file| Program::is_a_persons_own(file))
        },
        is_a_checkout: &|folder| folder.ends_with("vendor/other"),
    }
    .stop_target(pid)
}

/// Whether a fresh look at `mac` finds the server as it was `offered`.
fn is_as_offered(mac: &FakeMac, offered: &StopTarget, worktrees: &[(PathBuf, String)]) -> bool {
    let computer = mac.computer();
    let found = running_now(&computer)
        .ok()
        .and_then(|listing| target_now(&computer, &listing, offered.pid, worktrees));
    assert_eq!(computer.listings(), 1);
    found.as_ref() == Some(offered)
}

fn is_the_same_after(change: impl FnOnce(&mut FakeMac)) -> bool {
    let mut mac = dev_server_mac();
    let offered = target(&mac, VITE).expect("a server a shell started");
    change(&mut mac);
    is_as_offered(&mac, &offered, &worktrees())
}

type Change = (&'static str, fn(&mut FakeMac));

#[test]
fn each_fact_that_changes_alone_makes_it_another_server() {
    let changes: [Change; 20] = [
        ("the process ended", |mac| mac.end(VITE)),
        ("it started one microsecond later", |mac| {
            let birth = mac.births.get_mut(&VITE).expect("a birth");
            birth.key = started_at(VITE, u64::from(VITE) + 1);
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
            birth.key = started_at(SESSION, u64::from(SESSION) + 1);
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
    let same_despite: Vec<&str> = changes
        .into_iter()
        .filter(|(_, apply)| is_the_same_after(*apply))
        .map(|(change, _)| change)
        .collect();
    assert_eq!(same_despite, [] as [&str; 0]);
}

/// Over IPv4 and IPv6 a port is listened on twice, and nothing promises the order of a read.
#[test]
fn the_same_ports_in_another_order_or_twice_are_the_same_server() {
    assert!(is_the_same_after(|_| ()));
    assert!(is_the_same_after(|mac| {
        mac.ports.insert(VITE, vec![HMR_PORT, PORT, HMR_PORT]);
    }));
}

/// The session worked in this repository when the offer was made and in another now.
#[test]
fn a_session_no_longer_in_the_repository_makes_it_no_server_of_it() {
    let mac = dev_server_mac();
    let offered = target(&mac, VITE).expect("a server a shell started");
    let elsewhere = [(PathBuf::from("/other"), "main".to_string())];
    assert!(!is_as_offered(&mac, &offered, &elsewhere));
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
        assert_eq!(target(&mac, VITE).is_some(), stoppable, "{name}");
    }

    let mut daemon = dev_server_mac();
    daemon.process(VITE).name = "java".into();
    daemon
        .folders
        .insert(VITE, "/Users/me/.gradle/daemon/9.2.1".into());
    assert!(target(&daemon, VITE).is_none());

    let mut tool_server = dev_server_mac();
    tool_server.process(VITE).parent = SESSION;
    assert!(target(&tool_server, VITE).is_none());

    let mut atlas_itself = dev_server_mac();
    atlas_itself.process(ATLAS_PID).parent = ZSH;
    atlas_itself.process(ATLAS_PID).name = "node".into();
    atlas_itself.folders.insert(ATLAS_PID, "/repo".into());
    atlas_itself.ports.insert(ATLAS_PID, vec![PORT]);
    assert!(target(&atlas_itself, ATLAS_PID).is_none());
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
            target(&mac, VITE).is_some(),
            stoppable,
            "{session} {server}"
        );
    }
}

const AN_APPS: &str = "/Applications/Sample Editor.app/Contents/MacOS/Helper";

/// What becomes of the server, and whether it may still be stopped.
type Case = (&'static str, bool, fn(&mut FakeMac));

/// npm > node, and no agent program or shell above: what stays when a terminal was closed.
fn server_without_a_session() -> FakeMac {
    let mut mac = FakeMac::with_cpu();
    mac.add(ATLAS_PID, 1, "ontology-atlas", None, "/", 100);
    mac.add(NPM, 1, "node", None, "/repo", 40);
    mac.add(VITE, NPM, "node", None, "/repo/web", 200);
    mac.ports.insert(VITE, vec![PORT]);
    mac
}

#[test]
fn a_server_without_a_session_is_a_target_only_when_a_person_started_it_in_the_repository() {
    let alone = server_without_a_session();
    let found = target(&alone, VITE).expect("a server of the repository");
    assert_eq!(found.session_pid(), None);
    assert!(is_as_offered(&alone, &found, &worktrees()));

    let changes: [Case; 15] = [
        ("another project", false, |mac| {
            mac.folders.insert(VITE, "/elsewhere".into());
        }),
        ("another project inside this one", false, |mac| {
            mac.folders.insert(VITE, "/repo/vendor/other/web".into());
        }),
        ("a folder beside it", true, |mac| {
            mac.folders.insert(VITE, "/repo/vendor".into());
        }),
        ("a Java build at work, which listens too", false, |mac| {
            mac.process(VITE).name = "java".into();
        }),
        (
            "an agent Atlas started, of a kind it does not know",
            false,
            |mac| {
                mac.process(NPM).parent = ATLAS_PID;
                mac.add(SH, NPM, "bash", None, "/repo", 1);
                mac.process(VITE).parent = SH;
            },
        ),
        ("a shell in a terminal of Atlas", true, |mac| {
            mac.add(SH, ATLAS_PID, "zsh", None, "/repo", 1);
            mac.process(NPM).parent = SH;
        }),
        ("its folder is refused", false, |mac| {
            mac.folders.remove(&VITE);
        }),
        ("an app brought its program", false, |mac| {
            mac.executables.insert(VITE, AN_APPS.into());
        }),
        ("macOS brought its program", false, |mac| {
            mac.executables.insert(VITE, "/usr/libexec/node".into());
        }),
        ("its program is not told", false, |mac| {
            mac.executables.remove(&VITE);
        }),
        ("an app started it", false, |mac| {
            mac.executables.insert(NPM, AN_APPS.into());
        }),
        ("an app's terminal did", true, |mac| {
            mac.executables.insert(NPM, AN_APPS.into());
            mac.add(SH, NPM, "zsh", None, "/repo", 1);
            mac.process(VITE).parent = SH;
        }),
        ("Atlas started it", false, |mac| {
            mac.process(VITE).parent = ATLAS_PID;
        }),
        ("Atlas runs under it", false, |mac| {
            mac.process(ATLAS_PID).parent = VITE;
        }),
        ("it is a database", false, |mac| {
            mac.process(VITE).name = "postgres".into();
        }),
    ];
    for (what, stoppable, change) in changes {
        let mut mac = server_without_a_session();
        change(&mut mac);
        assert_eq!(target(&mac, VITE).is_some(), stoppable, "{what}");
    }
}

/// The kernel, with stand-ins this test started itself.
#[cfg(target_os = "macos")]
mod on_this_mac {
    use std::process::Command;

    use super::super::{KernelSignals, SignalSender};
    use machine_calls::process_key::ProcessKey;

    #[test]
    fn a_stand_in_ends_by_its_own_start_and_survives_another() {
        use std::os::unix::process::ExitStatusExt;

        let mut stand_in = Command::new("/bin/sleep")
            .arg("60")
            .spawn()
            .expect("the stand-in starts");
        let key = ProcessKey::of_child(&stand_in).expect("its start");
        assert!(!KernelSignals.terminate(ProcessKey::fixture_started(stand_in.id(), 1)));
        assert!(stand_in.try_wait().expect("asked").is_none());
        assert!(KernelSignals.terminate(key));
        let ended = stand_in.wait().expect("it ends");
        assert_eq!(ended.signal(), Some(libc::SIGTERM));
    }
}
