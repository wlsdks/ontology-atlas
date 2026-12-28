use std::time::{Duration, Instant};

use super::*;
use crate::load::fake_mac::{FakeMac, HOME, MIB, Sample, sample};
use machine_calls::resources::{CpuTicks, Usage};
use machine_facts::AgentTool;

const SECOND: Duration = Duration::from_secs(1);

fn worktrees() -> [(PathBuf, String); 2] {
    [
        ("/repo".into(), "main".to_string()),
        ("/worktrees/main-5".into(), "main-5".to_string()),
    ]
}

fn read(mac: &mut FakeMac, sent: &[u32], earlier: Option<&Sample>, now: Instant) -> Sample {
    let worktrees = worktrees();
    let asked = Asked::new(&worktrees, sent);
    sample(mac, asked, earlier, now).expect("a sample").1
}

fn told(reading: &Sample, sent: &[u32]) -> Overview {
    let known = Known {
        repositories: &[],
        home: Some(Path::new(HOME)),
        session_pids: sent,
    };
    among(&reading.load, known, &worktrees())
}

fn first(mac: &mut FakeMac, sent: &[u32]) -> Overview {
    told(&read(mac, sent, None, Instant::now()), sent)
}

/// Session 10 in a subfolder of main-5 with a build, Codex 20 beside it in the same worktree, Claude Code 30 in
/// a folder of another project, and a browser of two processes.
fn a_busy_mac() -> FakeMac {
    let mut mac = FakeMac::with_cpu();
    let (claude, codex) = (Some(AgentTool::ClaudeCode), Some(AgentTool::Codex));
    mac.add(10, 1, "2.1.330", claude, "/worktrees/main-5/web", 300);
    mac.add(11, 10, "rustc", None, "/worktrees/main-5", 700);
    mac.add(20, 1, "codex", codex, "/worktrees/main-5/src", 400);
    mac.add(30, 1, "2.1.330", claude, "/Users/me/shop", 200);
    for pid in [40, 41] {
        mac.add(pid, 1, "browser", None, "/", 300);
        mac.executables
            .insert(pid, "/Applications/Browser.app/Contents/MacOS/x".into());
    }
    mac
}

#[test]
fn each_holder_has_all_that_runs_for_it_and_the_largest_stands_first() {
    let seen = first(&mut a_busy_mac(), &[10]);
    let holders: Vec<(By, u64)> = seen
        .holders
        .into_iter()
        .map(|held| (held.by, held.memory_bytes / MIB))
        .collect();
    assert_eq!(
        holders,
        [
            (By::Session(10), 1000),
            (By::Program("Browser".into()), 600),
            (By::Agent("main-5".into()), 400),
            (By::Agent("shop".into()), 200),
        ]
    );
}

#[test]
fn cores_come_with_the_second_reading() {
    let mut mac = a_busy_mac();
    let began = Instant::now();
    let earlier = read(&mut mac, &[10], None, began);
    let seen = told(&earlier, &[10]);
    assert_eq!(seen.busy_cores, None);
    assert!(seen.holders.iter().all(|held| held.cores.is_none()));

    let spent = Usage {
        memory_bytes: 700 * MIB,
        cpu_ns: 4_000_000_000,
        children_cpu_ns: 0,
    };
    mac.usage.insert(11, spent);
    mac.cpu_ticks = Some(CpuTicks {
        busy: [150, 50, 0],
        idle: 900,
        core_count: 18,
    });
    let seen = told(
        &read(&mut mac, &[10], Some(&earlier), began + SECOND),
        &[10],
    );
    assert!((seen.busy_cores.expect("a rate") - 9.0).abs() < 0.01);
    let session = &seen.holders[0];
    assert_eq!(session.by, By::Session(10));
    assert!((session.cores.expect("a rate") - 3.0).abs() < 0.01);
}

#[test]
fn servers_lead_and_an_app_with_many_helpers_is_one_line() {
    let mut mac = a_busy_mac();
    mac.add(12, 10, "node", None, "/worktrees/main-5", 100);
    mac.scripts.insert(12, "/worktrees/main-5/vite.js".into());
    mac.ports.insert(12, vec![5173]);
    mac.add(50, 1, "node", None, "/repo", 100);
    mac.scripts.insert(50, "/repo/serve.mjs".into());
    mac.ports.insert(50, vec![3198]);
    mac.ports.insert(40, vec![6768]);
    mac.ports.insert(41, vec![54148, 54149]);
    mac.add(60, 1, "sharingd", None, "/", 10);
    mac.executables.insert(60, "/usr/libexec/sharingd".into());
    mac.ports.insert(60, vec![5000]);
    let seen = first(&mut mac, &[10]);
    assert_eq!(seen.port_count(), 6);
    let lines: Vec<(Vec<u16>, String, Runs)> = (seen.ports.expect("ports").into_iter())
        .map(|line| (line.ports, line.program, line.runs))
        .collect();
    assert_eq!(
        lines,
        [
            (vec![5173], "vite.js".into(), Runs::ForSession(10)),
            (
                vec![3198],
                "serve.mjs".into(),
                Runs::InFolder("repo".into())
            ),
            (vec![5000], "sharingd".into(), Runs::AsPartOfMacos),
            (vec![6768, 54148, 54149], "Browser".into(), Runs::OnItsOwn),
        ]
    );
}

#[test]
fn a_mac_that_tells_no_port_is_not_one_without_ports() {
    let mut mac = a_busy_mac();
    assert_eq!(first(&mut mac, &[]).ports, Some(vec![]));
    mac.refuse_ports = true;
    assert_eq!(first(&mut mac, &[]).ports, None);
}

#[test]
fn an_agent_in_the_home_folder_has_no_name_and_is_left_out() {
    let mut mac = FakeMac::with_cpu();
    mac.add(10, 1, "2.1.330", Some(AgentTool::ClaudeCode), HOME, 300);
    assert_eq!(first(&mut mac, &[]).holders, []);
}
