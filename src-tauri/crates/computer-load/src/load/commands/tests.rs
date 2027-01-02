use std::path::PathBuf;
use std::time::{Duration, Instant};

use machine_facts::AgentTool;

use super::super::fake_mac::{EPOCH_SECONDS, FakeMac, sample};
use super::super::{Asked, LoadRead};
use super::{CommandLoad, Turn};

const SESSION: u32 = 100;

/// An agent whose command 200 is a shell with a script below it.
fn agent_with_a_command() -> FakeMac {
    let mut mac = FakeMac::with_cpu();
    mac.add(
        SESSION,
        1,
        "claude",
        Some(AgentTool::ClaudeCode),
        "/repo",
        400,
    );
    mac.add(200, SESSION, "zsh", None, "/repo", 10);
    mac.add(201, 200, "node", None, "/repo", 90);
    mac.leads_session(200);
    start(&mut mac, 200, 10);
    start(&mut mac, 201, 11);
    mac
}

/// Process `pid` starts `after` seconds past the epoch of the tests.
fn start(mac: &mut FakeMac, pid: u32, after: i64) {
    let process = mac.processes.iter_mut().find(|one| one.pid == pid);
    process.expect("a process").started_at = Some(EPOCH_SECONDS + after);
}

fn at(after: i64) -> i64 {
    (EPOCH_SECONDS + after) * 1000
}

fn read(mac: &mut FakeMac) -> LoadRead {
    let worktrees: Vec<(PathBuf, String)> = vec![];
    let asked = Asked::new(&worktrees, &[SESSION]);
    let now = Instant::now();
    let (_, first) = sample(mac, asked, None, now).expect("a first sample");
    for (pid, usage) in &mut mac.usage {
        usage.cpu_ns += if *pid == SESSION {
            500_000_000
        } else {
            2_000_000_000
        };
    }
    let next = now + Duration::from_secs(1);
    sample(mac, asked, Some(&first), next)
        .expect("a second sample")
        .0
}

fn commands(mac: &mut FakeMac) -> Vec<CommandLoad> {
    read(mac).sessions[&SESSION].commands.clone()
}

#[test]
fn a_command_is_told_with_all_below_it_and_without_its_agent() {
    let [command] = &commands(&mut agent_with_a_command())[..] else {
        panic!("one command");
    };
    assert_eq!(command.started_at_ms, at(10));
    assert_eq!(command.memory_bytes, 100 * 1024 * 1024);
    assert_eq!(command.cpu_cores, Some(4.0));
    assert_eq!(command.turn, None);
}

#[test]
fn a_helper_in_the_session_of_its_agent_is_no_command() {
    let mut mac = agent_with_a_command();
    mac.add(300, SESSION, "node", None, "/repo", 50);
    assert_eq!(commands(&mut mac).len(), 1);
}

#[test]
fn a_lock_program_with_nothing_below_it_waits_and_one_with_a_program_has_its_turn() {
    let mut mac = agent_with_a_command();
    mac.add(202, 201, "lockf", None, "/repo", 1);
    start(&mut mac, 202, 12);
    let waits = Turn {
        waited_from_ms: at(12),
        came_at_ms: None,
    };
    assert_eq!(commands(&mut mac)[0].turn, Some(waits));

    mac.add(203, 202, "sh", None, "/repo", 1);
    start(&mut mac, 203, 95);
    let runs = Turn {
        came_at_ms: Some(at(95)),
        ..waits
    };
    assert_eq!(commands(&mut mac)[0].turn, Some(runs));
}

#[test]
fn of_several_locks_the_first_to_come_is_enough() {
    let mut mac = agent_with_a_command();
    for (pid, after) in [(202, 12), (204, 13)] {
        mac.add(pid, 201, "lockf", None, "/repo", 1);
        start(&mut mac, pid, after);
    }
    mac.add(205, 204, "sh", None, "/repo", 1);
    start(&mut mac, 205, 40);
    let turn = commands(&mut mac)[0].turn.expect("a turn");
    assert_eq!(turn.waited_from_ms, at(12));
    assert_eq!(turn.came_at_ms, Some(at(40)));
}

#[test]
fn two_commands_of_one_agent_stand_apart_the_oldest_first() {
    let mut mac = agent_with_a_command();
    mac.add(150, SESSION, "zsh", None, "/repo", 10);
    mac.add(151, 150, "lockf", None, "/repo", 1);
    mac.leads_session(150);
    start(&mut mac, 150, 60);
    start(&mut mac, 151, 61);
    let told = commands(&mut mac);
    let started: Vec<i64> = told.iter().map(|one| one.started_at_ms).collect();
    assert_eq!(started, [at(10), at(60)]);
    assert_eq!(told[0].turn, None);
    assert!(told[1].turn.is_some());
}
