use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use super::attribute::ToolGroup;
use super::fake_mac::{ATLAS_PID, FakeMac, MIB, sample};
use super::offers::Offers;
use super::{Asked, LoadAnswer, LoadRead, LoadStatus, MAX_SESSION_PIDS, Pressure, joined};
use machine_calls::resources::CpuTicks;
use machine_facts::AgentTool;

const PLANTED: &str = "ATLAS_PLANTED_7f3c";
/// The agent of `agent_tree`.
const AGENT: u32 = 10;

fn worktrees() -> Vec<(PathBuf, String)> {
    vec![
        (PathBuf::from("/repo"), "main".to_string()),
        (PathBuf::from("/repo/.worktrees/a"), "a".to_string()),
    ]
}

/// An agent whose child holds 200 MiB, and that child's own child works in a temporary folder.
fn agent_tree(mac: &mut FakeMac) {
    mac.add(
        AGENT,
        1,
        "2.1.330",
        Some(AgentTool::ClaudeCode),
        "/Users/me/elsewhere",
        300,
    );
    mac.add(11, AGENT, "node", None, "/repo/.worktrees/a/web", 200);
    mac.add(12, 11, "python3", None, "/tmp/scratch", 5);
}

fn sessions_sent(mac: &mut FakeMac, acp_pids: &[u32], sent: &[u32]) -> LoadRead {
    sample(
        mac,
        Asked::new(&worktrees(), acp_pids, sent),
        None,
        &mut Offers::default(),
        Instant::now(),
    )
    .expect("a sample")
    .0
}

/// Two Claude Code sessions share the main checkout; each figure is its own tree, wherever its
/// commands work, and only a pid the page sent comes back.
#[test]
fn a_session_sums_its_own_tree_and_only_a_sent_pid_comes_back() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(21, 20, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 40);
    mac.add(22, 21, "cargo", None, "/repo/.worktrees/a", 80);
    mac.add(30, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 200);
    mac.add(31, 30, "node", None, "/repo", 60);
    mac.add(40, 1, "java", None, "/Users/me/.gradle/daemon/8.10", 500);

    let read = sessions_sent(&mut mac, &[], &[20, 999]);
    let pids: Vec<u32> = read.sessions.keys().copied().collect();
    assert_eq!(pids, [20]);
    let first = &read.sessions[&20];
    assert_eq!(first.memory_bytes, 420 * MIB);
    let groups: Vec<(ToolGroup, u32, u64)> = first
        .groups
        .iter()
        .map(|group| (group.tool, group.count, group.memory_bytes))
        .collect();
    assert_eq!(
        groups,
        [
            (ToolGroup::Agent, 2, 340 * MIB),
            (ToolGroup::Rust, 1, 80 * MIB)
        ]
    );

    let both = sessions_sent(&mut mac, &[], &[20, 30]);
    assert_eq!(both.sessions[&30].memory_bytes, 260 * MIB);
    assert!(sessions_sent(&mut mac, &[], &[]).sessions.is_empty());
}

/// An Atlas agent session runs Codex through its adapter: the whole tree is that session's, and
/// Codex's own pid has no figure even when sent.
#[test]
fn an_atlas_session_owns_its_tree_and_an_agent_inside_it_has_no_figure() {
    let mut mac = FakeMac::with_cpu();
    mac.add(ATLAS_PID, 1, "ontology-atlas", None, "/Applications", 100);
    mac.add(6, ATLAS_PID, "node", None, "/repo", 50);
    mac.add(7, 6, "codex", Some(AgentTool::Codex), "/repo", 40);
    mac.add(8, 7, "cargo", None, "/repo/.worktrees/a", 80);
    let read = sessions_sent(&mut mac, &[6], &[6, 7]);
    let pids: Vec<u32> = read.sessions.keys().copied().collect();
    assert_eq!(pids, [6]);
    assert_eq!(read.sessions[&6].memory_bytes, 120 * MIB);
}

/// A Claude Code session started inside another, holding its own lock, keeps its own tree; an
/// agent the page did not send counts toward the nearest one it did.
#[test]
fn a_session_inside_another_keeps_its_own_tree() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(21, 20, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 40);
    mac.add(22, 21, "cargo", None, "/repo/.worktrees/a", 80);
    mac.add(23, 20, "node", None, "/repo", 10);

    let both = sessions_sent(&mut mac, &[], &[20, 21]);
    assert_eq!(both.sessions[&20].memory_bytes, 310 * MIB);
    assert_eq!(both.sessions[&21].memory_bytes, 120 * MIB);

    let outer = sessions_sent(&mut mac, &[], &[20]);
    assert_eq!(outer.sessions[&20].memory_bytes, 430 * MIB);
}

/// Codex run by a Claude Code session: each pid sent gets its own tool's tree.
#[test]
fn codex_under_claude_code_is_its_own_session_when_sent() {
    let mut mac = FakeMac::with_cpu();
    mac.add(30, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 200);
    mac.add(31, 30, "codex", Some(AgentTool::Codex), "/repo", 60);
    mac.add(32, 31, "cargo", None, "/repo/.worktrees/a", 90);
    let read = sessions_sent(&mut mac, &[], &[30, 31]);
    assert_eq!(read.sessions[&30].memory_bytes, 200 * MIB);
    let codex = &read.sessions[&31];
    assert_eq!(codex.memory_bytes, 150 * MIB);
    let groups: Vec<(ToolGroup, u32)> = codex
        .groups
        .iter()
        .map(|group| (group.tool, group.count))
        .collect();
    assert_eq!(groups, [(ToolGroup::Rust, 1), (ToolGroup::Agent, 1)]);
}

#[test]
fn a_program_is_named_from_a_closed_list() {
    let mut mac = FakeMac::with_cpu();
    mac.add(30, 1, "codex", Some(AgentTool::Codex), "/repo", 10);
    mac.add(31, 30, PLANTED, None, "/repo", 20);
    mac.add(32, 30, "clang", None, "/repo", 30);
    mac.add(33, 30, "java", None, "/repo", 40);
    let read = sessions_sent(&mut mac, &[], &[30]);
    let tools: Vec<ToolGroup> = read.sessions[&30]
        .groups
        .iter()
        .map(|group| group.tool)
        .collect();
    assert_eq!(
        tools,
        [
            ToolGroup::Java,
            ToolGroup::Xcode,
            ToolGroup::Other,
            ToolGroup::Agent
        ]
    );
    let sent = serde_json::to_string(&read).expect("serializes");
    assert!(!sent.contains(PLANTED) && !sent.contains("/repo"));
}

#[test]
fn the_load_average_rides_the_sample_rounded_and_a_refused_one_leaves_the_rest() {
    let mut mac = FakeMac::with_cpu();
    agent_tree(&mut mac);
    let numbers = sessions_sent(&mut mac, &[], &[AGENT]).mac;
    assert_eq!(numbers.expect("the Mac").load_average_1, Some(34.31));

    mac.load_average = None;
    let read = sessions_sent(&mut mac, &[], &[AGENT]);
    assert_eq!(read.status, LoadStatus::Read);
    let numbers = read.mac.expect("the Mac's numbers without a load average");
    assert_eq!(numbers.load_average_1, None);
    assert_eq!(numbers.core_count, 18);
    assert!(read.sessions.contains_key(&AGENT));
}

#[test]
fn the_second_sample_gives_cores_and_a_rate_after_a_pause_is_withheld() {
    let mut mac = FakeMac::with_cpu();
    agent_tree(&mut mac);
    let start = Instant::now();
    let (unrated, first) = sample(
        &mut mac,
        Asked::new(&worktrees(), &[], &[AGENT]),
        None,
        &mut Offers::default(),
        start,
    )
    .expect("first");
    assert_eq!(unrated.sessions[&AGENT].cpu_cores, None);
    assert_eq!(unrated.mac.and_then(|mac| mac.cpu_cores), None);
    // Two more CPU seconds for the child over five seconds: 0.4 cores.
    if let Some(usage) = mac.usage.get_mut(&11) {
        usage.cpu_ns += 2_000_000_000;
    }
    mac.cpu_ticks = Some(CpuTicks {
        busy: [100 + 300, 50, 0],
        idle: 850 + 600,
        core_count: 18,
    });
    let later = start + Duration::from_secs(5);
    let (read, _) = sample(
        &mut mac,
        Asked::new(&worktrees(), &[], &[AGENT]),
        Some(&first),
        &mut Offers::default(),
        later,
    )
    .expect("second");
    assert_eq!(read.sessions[&AGENT].cpu_cores, Some(0.4));
    assert_eq!(read.mac.as_ref().and_then(|mac| mac.cpu_cores), Some(6.0));

    let paused = start + Duration::from_secs(60);
    let (read, _) = sample(
        &mut mac,
        Asked::new(&worktrees(), &[], &[AGENT]),
        Some(&first),
        &mut Offers::default(),
        paused,
    )
    .expect("third");
    assert_eq!(read.sessions[&AGENT].cpu_cores, None);
}

#[test]
fn no_gpu_figure_leaves_the_rest_and_a_failed_read_fails_the_sample_only() {
    let mut mac = FakeMac::with_cpu();
    mac.gpu = None;
    agent_tree(&mut mac);
    let read = sessions_sent(&mut mac, &[], &[AGENT]);
    let numbers = read.mac.expect("the Mac's numbers");
    assert_eq!(numbers.gpu_percent, None);
    assert_eq!(numbers.pressure, Pressure::Warning);
    assert_eq!(numbers.core_count, 18);
    assert!(read.sessions.contains_key(&AGENT));

    for refuse in ["listing", "memory", "cpu"] {
        let mut mac = FakeMac::with_cpu();
        agent_tree(&mut mac);
        match refuse {
            "listing" => mac.refuse_listing = true,
            "memory" => mac.refuse_memory = true,
            _ => mac.cpu_ticks = None,
        }
        assert!(
            sample(
                &mut mac,
                Asked::new(&worktrees(), &[], &[]),
                None,
                &mut Offers::default(),
                Instant::now(),
            )
            .is_err()
        );
    }
    let failed = serde_json::to_value(LoadRead::failed()).expect("serializes");
    assert_eq!(
        failed,
        serde_json::json!({"status": "failed", "sessions": {}, "mac": null, "ports": null, "outsidePrograms": null})
    );
    assert_eq!(
        serde_json::to_value(LoadStatus::Read).expect("serializes"),
        serde_json::json!("read")
    );
}

#[test]
fn the_payload_speaks_the_page_contract() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 1);
    mac.add(22, 20, "node", None, "/repo/.worktrees/a", 2);
    let read = sessions_sent(&mut mac, &[], &[20]);
    let sent = serde_json::to_value(&read).expect("serializes");
    assert_eq!(
        sent["sessions"],
        serde_json::json!({
            "20": {
                "memoryBytes": 3 * MIB,
                "cpuCores": null,
                "groups": [
                    {"tool": "node", "count": 1, "memoryBytes": 2 * MIB, "cpuCores": null},
                    {"tool": "agent", "count": 1, "memoryBytes": MIB, "cpuCores": null}
                ]
            }
        })
    );
    assert_eq!(
        sent["mac"],
        serde_json::json!({
            "memoryUsedBytes": 30 * 1024 * MIB,
            "memoryTotalBytes": 64 * 1024 * MIB,
            "pressure": "warning",
            "cpuCores": null,
            "coreCount": 18,
            "gpuPercent": 31,
            "loadAverage1": 34.31
        })
    );
}

/// macOS hands over a process's arguments and environment in one block. One function asks for it, and
/// only the reading of load names the trait it is asked through, without which nothing compiles.
#[test]
fn one_place_asks_for_a_programs_arguments() {
    let source = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut unread = vec![source.join("src"), source.join("crates")];
    let mut files = 0;
    let (mut asking, mut naming) = (vec![], vec![]);
    while let Some(path) = unread.pop() {
        if path.is_dir() {
            let entries = std::fs::read_dir(&path).expect("a source folder");
            unread.extend(entries.map(|entry| entry.expect("an entry").path()));
            continue;
        }
        if path.extension().is_none_or(|extension| extension != "rs") {
            continue;
        }
        files += 1;
        let text = std::fs::read_to_string(&path).expect("a source file");
        let name = path.strip_prefix(source).expect("below the source");
        let name = name.to_string_lossy().replace('\\', "/");
        if text.to_lowercase().contains(&["proc", "args"].concat()) {
            asking.push(name.clone());
        }
        if text.contains(&["Program", "Arguments"].concat())
            && !name.ends_with("tests.rs")
            && !name.contains("/tests/")
        {
            naming.push(name);
        }
    }
    assert!(files > 200, "only {files} files were read");
    let asks = "crates/machine-calls/src/macos/program_arguments.rs";
    assert_eq!(asking, [asks]);
    naming.retain(|name| !name.starts_with("crates/machine-calls/"));
    naming.sort_unstable();
    let reading = ["load.rs", "owner.rs"].map(|file| format!("crates/machine-facts/src/{file}"));
    assert_eq!(naming, reading);
}

/// The real kernel reads on this Mac.
#[cfg(target_os = "macos")]
mod on_this_mac {
    use std::os::unix::process::CommandExt;
    use std::process::{Child, Command, Stdio};

    use machine_calls::process_key::ProcessKey;
    use std::time::{Duration, Instant};

    use super::super::Asked;
    use super::super::attribute::SessionLoad;
    use super::super::offers::Offers;
    use super::super::stand_ins::read_of;
    use super::{MIB, PLANTED};
    use machine_calls::one_tree::OneTree;

    /// Children to kill with their trees, and the group of a shell that left a detached sleeper.
    struct Killed(Vec<Child>, ProcessKey);

    impl Drop for Killed {
        fn drop(&mut self) {
            for child in &mut self.0 {
                // The group `process_group(0)` made for this child.
                machine_calls::signal::kill_group(child);
                let _ = child.wait();
            }
            // The sleeper keeps the shell's group, and with it the group's number, alive.
            let _ = self.1.signal_group(machine_calls::signal::Signal::KILL);
        }
    }

    /// Which part of the stand-in tree a re-started copy of this test binary plays.
    const ROLE: &str = "ATLAS_LOAD_TEST_ROLE";
    const WORKTREE: &str = "ATLAS_LOAD_TEST_WORKTREE";
    const SCRATCH: &str = "ATLAS_LOAD_TEST_SCRATCH";
    const TEST_NAME: &str =
        "an_agent_tree_is_measured_and_no_argument_or_environment_value_is_read";

    /// This test binary started again to run only this test, as `program`, playing `role`. The
    /// planted text rides in an argument (a `--skip` filter that matches no test) and in the
    /// environment.
    fn stand_in(program: &std::path::Path, role: &str) -> Command {
        let (_, module) = module_path!().split_once("::").unwrap();
        let mut command = Command::new(program);
        command
            .args([
                "--exact",
                &format!("{module}::{TEST_NAME}"),
                "--test-threads=1",
            ])
            .args(["--skip", PLANTED])
            .env(ROLE, role)
            .env("SECRET_VALUE", PLANTED)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        command
    }

    /// The agent starts the child in worktree A; the child holds 200 MiB and starts a grandchild
    /// in a temporary folder. Each waits on the one it started, which sleeps out the minute; the
    /// test kills the group sooner.
    fn play(role: &str) {
        let program = std::env::current_exe().expect("this program");
        match role {
            "agent" => {
                let worktree = std::env::var_os(WORKTREE).expect("the worktree");
                let mut child = stand_in(&program, "child")
                    .current_dir(worktree)
                    .spawn()
                    .expect("the child starts");
                let _ = child.wait();
            }
            "child" => {
                let held = vec![1u8; 200 * 1024 * 1024];
                let scratch = std::env::var_os(SCRATCH).expect("the scratch folder");
                let mut grandchild = Command::new("/bin/sleep")
                    .arg("60")
                    .current_dir(scratch)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn()
                    .expect("the grandchild starts");
                let _ = grandchild.wait();
                assert_eq!(held.len(), 200 * 1024 * 1024);
            }
            other => panic!("no role {other}"),
        }
    }

    /// A stand-in agent: this test binary copied under the name `claude`, so the kernel names it
    /// as Claude Code; it needs no program this Mac may lack or have installed elsewhere. It
    /// starts a child in worktree A that holds 200 MiB, and that child starts a grandchild in a
    /// temporary folder; the planted text rides in arguments and environment.
    #[test]
    fn an_agent_tree_is_measured_and_no_argument_or_environment_value_is_read() {
        if let Ok(role) = std::env::var(ROLE) {
            play(&role);
            return;
        }
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-load");
        let worktree = base.join("repo/.worktrees/a");
        let scratch = base.join("scratch");
        std::fs::create_dir_all(&worktree).expect("worktree folder");
        std::fs::create_dir_all(&scratch).expect("scratch folder");
        let worktree = crate::verbatim::canonicalize(&worktree).expect("canonical worktree");
        let scratch = crate::verbatim::canonicalize(&scratch).expect("canonical scratch");
        let agent = base.join("claude");
        std::fs::copy(std::env::current_exe().expect("this program"), &agent)
            .expect("stand-in agent");

        let spawned = stand_in(&agent, "agent")
            .process_group(0)
            .env(WORKTREE, &worktree)
            .env(SCRATCH, &scratch)
            .current_dir(&base)
            .spawn()
            .expect("the stand-in starts");
        // Started and left by a shell that ends, so its parent is launchd and no agent is above
        // it, even while this test runs under one.
        let mut shell = Command::new("/bin/sh")
            .args(["-c", "/bin/sleep 60 >/dev/null 2>&1 &"])
            .current_dir(&worktree)
            .process_group(0)
            .spawn()
            .expect("an unrelated process");
        let unrelated = ProcessKey::of_child(&shell).expect("the shell's start");
        shell.wait().expect("the shell ends");
        let session = spawned.id();
        let _guard = Killed(vec![spawned], unrelated);

        let worktrees = vec![(worktree, "a".to_string())];
        let deadline = Instant::now() + Duration::from_secs(30);
        let read = loop {
            let read = read_of(
                OneTree {
                    root: session,
                    keeps_beside: |process| process.name == "sleep",
                },
                Asked::new(&worktrees, &[], &[session]),
                &mut Offers::default(),
            )
            .expect("this Mac");
            let enough = read
                .sessions
                .get(&session)
                .is_some_and(|load| load.memory_bytes >= 150 * MIB && processes(load) >= 3);
            if enough || Instant::now() > deadline {
                break read;
            }
            std::thread::sleep(Duration::from_millis(200));
        };
        let load = read.sessions.get(&session).expect("the session has load");
        assert!(
            load.memory_bytes >= 150 * MIB,
            "{} bytes",
            load.memory_bytes
        );
        // The agent, the child and the grandchild; the unrelated sleeper has no agent above it.
        assert_eq!(processes(load), 3);
        let mac = read.mac.as_ref().expect("the Mac's numbers");
        assert!(mac.memory_total_bytes > 0 && mac.core_count > 0);
        // A Mac running this test has work in its run queue.
        assert!(mac.load_average_1.is_some_and(|load| load > 0.0));
        println!(
            "mac: used {} MiB of {} MiB, {:?}, {} cores, GPU {:?}%, load {:?}",
            mac.memory_used_bytes / MIB,
            mac.memory_total_bytes / MIB,
            mac.pressure,
            mac.core_count,
            mac.gpu_percent,
            mac.load_average_1
        );
        let sent = serde_json::to_string(&read).expect("serializes");
        assert!(!sent.contains(PLANTED));
        assert!(!sent.contains(&*base.to_string_lossy()));
    }

    fn processes(load: &SessionLoad) -> u32 {
        load.groups.iter().map(|group| group.count).sum()
    }
}

/// Pids past the first `MAX_SESSION_PIDS` of one ask are dropped.
#[test]
fn an_ask_past_the_session_cap_answers_only_the_first_pids() {
    let mut mac = FakeMac::with_cpu();
    let sent: Vec<u32> = (1000..).take(MAX_SESSION_PIDS + 1).collect();
    for pid in &sent {
        mac.add(*pid, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 1);
    }
    let read = sessions_sent(&mut mac, &[], &sent);
    assert_eq!(read.sessions.len(), MAX_SESSION_PIDS);
    assert!(!read.sessions.contains_key(sent.last().expect("a pid")));
}

/// One reading is joined with each ask: other sessions and another repository are answered from it,
/// each with its own, and with the rate the reading has.
#[test]
fn another_ask_of_the_same_reading_gets_its_own_sessions_and_the_same_rate() {
    let mut mac = FakeMac::with_cpu();
    agent_tree(&mut mac);
    mac.add(30, 1, "codex", Some(AgentTool::Codex), "/other", 200);
    let mut offers = Offers::default();
    let start = Instant::now();
    let of_a = Asked::new(&[], &[], &[AGENT]);
    let (_, first) = sample(&mut mac, of_a, None, &mut offers, start).expect("first");
    mac.usage.get_mut(&30).expect("its usage").cpu_ns += 2_500_000_000;
    let later = start + Duration::from_secs(5);
    let (_, second) = sample(&mut mac, of_a, Some(&first), &mut offers, later).expect("second");
    let of_b = Asked {
        root: Path::new("/other"),
        ..Asked::new(&[], &[], &[30])
    };
    let read = joined(&second.load, of_b, &mut offers, later);
    let pids: Vec<u32> = read.sessions.keys().copied().collect();
    assert_eq!(pids, [30]);
    assert_eq!(
        read.sessions[&30].cpu_cores,
        Some(0.5),
        "the first figure of another repository had no rate"
    );
}

/// A dev server under a session the page sent: agent 20 > zsh 21 > node 22 on port 5173.
fn dev_server() -> FakeMac {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(21, 20, "zsh", None, "/repo", 1);
    mac.add(22, 21, "node", None, "/repo", 200);
    mac.ports.insert(22, vec![5173]);
    mac
}

fn offered(mac: &mut FakeMac, root: &str, offers: &mut Offers, now: Instant) -> u64 {
    let worktrees = worktrees();
    let asked = Asked {
        root: Path::new(root),
        ..Asked::new(&worktrees, &[], &[20])
    };
    let read = sample(mac, asked, None, offers, now).expect("a sample").0;
    let ports = read.ports.expect("the ports");
    let [row] = ports.as_slice() else {
        panic!("one row, not {}", ports.len())
    };
    row.stop.expect("a server that may be stopped").id
}

/// The question was drawn from the first sample. Three samples later the port is held by another
/// server, in the same row: the first number still names the first process.
#[test]
fn a_yes_three_samples_later_names_the_process_its_question_named() {
    let mut mac = dev_server();
    let mut offers = Offers::default();
    let start = Instant::now();
    let mut ask = |mac: &mut FakeMac, sample: u32| {
        let at = start + Duration::from_secs(5) * sample;
        offered(mac, "/repo", &mut offers, at)
    };
    let asked_about = ask(&mut mac, 0);
    assert_eq!(ask(&mut mac, 1), asked_about);
    mac.end(22);
    mac.add(23, 21, "node", None, "/repo", 90);
    mac.ports.insert(23, vec![5173]);
    let of_the_next_server = ask(&mut mac, 2);
    assert_ne!(of_the_next_server, asked_about);
    assert_eq!(ask(&mut mac, 3), of_the_next_server);

    let now = start + Duration::from_secs(16);
    let named = |id| Some(offers.find(Path::new("/repo"), id, now)?.pid);
    assert_eq!(named(asked_about), Some(22));
    assert_eq!(named(of_the_next_server), Some(23));
}

/// Two boards may show one server; a stop pressed in one is never found for the other.
#[test]
fn an_offer_made_for_one_repository_is_never_found_for_another() {
    let mut mac = dev_server();
    let mut offers = Offers::default();
    let now = Instant::now();
    let of_a = offered(&mut mac, "/repo", &mut offers, now);
    let of_b = offered(&mut mac, "/other", &mut offers, now);
    let is_found = |root: &str, id| offers.find(Path::new(root), id, now).is_some();
    assert!(is_found("/repo", of_a) && is_found("/other", of_b));
    assert!(!is_found("/other", of_a) && !is_found("/repo", of_b));
}

/// Acceptance criterion 4, in Rust: on a counted clock, a step's figure counts only the programs
/// the step started. The agent program spinning at a full core and a dev server busy since before
/// the step never count; a 0.2-core child does; asleep it gives 0; killed it is gone.
mod step_cpu {
    use std::collections::HashMap;
    use std::time::{Duration, Instant};

    use super::super::Asked;
    use super::super::fake_mac::{EPOCH_SECONDS, FakeMac, Sample, sample};
    use super::super::offers::Offers;
    use super::worktrees;
    use machine_facts::AgentTool;

    const AGENT: u32 = 20;
    const DEV_SERVER: u32 = 21;
    const CHILD: u32 = 22;
    const GAP: Duration = Duration::from_secs(5);
    const SECOND_NS: u64 = 1_000_000_000;
    /// The step's record: ten seconds after the dev server started.
    const STEP_MS: i64 = (EPOCH_SECONDS - 90) * 1000;

    struct Clock {
        mac: FakeMac,
        start: Instant,
        samples: u32,
        previous: Option<Sample>,
    }

    impl Clock {
        fn new() -> Self {
            let mut mac = FakeMac::with_cpu();
            mac.add(
                AGENT,
                1,
                "2.1.330",
                Some(AgentTool::ClaudeCode),
                "/repo",
                300,
            );
            mac.add(DEV_SERVER, AGENT, "node", None, "/repo", 100);
            Self {
                mac,
                start: Instant::now(),
                samples: 0,
                previous: None,
            }
        }

        fn start_child(&mut self, pid: u32, started_at: i64) {
            self.mac.add(pid, AGENT, "cargo", None, "/repo", 50);
            if let Some(fact) = self.mac.processes.iter_mut().find(|fact| fact.pid == pid) {
                fact.started_at = Some(started_at);
            }
        }

        fn kill(&mut self, pid: u32) {
            self.mac.processes.retain(|fact| fact.pid != pid);
            self.mac.usage.remove(&pid);
        }

        #[expect(
            clippy::option_option,
            reason = "the outer None is not asked or not read, the inner None is asked and empty"
        )]
        /// Five seconds pass with each process using `cores` of its own, then one sample.
        fn tick(&mut self, cores: &[(u32, f64)]) -> Option<Option<f64>> {
            for (pid, used) in cores {
                if let Some(usage) = self.mac.usage.get_mut(pid) {
                    #[expect(
                        clippy::cast_possible_truncation,
                        clippy::cast_sign_loss,
                        reason = "a test's cores over five seconds are few and not negative"
                    )]
                    let used_ns = (used * 5.0 * answer_format::number::nearest(SECOND_NS)) as u64;
                    usage.cpu_ns += used_ns;
                }
            }
            let at = self.start + GAP * self.samples;
            self.samples += 1;
            let starts: HashMap<u32, i64> = [(AGENT, STEP_MS)].into();
            let (read, taken) = sample(
                &mut self.mac,
                Asked {
                    home: None,
                    worktrees: &worktrees(),
                    root: std::path::Path::new("/repo"),
                    acp_pids: &[],
                    session_pids: &[AGENT],
                    step_starts_ms: Some(&starts),
                },
                self.previous.as_ref(),
                &mut Offers::default(),
                at,
            )
            .expect("a sample");
            self.previous = Some(taken);
            read.sessions
                .get(&AGENT)
                .map(|load| load.step_cpu_cores.expect("asked"))
        }
    }

    #[test]
    fn a_spinning_agent_and_an_older_dev_server_never_count() {
        let mut clock = Clock::new();
        let busy = [(AGENT, 1.0), (DEV_SERVER, 1.0)];
        assert_eq!(
            clock.tick(&busy),
            Some(None),
            "the first sample has no rate"
        );
        // Ten minutes of a hung agent: its own CPU and the dev server's, nothing of the step's.
        for _ in 0..120 {
            assert_eq!(clock.tick(&busy), Some(Some(0.0)));
        }
    }

    #[test]
    fn a_child_of_the_step_counts_until_it_sleeps_and_is_gone_once_killed() {
        let mut clock = Clock::new();
        clock.start_child(CHILD, STEP_MS / 1000 + 1);
        let working = [(AGENT, 1.0), (DEV_SERVER, 1.0), (CHILD, 0.2)];
        clock.tick(&working);
        // A 25-minute step whose child keeps using 0.2 core.
        for _ in 0..300 {
            assert_eq!(clock.tick(&working), Some(Some(0.2)));
        }
        assert_eq!(
            clock.tick(&[(AGENT, 1.0), (CHILD, 0.0)]),
            Some(Some(0.0)),
            "asleep"
        );
        clock.kill(CHILD);
        assert_eq!(clock.tick(&[(AGENT, 1.0)]), Some(Some(0.0)), "killed: gone");
    }

    #[test]
    fn a_program_counts_from_two_seconds_before_the_step() {
        let mut clock = Clock::new();
        // Started 1 s before the record: counts. Started 4 s before: an older program.
        clock.start_child(CHILD, STEP_MS / 1000 - 1);
        clock.start_child(CHILD + 1, STEP_MS / 1000 - 4);
        clock.tick(&[]);
        let figure = clock.tick(&[(CHILD, 0.5), (CHILD + 1, 0.7)]);
        assert_eq!(figure, Some(Some(0.5)));
    }

    #[test]
    fn a_session_without_a_step_reads_null_and_no_step_starts_leave_it_out() {
        let mut clock = Clock::new();
        clock.tick(&[]);
        let starts: HashMap<u32, i64> = HashMap::new();
        let (read, _) = sample(
            &mut clock.mac,
            Asked {
                home: None,
                worktrees: &worktrees(),
                root: std::path::Path::new("/repo"),
                acp_pids: &[],
                session_pids: &[AGENT],
                step_starts_ms: Some(&starts),
            },
            clock.previous.as_ref(),
            &mut Offers::default(),
            clock.start + GAP,
        )
        .expect("a sample");
        let sent = serde_json::to_value(&read).expect("serializes");
        assert_eq!(
            sent["sessions"]["20"]["stepCpuCores"],
            serde_json::Value::Null
        );
        assert!(
            sent["sessions"]["20"]
                .as_object()
                .expect("a session")
                .contains_key("stepCpuCores")
        );
        let (read, _) = sample(
            &mut clock.mac,
            Asked::new(&worktrees(), &[], &[AGENT]),
            None,
            &mut Offers::default(),
            clock.start,
        )
        .expect("a sample");
        let sent = serde_json::to_value(&read).expect("serializes");
        assert!(
            !sent["sessions"]["20"]
                .as_object()
                .expect("a session")
                .contains_key("stepCpuCores")
        );
    }
}

#[test]
fn load_on_a_system_without_a_source_answers_unknown_no_source() {
    assert_eq!(
        serde_json::to_value(LoadAnswer::NoSource).expect("serializes"),
        serde_json::json!({ "kind": "unknown", "why": "no-source" })
    );
    assert_eq!(
        serde_json::to_value(LoadAnswer::Read(Box::new(LoadRead::failed()))).expect("serializes")["status"],
        serde_json::json!("failed")
    );
    #[cfg(not(target_os = "macos"))]
    assert_eq!(super::source_reading(), atlas_contract::Reading::NO_SOURCE);
}
