use std::path::PathBuf;
use std::time::Instant;

use super::{AgentElsewhere, MAX_AGENTS_ELSEWHERE};
use crate::work_status::agent_sessions::plain_text::PlainText;
use crate::work_status::load::Asked;
use crate::work_status::load::fake_mac::{FakeMac, HOME, MIB, sample};
use crate::work_status::load::offers::Offers;
use machine_facts::AgentTool;

fn worktrees() -> Vec<(PathBuf, String)> {
    vec![("/repo".into(), "main".into())]
}

fn agents(mac: &mut FakeMac, worktrees: &[(PathBuf, String)], sent: &[u32]) -> Vec<AgentElsewhere> {
    sample(
        mac,
        Asked::new(worktrees, &[], sent),
        None,
        &mut Offers::default(),
        Instant::now(),
    )
    .expect("a sample")
    .0
    .outside_programs
    .map(|outside| outside.agents)
    .unwrap_or_default()
}

fn told(agents: &[AgentElsewhere]) -> Vec<(String, u64, u32)> {
    agents
        .iter()
        .map(|agent| {
            let programs = agent.load.groups.iter().map(|group| group.count).sum();
            let folder: Vec<&str> = agent.folder.iter().map(PlainText::text).collect();
            (folder.join("/"), agent.load.memory_bytes / MIB, programs)
        })
        .collect()
}

#[test]
fn an_agent_in_another_folder_is_one_row_with_all_that_runs_under_it() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "claude", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(30, 1, "codex", Some(AgentTool::Codex), "/work/shop", 70);
    mac.add(31, 30, "node", None, "/work/shop/web", 60);
    mac.add(32, 31, "rustc", None, "/work/shop/web", 400);
    let read = agents(&mut mac, &worktrees(), &[20]);
    assert_eq!(told(&read), [("shop".into(), 530, 3)]);
}

#[test]
fn agents_of_one_tool_in_one_folder_are_one_row() {
    let mut mac = FakeMac::with_cpu();
    mac.add(
        30,
        1,
        "claude",
        Some(AgentTool::ClaudeCode),
        "/work/shop",
        70,
    );
    mac.add(
        40,
        1,
        "claude",
        Some(AgentTool::ClaudeCode),
        "/work/shop",
        50,
    );
    mac.add(50, 1, "codex", Some(AgentTool::Codex), "/work/shop", 10);
    let read = agents(&mut mac, &worktrees(), &[]);
    assert_eq!(
        told(&read),
        [("shop".into(), 120, 2), ("shop".into(), 10, 1)]
    );
}

#[test]
fn an_agent_of_this_repository_the_page_did_not_send_has_no_row() {
    let mut mac = FakeMac::with_cpu();
    mac.add(30, 1, "codex", Some(AgentTool::Codex), "/repo/web", 70);
    assert_eq!(told(&agents(&mut mac, &worktrees(), &[])), []);
}

#[test]
fn no_agent_is_said_to_work_elsewhere_while_no_worktree_is_known() {
    let mut mac = FakeMac::with_cpu();
    mac.add(30, 1, "codex", Some(AgentTool::Codex), "/work/shop", 70);
    assert_eq!(told(&agents(&mut mac, &[], &[])), []);
}

#[test]
fn an_agent_in_the_home_folder_has_a_row_without_a_name() {
    let mut mac = FakeMac::with_cpu();
    mac.add(30, 1, "codex", Some(AgentTool::Codex), HOME, 70);
    assert_eq!(
        told(&agents(&mut mac, &worktrees(), &[])),
        [(String::new(), 70, 1)]
    );
}

#[test]
fn two_folders_of_one_name_are_told_apart_by_the_folder_above() {
    let mut mac = FakeMac::with_cpu();
    mac.add(30, 1, "codex", Some(AgentTool::Codex), "/work/shop/web", 70);
    mac.add(40, 1, "codex", Some(AgentTool::Codex), "/work/blog/web", 50);
    let read = agents(&mut mac, &worktrees(), &[]);
    assert_eq!(
        told(&read),
        [("shop/web".into(), 70, 1), ("blog/web".into(), 50, 1)]
    );
}

#[test]
fn more_than_twenty_folders_keep_the_largest() {
    let mut mac = FakeMac::with_cpu();
    for number in 0..MAX_AGENTS_ELSEWHERE as u32 + 2 {
        let folder = format!("/work/project-{number}");
        let tool = Some(AgentTool::Codex);
        mac.add(
            100 + number,
            1,
            "codex",
            tool,
            &folder,
            u64::from(number) + 1,
        );
    }
    let read = agents(&mut mac, &worktrees(), &[]);
    assert_eq!(read.len(), MAX_AGENTS_ELSEWHERE);
    assert_eq!(told(&read).first(), Some(&("project-21".into(), 22, 1)));
}

#[test]
fn an_agent_a_session_started_in_another_folder_stays_in_that_sessions_figure_alone() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "claude", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(30, 20, "codex", Some(AgentTool::Codex), "/work/shop", 70);
    mac.add(31, 30, "rustc", None, "/work/shop", 400);
    let worktrees = worktrees();
    let asked = Asked::new(&worktrees, &[], &[20]);
    let (read, _) = sample(
        &mut mac,
        asked,
        None,
        &mut Offers::default(),
        Instant::now(),
    )
    .expect("a sample");
    assert_eq!(read.sessions[&20].memory_bytes, 770 * MIB);
    let elsewhere = read.outside_programs.map(|outside| outside.agents);
    assert_eq!(told(&elsewhere.unwrap_or_default()), []);
}
