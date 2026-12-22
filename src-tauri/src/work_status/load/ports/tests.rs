use std::path::PathBuf;
use std::time::Instant;

use super::{PortHolder, PortRow};
use crate::work_status::agent_processes::AgentTool;
use crate::work_status::agent_sessions::plain_text::PlainText;
use crate::work_status::load::attribute::ToolGroup;
use crate::work_status::load::fake_mac::{EPOCH_SECONDS, FakeMac, MIB};
use crate::work_status::load::offers::Offers;
use crate::work_status::load::{Asked, LoadRead, sample};

const PLANTED: &str = "atlas-planted-7f3c";

fn read(mac: &mut FakeMac, acp_pids: &[u32], sent: &[u32]) -> LoadRead {
    let worktrees = [(PathBuf::from("/repo"), "main".to_string())];
    sample(
        mac,
        &worktrees,
        Asked::new(acp_pids, sent),
        None,
        &mut Offers::default(),
        Instant::now(),
        EPOCH_SECONDS,
    )
    .expect("a sample")
    .0
}

fn rows(mac: &mut FakeMac, acp_pids: &[u32], sent: &[u32]) -> Vec<PortRow> {
    read(mac, acp_pids, sent).ports.expect("the ports")
}

/// Each row as its port, session pid (`None`: outside), name and whether it has a Stop.
fn told(rows: &[PortRow]) -> Vec<(u16, Option<u32>, Option<&str>, bool)> {
    rows.iter()
        .map(|row| {
            let session = match row.holder {
                PortHolder::Session { pid } => Some(pid),
                PortHolder::Outside => None,
            };
            let name = row.name.as_ref().map(PlainText::text);
            (row.port, session, name, row.stop.is_some())
        })
        .collect()
}

/// Claude Code `pid` > zsh `pid + 1` > `name` `pid + 2`, listening on `port`.
fn session_with_server(mac: &mut FakeMac, pid: u32, name: &str, port: u16) {
    let agent = Some(AgentTool::ClaudeCode);
    mac.add(pid, 1, "2.1.330", agent, "/repo", 300);
    mac.add(pid + 1, pid, "zsh", None, "/repo", 1);
    mac.add(pid + 2, pid + 1, name, None, "/repo", 200);
    mac.ports.insert(pid + 2, vec![port]);
}

#[test]
fn a_sessions_server_and_a_program_outside_both_have_a_row_and_only_the_first_a_stop() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    mac.add(90, 1, "postgres", None, &format!("/{PLANTED}"), 64);
    let program = format!("/Users/me/{PLANTED}/bin/postgres");
    mac.executables.insert(90, program.into());
    mac.ports.insert(90, vec![5432]);
    let read = read(&mut mac, &[], &[20]);
    let ports = read.ports.clone().expect("the ports");
    assert_eq!(
        told(&ports),
        [
            (5173, Some(20), None, true),
            (5432, None, Some("postgres"), false)
        ]
    );
    assert_eq!(ports[0].tool, ToolGroup::Node);
    assert_eq!(ports[0].memory_bytes, Some(200 * MIB));
    let sent = serde_json::to_string(&read).expect("serializes");
    assert!(!sent.contains(PLANTED), "{sent}");
}

#[test]
fn a_port_under_an_agent_the_page_did_not_send_is_in_no_row_and_no_name() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    session_with_server(&mut mac, 30, PLANTED, 8080);
    mac.add(40, 1, "node", None, "/repo", 20);
    mac.add(41, 40, PLANTED, None, "/repo", 20);
    mac.ports.insert(41, vec![9090]);
    let read = read(&mut mac, &[40], &[20]);
    let ports = read.ports.clone().expect("the ports");
    assert_eq!(told(&ports), [(5173, Some(20), None, true)]);
    let programs = read.outside_programs.clone();
    assert_eq!(programs.map(|outside| outside.programs.len()), None);
    let sent = serde_json::to_string(&read).expect("serializes");
    assert!(!sent.contains(PLANTED), "{sent}");
    assert!(!sent.contains("8080") && !sent.contains("9090"), "{sent}");
}

#[test]
fn the_agents_own_port_has_no_row_and_its_own_tool_server_no_stop() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    mac.ports.insert(20, vec![7000]);
    mac.add(23, 20, "node", None, "/repo", 30);
    mac.ports.insert(23, vec![7001]);
    assert_eq!(
        told(&rows(&mut mac, &[], &[20])),
        [(5173, Some(20), None, true), (7001, Some(20), None, false)]
    );
}

#[test]
fn a_port_under_an_atlas_conversation_shows_under_it_without_a_stop() {
    let mut mac = FakeMac::with_cpu();
    mac.add(40, 5, "node", None, "/repo", 20);
    mac.ports.insert(40, vec![7000]);
    mac.add(41, 40, "codex", Some(AgentTool::Codex), "/repo", 40);
    mac.add(42, 41, "zsh", None, "/repo", 1);
    mac.add(43, 42, "node", None, "/repo", 90);
    mac.ports.insert(43, vec![5173]);
    assert_eq!(
        told(&rows(&mut mac, &[40], &[40])),
        [(5173, Some(40), None, false)]
    );
}

#[test]
fn two_holders_of_one_port_have_a_row_each_and_two_programs_outside_too() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    session_with_server(&mut mac, 30, "python3", 5173);
    mac.add(90, 1, "nginx", None, "/", 5);
    mac.add(91, 90, "nginx", None, "/", 5);
    mac.add(92, 1, "caddy", None, "/", 5);
    for pid in [90, 91, 92] {
        mac.ports.insert(pid, vec![5173]);
    }
    let ports = rows(&mut mac, &[], &[20, 30]);
    assert_eq!(
        told(&ports),
        [
            (5173, Some(20), None, true),
            (5173, Some(30), None, true),
            (5173, None, Some("caddy"), false),
            (5173, None, Some("nginx"), false)
        ]
    );
}

/// A server that started its workers listens above them; two servers side by side leave no top.
#[test]
fn the_topmost_listener_in_a_session_is_offered_and_none_when_that_is_unclear() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    mac.add(24, 22, "node", None, "/repo", 50);
    mac.ports.insert(24, vec![5173]);
    let ports = rows(&mut mac, &[], &[20]);
    assert_eq!(told(&ports), [(5173, Some(20), None, true)]);
    assert_eq!(ports[0].memory_bytes, Some(200 * MIB));

    mac.process(24).parent = 21;
    assert_eq!(
        told(&rows(&mut mac, &[], &[20])),
        [(5173, Some(20), None, false)]
    );
}

/// Codex may run its commands under a second program of its own; that one is still the session,
/// as the worktree read credits it. Another tool the page did not send is not.
#[test]
fn a_nested_agent_of_the_same_tool_stays_with_the_session_and_another_tool_is_left_out() {
    for (nested, expected) in [
        (AgentTool::ClaudeCode, vec![(5173, Some(20), None, false)]),
        (AgentTool::Codex, vec![]),
    ] {
        let mut mac = FakeMac::with_cpu();
        session_with_server(&mut mac, 20, "node", 5173);
        mac.add(25, 20, "nested", Some(nested), "/repo", 40);
        mac.process(21).parent = 25;
        assert_eq!(told(&rows(&mut mac, &[], &[20])), expected);
    }
}

#[test]
fn ports_the_kernel_refuses_are_not_read_and_leave_the_sample_standing() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    mac.refuse_ports = true;
    let refused = read(&mut mac, &[], &[20]);
    assert_eq!(refused.ports, None);
    assert!(refused.mac.is_some() && !refused.sessions.is_empty());

    mac.refuse_ports = false;
    mac.ports.clear();
    assert_eq!(rows(&mut mac, &[], &[20]), []);
}
