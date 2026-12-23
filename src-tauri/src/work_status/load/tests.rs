use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use super::attribute::ToolGroup;
use super::fake_mac::{EPOCH_SECONDS, FakeMac, MIB};
use super::offers::Offers;
use super::source::{CpuTicks, Pressure};
use super::{
    Asked, LoadAnswer, LoadRead, LoadStatus, MAX_SESSION_PIDS, SAMPLE_GAP, Sampler, sample,
};
use machine_calls::process_key::ProcessKey;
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
        &worktrees(),
        Asked::new(acp_pids, sent),
        None,
        &mut Offers::default(),
        Instant::now(),
        EPOCH_SECONDS,
    )
    .expect("a sample")
    .0
}

/// Two Claude Code sessions share the main checkout; each figure is its own tree, wherever its
/// commands work, and only a pid the page sent comes back.
fn switched_on() -> Sampler {
    let mut sampler = Sampler::default();
    sampler.switch(true);
    sampler
}

#[test]
fn until_the_switch_is_sent_and_while_it_is_off_the_source_is_not_called() {
    let mut mac = FakeMac::with_cpu();
    mac.before_listing = Some(Box::new(|_, _| {
        panic!("[R-FACT-7] load was read with its switch unread or off")
    }));
    let mut sampler = Sampler::default();
    let mut answers = |sampler: &mut Sampler| {
        let read = sampler.answer(&mut mac, &[], Asked::new(&[], &[]), Instant::now(), 0);
        read.is_some()
    };
    assert!(!answers(&mut sampler));
    sampler.switch(false);
    assert!(!answers(&mut sampler));
}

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

/// An ask inside `SAMPLE_GAP` reads nothing again while it asks for the same repository and
/// sessions; any other is never answered with a sample taken for the first.
#[test]
fn a_last_sample_answers_only_the_ask_it_was_taken_for() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(30, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 200);
    let mut sampler = switched_on();
    let at = Instant::now();
    let mut ask = |sampler: &mut Sampler, root: &str, sent: &[u32]| {
        let read = sampler
            .answer(
                &mut mac,
                &worktrees(),
                Asked {
                    root: Path::new(root),
                    ..Asked::new(&[], sent)
                },
                at + SAMPLE_GAP / 2,
                EPOCH_SECONDS,
            )
            .expect("an answer");
        let pids: Vec<u32> = read.sessions.keys().copied().collect();
        (pids, mac.listings)
    };
    assert_eq!(ask(&mut sampler, "/repo", &[20, 30]), (vec![20, 30], 1));
    assert_eq!(ask(&mut sampler, "/repo", &[30, 20]), (vec![20, 30], 1));
    assert_eq!(ask(&mut sampler, "/repo", &[30]), (vec![30], 2));
    assert!(sampler.previous.is_some());
    assert_eq!(ask(&mut sampler, "/other", &[30]), (vec![30], 3));
}

/// Pids past the first `MAX_SESSION_PIDS` of one ask are dropped before the sample.
#[test]
fn an_ask_past_the_session_cap_answers_only_the_first_pids() {
    let mut mac = FakeMac::with_cpu();
    let first = 1000;
    let mut sent = Vec::new();
    for pid in (first..).take(MAX_SESSION_PIDS + 1) {
        mac.add(pid, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 1);
        sent.push(pid);
    }
    let read = switched_on()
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
fn one_sample_makes_one_listing_one_load_average_read_and_one_read_of_each_kind_per_process() {
    for others in [10, 600] {
        let mut mac = FakeMac::with_cpu();
        agent_tree(&mut mac);
        for pid in 0..others {
            mac.add(1_000 + pid, 1, "Safari", None, "/", 10);
        }
        let _ = sessions_sent(&mut mac, &[], &[AGENT]);
        assert_eq!(mac.listings, 1, "{others} others");
        assert_eq!(mac.usage_reads, 3 + others as usize, "{others} others");
        assert_eq!(mac.port_reads, 3 + others as usize, "{others} others");
        assert_eq!(mac.executable_reads, others as usize, "{others} others");
        assert_eq!(mac.folder_reads, 0, "{others} others");
        assert_eq!(mac.mac_reads, 3, "{others} others");
        assert_eq!(mac.load_average_reads, 1, "{others} others");
    }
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
        &worktrees(),
        Asked::new(&[], &[AGENT]),
        None,
        &mut Offers::default(),
        start,
        EPOCH_SECONDS,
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
        &worktrees(),
        Asked::new(&[], &[AGENT]),
        Some(&first),
        &mut Offers::default(),
        later,
        EPOCH_SECONDS + 5,
    )
    .expect("second");
    assert_eq!(read.sessions[&AGENT].cpu_cores, Some(0.4));
    assert_eq!(read.mac.as_ref().and_then(|mac| mac.cpu_cores), Some(6.0));

    let paused = start + Duration::from_secs(60);
    let (read, _) = sample(
        &mut mac,
        &worktrees(),
        Asked::new(&[], &[AGENT]),
        Some(&first),
        &mut Offers::default(),
        paused,
        EPOCH_SECONDS + 60,
    )
    .expect("third");
    assert_eq!(read.sessions[&AGENT].cpu_cores, None);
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
                &worktrees(),
                Asked::new(&[], &[]),
                None,
                &mut Offers::default(),
                Instant::now(),
                EPOCH_SECONDS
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

/// A dev server under a session the page sent: agent 20 > zsh 21 > node 22 on port 5173.
fn dev_server(mac: &mut FakeMac) {
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(21, 20, "zsh", None, "/repo", 1);
    mac.add(22, 21, "node", None, "/repo", 200);
    mac.ports.insert(22, vec![5173]);
}

fn offer_in(read: Option<LoadRead>) -> u64 {
    let ports = read.and_then(|read| read.ports).expect("the ports");
    let [row] = ports.as_slice() else {
        panic!("one row, not {}", ports.len())
    };
    row.stop.expect("a server that may be stopped").id
}

/// The question was drawn from the first sample. Three samples later the port is held by another
/// server, in the same row: the first number still names the first process.
#[test]
fn a_yes_three_samples_later_names_the_process_its_question_named_or_none() {
    let mut mac = FakeMac::with_cpu();
    dev_server(&mut mac);
    let mut sampler = switched_on();
    let start = Instant::now();
    let ask = |sampler: &mut Sampler, mac: &mut FakeMac, sample: u32| {
        offer_in(sampler.answer(
            mac,
            &worktrees(),
            Asked::new(&[], &[20]),
            start + Duration::from_secs(5) * sample,
            EPOCH_SECONDS,
        ))
    };
    let asked_about = ask(&mut sampler, &mut mac, 0);
    assert_eq!(ask(&mut sampler, &mut mac, 1), asked_about);
    mac.end(22);
    mac.add(23, 21, "node", None, "/repo", 90);
    mac.ports.insert(23, vec![5173]);
    let of_the_next_server = ask(&mut sampler, &mut mac, 2);
    assert_ne!(of_the_next_server, asked_about);
    assert_eq!(ask(&mut sampler, &mut mac, 3), of_the_next_server);

    let now = start + Duration::from_secs(16);
    let named = |id| {
        let target = sampler.offers.find(Path::new("/repo"), id, now)?;
        Some(target.pid)
    };
    assert_eq!(named(asked_about), Some(22));
    assert_eq!(named(of_the_next_server), Some(23));
}

#[test]
fn another_repository_and_a_forgotten_sampler_drop_the_offers_and_give_no_number_twice() {
    let mut mac = FakeMac::with_cpu();
    dev_server(&mut mac);
    let mut sampler = switched_on();
    let now = Instant::now();
    let mut ask = |sampler: &mut Sampler, root: &str| {
        let asked = Asked {
            root: Path::new(root),
            ..Asked::new(&[], &[20])
        };
        offer_in(sampler.answer(&mut mac, &worktrees(), asked, now, EPOCH_SECONDS))
    };
    let first = ask(&mut sampler, "/repo");
    let second = ask(&mut sampler, "/other");
    assert!(
        sampler
            .offers
            .find(Path::new("/repo"), first, now)
            .is_none()
    );
    assert!(
        sampler
            .offers
            .find(Path::new("/repo"), second, now)
            .is_none()
    );
    assert!(
        sampler
            .offers
            .find(Path::new("/other"), second, now)
            .is_some()
    );
    sampler.forget();
    assert!(
        sampler
            .offers
            .find(Path::new("/other"), second, now)
            .is_none()
    );
    assert!(sampler.previous.is_none() && sampler.last.is_none());
    let third = ask(&mut sampler, "/other");
    assert!(first < second && second < third);
}

/// The page says "on" each time it is shown; a question it drew before stays good.
#[test]
fn only_switching_off_drops_the_offers() {
    let mut mac = FakeMac::with_cpu();
    dev_server(&mut mac);
    let mut sampler = switched_on();
    let now = Instant::now();
    let asked = Asked::new(&[], &[20]);
    let id = offer_in(sampler.answer(&mut mac, &worktrees(), asked, now, EPOCH_SECONDS));
    sampler.switch(true);
    assert!(sampler.offers.find(asked.root, id, now).is_some());
    sampler.switch(false);
    assert!(sampler.offers.find(asked.root, id, now).is_none());
}

/// A server outside, one under a session and one under an agent the page did not send, with its
/// agent: four folders, and none of a program that does not listen.
#[test]
fn a_folder_is_read_once_in_a_processs_life_and_held_no_longer_than_the_sample() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(22, 20, "node", None, "/repo", 200);
    mac.ports.insert(22, vec![5173]);
    mac.add(30, 1, "codex", Some(AgentTool::Codex), "/elsewhere", 300);
    mac.add(31, 30, "ruby", None, "/elsewhere", 90);
    mac.ports.insert(31, vec![8080]);
    mac.add(40, 1, "node", None, "/base", 90);
    mac.ports.insert(40, vec![3000]);
    mac.add(41, 1, "Safari", None, "/", 90);
    let mut sampler = switched_on();
    let start = Instant::now();
    let ask = |sampler: &mut Sampler, mac: &mut FakeMac, sample: u32| {
        let at = start + Duration::from_secs(5) * sample;
        sampler.answer(mac, &worktrees(), Asked::new(&[], &[20]), at, EPOCH_SECONDS);
        mac.folder_reads
    };
    // The last two are the check of whether the session's server may be stopped, made each time.
    let each_time = 2;
    for sample in 0..20 {
        let expected = 4 + each_time * (sample as usize + 1);
        assert_eq!(ask(&mut sampler, &mut mac, sample), expected);
    }
    let after_twenty = mac.folder_reads;
    mac.births.get_mut(&40).expect("a birth").key = ProcessKey::fixture_started(40, 1);
    assert_eq!(
        ask(&mut sampler, &mut mac, 20),
        after_twenty + each_time + 1
    );
    sampler.switch(false);
    assert!(sampler.previous.is_none() && sampler.last.is_none());
    let before = mac.folder_reads;
    assert_eq!(ask(&mut sampler, &mut mac, 21), before);
}

/// Of a session's server, one outside and one under another agent; never of an app, an agent
/// program, a program with no port, macOS's own or a worker on its server's port.
#[test]
fn a_script_is_read_once_in_a_programs_life_and_only_of_node_and_python_with_a_port() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(21, 20, "node", None, "/repo", 40);
    mac.add(22, 20, "node", None, "/repo", 200);
    mac.add(23, 22, "node", None, "/repo", 50);
    mac.add(30, 1, "codex", Some(AgentTool::Codex), "/elsewhere", 300);
    mac.add(31, 30, "python3", None, "/elsewhere", 90);
    mac.add(40, 1, "node", None, "/base", 90);
    mac.add(41, 1, "ollama", None, "/", 90);
    mac.add(42, 1, "Python", None, "/", 90);
    mac.executables
        .insert(42, "/System/Library/Frameworks/Python".into());
    // An Atlas conversation's adapter.
    mac.add(50, 1, "node", None, "/repo", 90);
    for (pid, port) in [
        (20, 1),
        (22, 2),
        (23, 2),
        (30, 3),
        (31, 4),
        (40, 5),
        (41, 6),
        (42, 7),
        (50, 8),
    ] {
        mac.ports.insert(pid, vec![port]);
    }
    let mut sampler = switched_on();
    let start = Instant::now();
    let ask = |sampler: &mut Sampler, mac: &mut FakeMac, sample: u32| {
        let at = start + Duration::from_secs(5) * sample;
        let asked = Asked::new(&[50], &[20]);
        sampler.answer(mac, &worktrees(), asked, at, EPOCH_SECONDS);
        std::mem::take(&mut mac.script_reads)
    };
    let mut first = ask(&mut sampler, &mut mac, 0);
    first.sort_unstable();
    assert_eq!(first, [22, 31, 40]);
    for sample in 1..20 {
        assert_eq!(ask(&mut sampler, &mut mac, sample), [0; 0], "{sample}");
    }
    mac.births.get_mut(&40).expect("a birth").key = ProcessKey::fixture_started(40, 1);
    assert_eq!(ask(&mut sampler, &mut mac, 20), [40]);
    sampler.switch(false);
    assert_eq!(ask(&mut sampler, &mut mac, 21), [0; 0]);
}

/// macOS hands over a process's arguments and environment in one block. One function asks for it and
/// one place asks the port for it, for the file that takes a script's name.
#[test]
fn one_place_asks_for_a_programs_arguments() {
    let source = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut unread = vec![source.join("src"), source.join("crates")];
    let mut files = 0;
    let (mut asking, mut calling) = (vec![], vec![]);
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
        if text.contains(&["KernelProcesses", ".arguments("].concat())
            && !name.ends_with("tests.rs")
        {
            calling.push(name);
        }
    }
    assert!(files > 200, "only {files} files were read");
    let asks = "crates/machine-calls/src/macos/program_arguments.rs";
    assert_eq!(asking, [asks]);
    calling.sort_unstable();
    assert_eq!(calling, ["src/work_status/load/source.rs"]);
}

/// The real kernel reads on this Mac.
#[cfg(target_os = "macos")]
mod on_this_mac {
    use std::os::unix::process::CommandExt;
    use std::process::{Child, Command, Stdio};

    use crate::work_status::lease::Lease;
    use machine_calls::process_key::ProcessKey;
    use std::sync::Mutex;
    use std::time::{Duration, Instant};

    use super::super::attribute::SessionLoad;
    use super::super::fake_mac::FakeMac;
    use super::super::offers::Offers;
    use super::super::stand_ins::StandInsOnly;
    use super::super::{Asked, LEASE, forget, holds_a_sample, leased_read, sample, set_reading};
    use super::{MIB, PLANTED};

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
            let (read, _) = sample(
                &mut StandInsOnly {
                    root: session,
                    keeps_beside: |process| process.name == "sleep",
                },
                &worktrees,
                Asked::new(&[], &[session]),
                None,
                &mut Offers::default(),
                Instant::now(),
                0,
            )
            .expect("a sample");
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

    /// Held by each test on the sampler the commands share.
    static SHARED_SAMPLER: Mutex<()> = Mutex::new(());

    #[test]
    fn switched_off_load_holds_no_sample_and_answers_nothing() {
        let _alone = SHARED_SAMPLER.lock().expect("no test failed holding it");
        set_reading(true);
        let read = || {
            let mut mac = FakeMac::with_cpu();
            leased_read(&LEASE, &mut mac, &[], Asked::new(&[], &[]))
        };
        assert!(read().is_some());
        assert!(holds_a_sample());
        set_reading(false);
        assert!(!holds_a_sample());
        assert!(read().is_none());
        assert!(!holds_a_sample());
        set_reading(true);
    }

    /// The lease `load_read` passes, with a shorter quiet time: no ask follows the one here.
    #[test]
    fn the_lease_drops_the_sample_when_no_ask_follows() {
        static SHORT: Lease = Lease::new(Duration::from_millis(1), forget);
        let _alone = SHARED_SAMPLER.lock().expect("no test failed holding it");
        set_reading(true);
        assert!(leased_read(&SHORT, &mut FakeMac::with_cpu(), &[], Asked::new(&[], &[])).is_some());
        let deadline = Instant::now() + Duration::from_secs(60);
        while holds_a_sample() {
            assert!(Instant::now() < deadline, "the sample stayed");
            std::thread::yield_now();
        }
    }
}

/// Acceptance criterion 4, in Rust: on a counted clock, a step's figure counts only the programs
/// the step started. The agent program spinning at a full core and a dev server busy since before
/// the step never count; a 0.2-core child does; asleep it gives 0; killed it is gone.
mod step_cpu {
    use std::collections::HashMap;
    use std::time::{Duration, Instant};

    use super::super::fake_mac::{EPOCH_SECONDS, FakeMac};
    use super::super::offers::Offers;
    use super::super::{Asked, Sample, sample};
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
                &mut Offers::default(),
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
            &mut Offers::default(),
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
            &mut Offers::default(),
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
