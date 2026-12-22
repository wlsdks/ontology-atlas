use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use super::attribute::ToolGroup;
use super::source::{CpuTicks, LoadAverages, LoadSource, MacMemory, Pressure, Usage};
use super::{
    Asked, LoadAnswer, LoadRead, LoadStatus, MAX_SESSION_PIDS, SAMPLE_GAP, Sample, Sampler, sample,
};
use crate::work_status::agent_processes::{AgentTool, ProcessFacts};

const PLANTED: &str = "ATLAS_PLANTED_7f3c";
const MIB: u64 = 1024 * 1024;
const EPOCH_SECONDS: i64 = 1_700_000_000;

/// A machine described by hand, counting each read the sample makes.
#[derive(Default)]
struct FakeMac {
    processes: Vec<ProcessFacts>,
    usage: HashMap<u32, Usage>,
    folders: HashMap<u32, PathBuf>,
    gpu: Option<u8>,
    refuse_listing: bool,
    refuse_memory: bool,
    cpu_ticks: Option<CpuTicks>,
    load_averages: Option<LoadAverages>,
    listings: usize,
    usage_reads: usize,
    folder_reads: usize,
    mac_reads: usize,
    load_average_reads: usize,
}

impl LoadSource for FakeMac {
    fn processes(&mut self) -> Option<Vec<ProcessFacts>> {
        self.listings += 1;
        (!self.refuse_listing).then(|| self.processes.clone())
    }
    fn usage(&mut self, pid: u32) -> Option<Usage> {
        self.usage_reads += 1;
        self.usage.get(&pid).copied()
    }
    fn working_folder(&mut self, pid: u32) -> Option<PathBuf> {
        self.folder_reads += 1;
        self.folders.get(&pid).cloned()
    }
    fn memory(&mut self) -> Option<MacMemory> {
        self.mac_reads += 1;
        (!self.refuse_memory).then_some(MacMemory {
            used_bytes: 30 * 1024 * MIB,
            total_bytes: 64 * 1024 * MIB,
            pressure: Some(Pressure::Warning),
        })
    }
    fn cpu(&mut self) -> Option<CpuTicks> {
        self.mac_reads += 1;
        self.cpu_ticks
    }
    fn gpu_percent(&mut self) -> Option<u8> {
        self.mac_reads += 1;
        self.gpu
    }
    fn load_averages(&mut self) -> Option<LoadAverages> {
        self.load_average_reads += 1;
        self.load_averages
    }
}

impl FakeMac {
    fn with_cpu() -> Self {
        Self {
            cpu_ticks: Some(CpuTicks {
                busy: [100, 50, 0],
                idle: 850,
                core_count: 18,
            }),
            gpu: Some(31),
            load_averages: Some(LoadAverages {
                one_minute: 34.314,
                five_minutes: 30.006,
            }),
            ..Self::default()
        }
    }

    /// A process of this user: its parent, kernel name, agent tool, folder, memory and CPU time.
    fn add(
        &mut self,
        pid: u32,
        parent: u32,
        name: &str,
        tool: Option<AgentTool>,
        folder: &str,
        memory_mib: u64,
    ) {
        self.processes.push(ProcessFacts {
            pid,
            parent,
            started_at: Some(EPOCH_SECONDS - 100),
            tool,
            folder: None,
            name: name.to_string(),
        });
        self.folders.insert(pid, PathBuf::from(folder));
        self.usage.insert(
            pid,
            Usage {
                memory_bytes: memory_mib * MIB,
                cpu_ns: 1_000_000_000,
            },
        );
    }
}

fn worktrees() -> Vec<(PathBuf, String)> {
    vec![
        (PathBuf::from("/repo"), "main".to_string()),
        (PathBuf::from("/repo/.worktrees/a"), "a".to_string()),
    ]
}

fn first_sample(mac: &mut FakeMac) -> (LoadRead, Sample) {
    sample(
        mac,
        &worktrees(),
        Asked::new(&[], &[]),
        None,
        Instant::now(),
        EPOCH_SECONDS,
    )
    .expect("a sample")
}

/// An agent started outside every worktree; its child works in worktree A with 200 MiB, and the
/// child's own child works in a temporary folder.
fn agent_tree(mac: &mut FakeMac) {
    mac.add(
        10,
        1,
        "2.1.330",
        Some(AgentTool::ClaudeCode),
        "/Users/me/elsewhere",
        300,
    );
    mac.add(11, 10, "node", None, "/repo/.worktrees/a/web", 200);
    mac.add(12, 11, "python3", None, "/tmp/scratch", 5);
}

#[test]
fn a_child_and_its_child_count_for_the_worktree_and_an_unrelated_process_for_none() {
    let mut mac = FakeMac::with_cpu();
    agent_tree(&mut mac);
    mac.add(99, 1, "sleep", None, "/repo/.worktrees/a", 50);
    let (read, _) = first_sample(&mut mac);
    let a = read.worktrees.get("a").expect("worktree a has load");
    assert!(a.memory_bytes >= 150 * MIB);
    assert_eq!(a.memory_bytes, 205 * MIB);
    let tools: Vec<(ToolGroup, u32)> = a
        .groups
        .iter()
        .map(|group| (group.tool, group.count))
        .collect();
    assert_eq!(tools, [(ToolGroup::Node, 1), (ToolGroup::Python, 1)]);
    // The agent itself was started outside every worktree, so it is named nowhere in A.
    assert_eq!(a.agents_elsewhere, []);
    assert!(!read.worktrees.contains_key("main"));
    assert_eq!(
        read.outside
            .iter()
            .map(|group| (group.tool, group.memory_bytes))
            .collect::<Vec<_>>(),
        [(ToolGroup::Agent, 300 * MIB)]
    );
    // The first sample has no rate to give.
    assert_eq!(a.cpu_cores, None);
    assert_eq!(read.mac.as_ref().and_then(|mac| mac.cpu_cores), None);
}

#[test]
fn an_agent_counted_in_another_worktree_is_named_by_the_pid_the_page_holds() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 300);
    // A `claude` the session runs for a moment: its command still counts toward pid 20.
    mac.add(21, 20, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 40);
    mac.add(22, 21, "cargo", None, "/repo/.worktrees/a", 80);
    let (read, _) = first_sample(&mut mac);
    let a = read.worktrees.get("a").expect("worktree a");
    let elsewhere: Vec<(u32, &str)> = a
        .agents_elsewhere
        .iter()
        .map(|agent| (agent.pid, agent.worktree_id.as_str()))
        .collect();
    assert_eq!(elsewhere, [(20, "main")]);
    assert_eq!(
        read.worktrees.get("main").map(|main| main.memory_bytes),
        Some(340 * MIB)
    );
}

/// Under an Atlas agent session the adapter runs Codex; the page shows that session by its own
/// pid, so Codex's pid must never be sent as the agent counted elsewhere.
#[test]
fn an_agent_under_an_atlas_session_is_never_named_elsewhere() {
    let mut mac = FakeMac::with_cpu();
    mac.add(5, 1, "ontology-atlas", None, "/Applications", 100);
    mac.add(6, 5, "node", None, "/repo", 50);
    mac.add(7, 6, "codex", Some(AgentTool::Codex), "/repo", 40);
    mac.add(8, 7, "cargo", None, "/repo/.worktrees/a", 80);
    let mut elsewhere = |acp_pids: &[u32]| {
        let (read, _) = sample(
            &mut mac,
            &worktrees(),
            Asked::new(acp_pids, &[]),
            None,
            Instant::now(),
            EPOCH_SECONDS,
        )
        .expect("a sample");
        let a = read.worktrees.get("a").cloned().expect("worktree a");
        a.agents_elsewhere
            .iter()
            .map(|agent| agent.pid)
            .collect::<Vec<u32>>()
    };
    assert_eq!(elsewhere(&[]), [7]);
    assert_eq!(elsewhere(&[6]), Vec::<u32>::new());
}

fn sessions_sent(mac: &mut FakeMac, acp_pids: &[u32], sent: &[u32]) -> LoadRead {
    sample(
        mac,
        &worktrees(),
        Asked::new(acp_pids, sent),
        None,
        Instant::now(),
        EPOCH_SECONDS,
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
    // The shared folder keeps its own total; neither session's figure is a share of it.
    assert_eq!(both.worktrees["main"].memory_bytes, 600 * MIB);
    assert!(sessions_sent(&mut mac, &[], &[]).sessions.is_empty());
}

/// An Atlas agent session runs Codex through its adapter: the whole tree is that session's, and
/// Codex's own pid has no figure even when sent.
#[test]
fn an_atlas_session_owns_its_tree_and_an_agent_inside_it_has_no_figure() {
    let mut mac = FakeMac::with_cpu();
    mac.add(5, 1, "ontology-atlas", None, "/Applications", 100);
    mac.add(6, 5, "node", None, "/repo", 50);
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

/// An ask inside `SAMPLE_GAP` reads nothing again and keeps only the sessions it sent itself.
#[test]
fn an_answer_from_the_last_sample_keeps_only_the_pids_sent_now() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(30, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 200);
    let mut sampler = Sampler::default();
    let at = Instant::now();
    let pids = |read: Option<LoadRead>| -> Vec<u32> {
        read.expect("an answer").sessions.keys().copied().collect()
    };
    let first = sampler.answer(
        &mut mac,
        &worktrees(),
        Asked::new(&[], &[20, 30]),
        at,
        EPOCH_SECONDS,
    );
    assert_eq!(pids(first), [20, 30]);
    let soon = at + SAMPLE_GAP / 2;
    let again = sampler.answer(
        &mut mac,
        &worktrees(),
        Asked::new(&[], &[30]),
        soon,
        EPOCH_SECONDS,
    );
    assert_eq!(pids(again), [30]);
    let none = sampler.answer(
        &mut mac,
        &worktrees(),
        Asked::new(&[], &[]),
        soon,
        EPOCH_SECONDS,
    );
    assert!(pids(none).is_empty());
    assert_eq!(mac.listings, 1);
}

/// Pids past the first `MAX_SESSION_PIDS` of one ask are dropped before the sample.
#[test]
fn an_ask_past_the_session_cap_answers_only_the_first_pids() {
    let mut mac = FakeMac::with_cpu();
    let first = 1000;
    let mut sent = Vec::new();
    for pid in first..=(first + MAX_SESSION_PIDS as u32) {
        mac.add(pid, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 1);
        sent.push(pid);
    }
    let read = Sampler::default()
        .answer(
            &mut mac,
            &worktrees(),
            Asked::new(&[], &sent),
            Instant::now(),
            EPOCH_SECONDS,
        )
        .expect("an answer");
    assert_eq!(read.sessions.len(), MAX_SESSION_PIDS);
    assert!(!read.sessions.contains_key(sent.last().expect("a pid")));
}

#[test]
fn program_names_fall_in_a_closed_list_and_a_gradle_daemon_is_placed_by_its_folder() {
    let mut mac = FakeMac::with_cpu();
    mac.add(
        30,
        1,
        "codex",
        Some(AgentTool::Codex),
        "/repo/.worktrees/a",
        10,
    );
    mac.add(31, 30, PLANTED, None, "/repo/.worktrees/a", 10);
    mac.add(32, 30, "clang", None, "/repo/.worktrees/a", 10);
    // Idle daemon in Gradle's own folder; a building daemon and its worker in worktree A.
    mac.add(40, 1, "java", None, "/Users/me/.gradle/daemon/9.2.1", 400);
    mac.add(41, 1, "java", None, "/repo/.worktrees/a", 500);
    mac.add(42, 41, "java", None, "/repo/.worktrees/a", 60);
    mac.add(43, 1, "java", None, "/Users/me/tools", 70);
    let (read, _) = first_sample(&mut mac);
    let a = read.worktrees.get("a").expect("worktree a");
    let tools: Vec<(ToolGroup, u32)> = a
        .groups
        .iter()
        .map(|group| (group.tool, group.count))
        .collect();
    assert_eq!(
        tools,
        [
            (ToolGroup::Java, 2),
            (ToolGroup::Agent, 1),
            (ToolGroup::Xcode, 1),
            (ToolGroup::Other, 1)
        ]
    );
    let outside: Vec<ToolGroup> = read.outside.iter().map(|group| group.tool).collect();
    assert_eq!(outside, [ToolGroup::GradleDaemon, ToolGroup::Java]);
    let sent = serde_json::to_string(&read).expect("serializes");
    assert!(!sent.contains(PLANTED) && !sent.contains("/repo") && !sent.contains(".gradle"));
}

#[test]
fn one_sample_makes_one_listing_one_load_average_read_and_one_usage_read_per_agent_process() {
    for others in [10, 600] {
        let mut mac = FakeMac::with_cpu();
        agent_tree(&mut mac);
        for pid in 0..others {
            mac.add(1_000 + pid, 1, "Safari", None, "/", 10);
        }
        let _ = first_sample(&mut mac);
        assert_eq!(mac.listings, 1, "{others} others");
        assert_eq!(mac.usage_reads, 3, "{others} others");
        assert_eq!(mac.folder_reads, 3, "{others} others");
        assert_eq!(mac.mac_reads, 3, "{others} others");
        assert_eq!(mac.load_average_reads, 1, "{others} others");
    }
}

#[test]
fn the_load_averages_ride_the_sample_rounded_and_a_refused_one_leaves_the_rest() {
    let mut mac = FakeMac::with_cpu();
    agent_tree(&mut mac);
    let (read, _) = first_sample(&mut mac);
    let numbers = read.mac.expect("the Mac's numbers");
    assert_eq!(numbers.load_average_1, Some(34.31));
    assert_eq!(numbers.load_average_5, Some(30.01));

    mac.load_averages = None;
    let (read, _) = first_sample(&mut mac);
    assert_eq!(read.status, LoadStatus::Read);
    let numbers = read.mac.expect("the Mac's numbers without a load average");
    assert_eq!(
        (numbers.load_average_1, numbers.load_average_5),
        (None, None)
    );
    assert_eq!(numbers.core_count, 18);
    assert!(read.worktrees.contains_key("a"));
}

#[test]
fn the_second_sample_gives_cores_and_a_rate_after_a_pause_is_withheld() {
    let mut mac = FakeMac::with_cpu();
    agent_tree(&mut mac);
    let start = Instant::now();
    let (_, first) = sample(
        &mut mac,
        &worktrees(),
        Asked::new(&[], &[]),
        None,
        start,
        EPOCH_SECONDS,
    )
    .expect("first");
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
        &worktrees(),
        Asked::new(&[], &[]),
        Some(&first),
        later,
        EPOCH_SECONDS + 5,
    )
    .expect("second");
    let a = read.worktrees.get("a").expect("worktree a");
    assert_eq!(a.cpu_cores, Some(0.4));
    assert_eq!(read.mac.as_ref().and_then(|mac| mac.cpu_cores), Some(6.0));

    let paused = start + Duration::from_secs(60);
    let (read, _) = sample(
        &mut mac,
        &worktrees(),
        Asked::new(&[], &[]),
        Some(&first),
        paused,
        EPOCH_SECONDS + 60,
    )
    .expect("third");
    assert_eq!(read.worktrees.get("a").and_then(|a| a.cpu_cores), None);
}

#[test]
fn a_counter_that_wrapped_still_gives_the_cores_used() {
    let earlier = CpuTicks {
        busy: [u32::MAX - 99, 0, 0],
        idle: u32::MAX - 99,
        core_count: 10,
    };
    let now = CpuTicks {
        busy: [100, 0, 0],
        idle: 100,
        core_count: 10,
    };
    assert_eq!(now.cores_since(&earlier), Some(5.0));
}

#[test]
fn no_gpu_figure_leaves_the_rest_and_a_failed_read_fails_the_sample_only() {
    let mut mac = FakeMac::with_cpu();
    mac.gpu = None;
    agent_tree(&mut mac);
    let (read, _) = first_sample(&mut mac);
    let numbers = read.mac.expect("the Mac's numbers");
    assert_eq!(numbers.gpu_percent, None);
    assert_eq!(numbers.pressure, Pressure::Warning);
    assert_eq!(numbers.core_count, 18);
    assert!(read.worktrees.contains_key("a"));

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
                &worktrees(),
                Asked::new(&[], &[]),
                None,
                Instant::now(),
                EPOCH_SECONDS
            )
            .is_err()
        );
    }
    let failed = serde_json::to_value(LoadRead::failed()).expect("serializes");
    assert_eq!(
        failed,
        serde_json::json!({"status": "failed", "worktrees": {}, "outside": [], "sessions": {}, "mac": null, "ports": null, "outsidePrograms": null})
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
        sent["worktrees"]["a"],
        serde_json::json!({
            "memoryBytes": 2 * MIB,
            "cpuCores": null,
            "groups": [{"tool": "node", "count": 1, "memoryBytes": 2 * MIB, "cpuCores": null}],
            "agentsElsewhere": [{"pid": 20, "worktreeId": "main"}]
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
            "loadAverage1": 34.31,
            "loadAverage5": 30.01
        })
    );
}

/// The real kernel reads on this Mac.
#[cfg(target_os = "macos")]
mod on_this_mac {
    use std::os::unix::process::CommandExt;
    use std::process::{Child, Command, Stdio};

    use crate::child_process::process_key::ProcessKey;
    use std::time::{Duration, Instant};

    use super::super::source::MacSource;
    use super::super::{Asked, holds_a_sample, load_read, sample, set_reading};
    use super::{MIB, PLANTED};

    /// Children to kill with their trees, and the group of a shell that left a detached sleeper.
    struct Killed(Vec<Child>, ProcessKey);

    impl Drop for Killed {
        fn drop(&mut self) {
            for child in &mut self.0 {
                // The group `process_group(0)` made for this child, named by its pid.
                let _ = crate::child_process::signal::signal_group(
                    child.id(),
                    crate::child_process::signal::Signal::KILL,
                );
                let _ = child.wait();
            }
            // The sleeper keeps the shell's group, and with it the group's number, alive.
            let _ = self
                .1
                .signal_group(crate::child_process::signal::Signal::KILL);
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
        let _guard = Killed(vec![spawned], unrelated);

        let worktrees = vec![(worktree, "a".to_string())];
        let deadline = Instant::now() + Duration::from_secs(30);
        let read = loop {
            let (read, _) = sample(
                &mut MacSource,
                &worktrees,
                Asked::new(&[], &[]),
                None,
                Instant::now(),
                0,
            )
            .expect("a sample");
            let enough = read.worktrees.get("a").is_some_and(|a| {
                a.memory_bytes >= 150 * MIB
                    && a.groups.iter().map(|group| group.count).sum::<u32>() >= 2
            });
            if enough || Instant::now() > deadline {
                break read;
            }
            std::thread::sleep(Duration::from_millis(200));
        };
        let a = read.worktrees.get("a").expect("worktree a has load");
        assert!(a.memory_bytes >= 150 * MIB, "{} bytes", a.memory_bytes);
        // The child and the grandchild; the unrelated sleeper has no agent above it.
        assert_eq!(a.groups.iter().map(|group| group.count).sum::<u32>(), 2);
        let mac = read.mac.as_ref().expect("the Mac's numbers");
        assert!(mac.memory_total_bytes > 0 && mac.core_count > 0);
        // A Mac running this test has work in its run queue, so both averages are read and above 0.
        assert!(mac.load_average_1.is_some_and(|load| load > 0.0));
        assert!(mac.load_average_5.is_some_and(|load| load > 0.0));
        println!(
            "mac: used {} MiB of {} MiB, {:?}, {} cores, GPU {:?}%, load {:?} / {:?}",
            mac.memory_used_bytes / MIB,
            mac.memory_total_bytes / MIB,
            mac.pressure,
            mac.core_count,
            mac.gpu_percent,
            mac.load_average_1,
            mac.load_average_5
        );
        let sent = serde_json::to_string(&read).expect("serializes");
        assert!(!sent.contains(PLANTED));
        assert!(!sent.contains(&*base.to_string_lossy()));
    }

    #[test]
    fn switched_off_load_holds_no_sample_and_answers_nothing() {
        set_reading(true);
        assert!(load_read(&[], Asked::new(&[], &[])).is_some());
        assert!(holds_a_sample());
        set_reading(false);
        assert!(!holds_a_sample());
        assert!(load_read(&[], Asked::new(&[], &[])).is_none());
        assert!(!holds_a_sample());
        set_reading(true);
    }
}

/// Acceptance criterion 4, in Rust: on a counted clock, a step's figure counts only the programs
/// the step started. The agent program spinning at a full core and a dev server busy since before
/// the step never count; a 0.2-core child does; asleep it gives 0; killed it is gone.
mod step_cpu {
    use std::collections::HashMap;
    use std::time::{Duration, Instant};

    use super::super::{Asked, Sample, sample};
    use super::{EPOCH_SECONDS, FakeMac, worktrees};
    use crate::work_status::agent_processes::AgentTool;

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
                    usage.cpu_ns += (used * 5.0 * SECOND_NS as f64) as u64;
                }
            }
            let at = self.start + GAP * self.samples;
            let epoch = EPOCH_SECONDS + 5 * i64::from(self.samples);
            self.samples += 1;
            let starts: HashMap<u32, i64> = [(AGENT, STEP_MS)].into();
            let (read, taken) = sample(
                &mut self.mac,
                &worktrees(),
                Asked {
                    root: std::path::Path::new("/repo"),
                    acp_pids: &[],
                    session_pids: &[AGENT],
                    step_starts_ms: Some(&starts),
                },
                self.previous.as_ref(),
                at,
                epoch,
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
        assert_eq!(clock.mac.listings, 121, "one listing per sample, counted");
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
            &worktrees(),
            Asked {
                root: std::path::Path::new("/repo"),
                acp_pids: &[],
                session_pids: &[AGENT],
                step_starts_ms: Some(&starts),
            },
            clock.previous.as_ref(),
            clock.start + GAP,
            EPOCH_SECONDS + 5,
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
            &worktrees(),
            Asked::new(&[], &[AGENT]),
            None,
            clock.start,
            EPOCH_SECONDS,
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
    assert_eq!(
        super::load_read(&worktrees(), Asked::new(&[], &[])),
        Some(LoadAnswer::NoSource)
    );
}
