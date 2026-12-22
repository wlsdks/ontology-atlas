use std::path::PathBuf;
use std::time::Instant;

use super::{PortHolder, PortRow};
use crate::work_status::agent_processes::AgentTool;
use crate::work_status::agent_sessions::plain_text::PlainText;
use crate::work_status::load::attribute::ToolGroup;
use crate::work_status::load::fake_mac::{EPOCH_SECONDS, FakeMac, HOME, MIB};
use crate::work_status::load::offers::Offers;
use crate::work_status::load::{Asked, LoadRead, sample};

const PLANTED: &str = "atlas-planted-7f3c";

fn read(mac: &mut FakeMac, acp_pids: &[u32], sent: &[u32]) -> LoadRead {
    let worktrees = [
        (PathBuf::from("/repo"), "main".to_string()),
        (PathBuf::from("/worktrees/main-5"), "main-5".to_string()),
    ];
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

/// Each row in one line: its ports, what, where and whose, then `stop` where it may stand.
fn told(rows: &[PortRow]) -> Vec<String> {
    rows.iter()
        .map(|row| {
            let ports: Vec<String> = row.ports.iter().map(u16::to_string).collect();
            let what = row
                .name
                .as_ref()
                .map_or_else(|| format!("{:?}", row.tool), |name| name.text().to_string());
            let folder: Vec<&str> = row.folder.iter().map(PlainText::text).collect();
            let whose = match row.holder {
                PortHolder::Session { pid } => format!("session {pid}"),
                PortHolder::OutsideAgent => "agent outside".to_string(),
                PortHolder::Agent => "an agent".to_string(),
                PortHolder::Macos => "macOS".to_string(),
                PortHolder::Outside => "outside".to_string(),
            };
            let stop = if row.stop.is_some() { " | stop" } else { "" };
            format!(
                "{} | {what} | {} | {whose}{stop}",
                ports.join(" "),
                folder.join("/")
            )
        })
        .collect()
}

/// Claude Code `pid`, working in `folder` > zsh `pid + 1` > `name` `pid + 2`, listening on `port`.
fn agent_with_server(mac: &mut FakeMac, pid: u32, folder: &str, name: &str, port: u16) {
    let agent = Some(AgentTool::ClaudeCode);
    mac.add(pid, 1, "2.1.330", agent, folder, 300);
    mac.add(pid + 1, pid, "zsh", None, folder, 1);
    mac.add(pid + 2, pid + 1, name, None, folder, 200);
    mac.ports.insert(pid + 2, vec![port]);
}

fn session_with_server(mac: &mut FakeMac, pid: u32, name: &str, port: u16) {
    agent_with_server(mac, pid, "/repo", name, port);
}

/// A program no agent started, listening on `ports`.
fn outside(mac: &mut FakeMac, pid: u32, name: &str, folder: &str, ports: &[u16]) {
    mac.add(pid, 1, name, None, folder, 64);
    mac.ports.insert(pid, ports.to_vec());
}

#[test]
fn each_kind_of_server_reads_apart() {
    let mut mac = FakeMac::with_cpu();
    agent_with_server(&mut mac, 20, "/worktrees/main-5", "node", 5173);
    agent_with_server(&mut mac, 30, "/Users/me/storefront", "node", 3000);
    outside(&mut mac, 40, "node", "/tmp/needs-context", &[3110]);
    outside(&mut mac, 41, "node", "/tmp/needs-context", &[3111]);
    outside(&mut mac, 50, "ollama", "/", &[11434]);
    let app = "/Applications/Ollama.app/Contents/Resources/ollama";
    mac.executables.insert(50, app.into());
    outside(&mut mac, 51, "AirPlayReceiver", "/", &[7000, 5000]);
    let system = "/System/Library/CoreServices/AirPlay Receiver.app/Contents/MacOS/AirPlayReceiver";
    mac.executables.insert(51, system.into());
    outside(&mut mac, 52, "rapportd", "/", &[49152]);
    mac.executables.insert(52, "/usr/libexec/rapportd".into());
    outside(&mut mac, 53, "node", HOME, &[9229]);
    assert_eq!(
        told(&rows(&mut mac, &[], &[20])),
        [
            "3000 | Node | storefront | agent outside",
            "3110 | Node | needs-context | outside",
            "3111 | Node | needs-context | outside",
            "5000 7000 | AirPlay Receiver |  | macOS",
            "5173 | Node | main-5 | session 20 | stop",
            "9229 | Node |  | outside",
            "11434 | Ollama |  | outside",
            "49152 | rapportd |  | macOS",
        ]
    );
}

#[test]
fn one_kind_of_server_in_two_folders_of_one_name_reads_apart() {
    let mut mac = FakeMac::with_cpu();
    outside(&mut mac, 40, "node", "/Users/me/shop/web", &[3000]);
    outside(&mut mac, 41, "node", "/Users/me/blog/web", &[3001]);
    outside(&mut mac, 42, "python3", "/Users/me/docs/web", &[3002]);
    assert_eq!(
        told(&rows(&mut mac, &[], &[])),
        [
            "3000 | Node | shop/web | outside",
            "3001 | Node | blog/web | outside",
            "3002 | Python | web | outside",
        ]
    );
}

#[test]
fn a_program_outside_is_told_by_its_file_and_no_path_is_sent() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    outside(
        &mut mac,
        90,
        "postgres",
        &format!("/{PLANTED}/data"),
        &[5432],
    );
    let program = format!("/Users/me/{PLANTED}/bin/postgres");
    mac.executables.insert(90, program.into());
    let read = read(&mut mac, &[], &[20]);
    let ports = read.ports.clone().expect("the ports");
    assert_eq!(
        told(&ports),
        [
            "5173 | Node | repo | session 20 | stop",
            "5432 | postgres | data | outside",
        ]
    );
    assert_eq!(ports[0].tool, ToolGroup::Node);
    assert_eq!(ports[0].memory_bytes, Some(200 * MIB));
    assert_eq!(ports[0].started_at, Some(EPOCH_SECONDS - 100));
    let sent = serde_json::to_string(&read).expect("serializes");
    assert!(!sent.contains(PLANTED), "{sent}");
}

/// Its ports are told and no pid, agent or program of it anywhere else.
#[test]
fn an_agent_the_page_did_not_send_has_its_servers_told_and_nothing_else() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    agent_with_server(&mut mac, 30_517, "/repo", "caddy", 8080);
    mac.ports.insert(30_517, vec![8081]);
    mac.add(30_520, 30_518, PLANTED, None, "/repo", 20);
    // An Atlas conversation in no listed worktree; its adapter's own port is nobody's server.
    mac.add(40_517, 1, "node", None, "/Users/me", 20);
    mac.ports.insert(40_517, vec![9091]);
    mac.add(40_518, 40_517, "ruby", None, "/Users/me/shop", 20);
    mac.ports.insert(40_518, vec![9090]);
    let read = read(&mut mac, &[40_517], &[20]);
    assert_eq!(
        told(&read.ports.clone().expect("the ports")),
        [
            "5173 | Node | repo | session 20 | stop",
            "8080 | caddy | repo | an agent",
            "9090 | ruby | shop | agent outside",
        ]
    );
    assert_eq!(read.outside_programs, None);
    let sent = serde_json::to_string(&read).expect("serializes");
    for never in [PLANTED, "30517", "40517", "8081", "9091"] {
        assert!(!sent.contains(never), "{never} in {sent}");
    }
}

/// Its folder was refused, or Git listed no worktree to hold it against.
#[test]
fn an_agent_is_said_to_be_outside_only_when_its_folder_says_so() {
    let mut mac = FakeMac::with_cpu();
    agent_with_server(&mut mac, 30, "/Users/me/shop", "node", 8080);
    mac.folders.remove(&30);
    assert_eq!(
        told(&rows(&mut mac, &[], &[])),
        ["8080 | Node | shop | an agent"]
    );

    mac.folders.insert(30, "/Users/me/shop".into());
    let no_worktrees = sample(
        &mut mac,
        &[],
        Asked::new(&[], &[]),
        None,
        &mut Offers::default(),
        Instant::now(),
        EPOCH_SECONDS,
    );
    let ports = no_worktrees.expect("a sample").0.ports.expect("the ports");
    assert_eq!(told(&ports), ["8080 | Node | shop | an agent"]);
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
        [
            "5173 | Node | repo | session 20 | stop",
            "7001 | Node | repo | session 20",
        ]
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
        ["5173 | Node | repo | session 40"]
    );
}

#[test]
fn two_holders_of_one_port_have_a_row_each_and_two_programs_outside_too() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    session_with_server(&mut mac, 30, "python3", 5173);
    outside(&mut mac, 90, "nginx", "/", &[5173]);
    outside(&mut mac, 91, "nginx", "/", &[5173]);
    mac.process(91).parent = 90;
    outside(&mut mac, 92, "caddy", "/", &[5173]);
    let mut told = told(&rows(&mut mac, &[], &[20, 30]));
    told.sort();
    assert_eq!(
        told,
        [
            "5173 | Node | repo | session 20 | stop",
            "5173 | Python | repo | session 30 | stop",
            "5173 | caddy |  | outside",
            "5173 | nginx |  | outside",
        ]
    );
}

/// The offer is made for exactly the ports the row shows.
#[test]
fn one_process_on_three_ports_is_one_row_with_one_stop() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    mac.ports.insert(22, vec![24678, 4400, 5173, 4400]);
    assert_eq!(
        told(&rows(&mut mac, &[], &[20])),
        ["4400 5173 24678 | Node | repo | session 20 | stop"]
    );
}

/// Alike in kind, folder and moment: no script was read, so nothing says they are one server.
#[test]
fn two_processes_never_share_a_row() {
    let mut mac = FakeMac::with_cpu();
    outside(&mut mac, 40, "node", "/tmp/base", &[3576]);
    outside(&mut mac, 41, "node", "/tmp/base", &[3577]);
    assert_eq!(
        told(&rows(&mut mac, &[], &[])),
        [
            "3576 | Node | base | outside",
            "3577 | Node | base | outside"
        ]
    );
}

/// A server that started its workers listens above them; two servers side by side leave no top.
#[test]
fn a_worker_on_its_servers_port_has_no_row_and_side_by_side_none_has_a_stop() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    mac.add(24, 22, "node", None, "/repo", 50);
    mac.ports.insert(24, vec![5173]);
    let ports = rows(&mut mac, &[], &[20]);
    assert_eq!(told(&ports), ["5173 | Node | repo | session 20 | stop"]);
    assert_eq!(ports[0].memory_bytes, Some(200 * MIB));

    mac.process(24).parent = 21;
    let alike = "5173 | Node | repo | session 20";
    assert_eq!(told(&rows(&mut mac, &[], &[20])), [alike, alike]);
}

/// Ending the worker would free a port its row does not show.
#[test]
fn a_worker_with_a_port_of_its_own_shows_that_one_without_a_stop() {
    let mut mac = FakeMac::with_cpu();
    session_with_server(&mut mac, 20, "node", 5173);
    mac.add(24, 22, "node", None, "/repo", 50);
    mac.ports.insert(24, vec![5173, 9230]);
    assert_eq!(
        told(&rows(&mut mac, &[], &[20])),
        [
            "5173 | Node | repo | session 20 | stop",
            "9230 | Node | repo | session 20",
        ]
    );
}

/// Codex may run its commands under a second program of its own; that one is still the session,
/// as the worktree read credits it. Another tool the page did not send is not.
#[test]
fn a_nested_agent_of_the_same_tool_stays_with_the_session_and_another_tool_is_an_agent() {
    for (nested, expected) in [
        (AgentTool::ClaudeCode, "5173 | Node | repo | session 20"),
        (AgentTool::Codex, "5173 | Node | repo | an agent"),
    ] {
        let mut mac = FakeMac::with_cpu();
        session_with_server(&mut mac, 20, "node", 5173);
        mac.add(25, 20, "nested", Some(nested), "/repo", 40);
        mac.process(21).parent = 25;
        assert_eq!(told(&rows(&mut mac, &[], &[20])), [expected]);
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
