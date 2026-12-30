use std::path::{Path, PathBuf};
use std::time::Instant;

use super::{MOST_TOLD, ServerEnd, ServerEnded, ServersEnded};
use crate::load::Asked;
use crate::load::fake_mac::{EPOCH_SECONDS, FakeMac, HOME, sample, started_at};
use machine_facts::{AgentTool, Birth, Load};

const START_MS: i64 = EPOCH_SECONDS * 1_000;

/// One made-up Mac looked at again and again.
struct Desk {
    mac: FakeMac,
    ended: ServersEnded,
}

impl Desk {
    fn new() -> Self {
        let mut mac = FakeMac::with_cpu();
        mac.add(10, 1, "zsh", None, "/", 8);
        Self {
            mac,
            ended: ServersEnded::default(),
        }
    }

    fn serves(&mut self, pid: u32, folder: &str, port: u16) {
        self.mac.add(pid, 1, "node", None, folder, 64);
        self.mac.ports.insert(pid, vec![port]);
        self.mac.scripts.insert(pid, format!("{folder}/vite.js"));
    }

    fn load(&mut self) -> Load {
        let asked = Asked::new(&[], &[]);
        sample(&mut self.mac, asked, None, Instant::now())
            .expect("a sample")
            .1
            .load
    }

    fn looks(&mut self, after_seconds: i64) {
        let load = self.load();
        let at_ms = START_MS + after_seconds * 1_000;
        self.ended.take_at(&load, Some(Path::new(HOME)), at_ms);
    }

    fn told(&self) -> Vec<ServerEnded> {
        let worktrees = [
            (PathBuf::from("/repo"), "main".to_string()),
            (PathBuf::from("/worktrees/main-5"), "main-5".to_string()),
        ];
        self.ended.of(&worktrees, Some(Path::new(HOME)))
    }

    fn ports(&self) -> Vec<u16> {
        self.told()
            .iter()
            .flat_map(|one| one.ports.clone())
            .collect()
    }
}

fn seconds(end: ServerEnd) -> (Option<i64>, i64) {
    let since = |at: atlas_contract::Moment| (at.epoch_ms() - START_MS) / 1_000;
    match end {
        ServerEnd::At { at } => (None, since(at)),
        ServerEnd::Between {
            last_seen_at,
            missed_at,
        } => (Some(since(last_seen_at)), since(missed_at)),
    }
}

#[test]
fn a_server_that_went_is_told_with_what_it_was_and_when_it_was_missed() {
    let mut desk = Desk::new();
    desk.serves(40, "/worktrees/main-5/web", 5173);
    desk.looks(0);
    assert!(desk.told().is_empty(), "it runs");
    desk.mac.end(40);
    desk.looks(5);
    let [one] = &desk.told()[..] else {
        panic!("{:?}", desk.told());
    };
    assert_eq!(one.ports, [5173]);
    assert_eq!(one.script.as_deref(), Some("vite.js"));
    assert_eq!(
        (&one.name, one.runtime),
        (&None, Some(super::ServerRuntime::Node))
    );
    assert_eq!(one.folder, ["main-5", "web"]);
    assert_eq!(one.worktree_id.0, "main-5");
    let started = one.started_at.unwrap().epoch_ms();
    assert_eq!(started, (EPOCH_SECONDS - 100) * 1_000);
    assert_eq!(seconds(one.ended), (None, 5));
}

#[test]
fn an_end_nobody_saw_for_over_twelve_seconds_is_told_as_the_time_between_two_looks() {
    for (missed, told) in [(12, (None, 12)), (13, (Some(0), 13)), (900, (Some(0), 900))] {
        let mut desk = Desk::new();
        desk.serves(40, "/repo", 5173);
        desk.looks(-60);
        desk.looks(0);
        desk.mac.end(40);
        desk.looks(missed);
        desk.looks(missed + 300);
        assert_eq!(seconds(desk.told()[0].ended), told);
    }
}

#[test]
fn a_look_that_told_no_ports_or_failed_ends_nothing() {
    let mut desk = Desk::new();
    desk.serves(40, "/repo", 5173);
    desk.serves(41, "/repo", 5174);
    desk.looks(0);
    desk.mac.end(40);
    desk.mac.refuse_ports = true;
    desk.looks(5);
    assert!(desk.told().is_empty());
    desk.mac.refuse_ports = false;
    desk.looks(60);
    assert_eq!(seconds(desk.told()[0].ended), (Some(0), 60));
}

#[test]
fn one_that_closed_its_port_and_still_runs_has_not_ended() {
    let mut desk = Desk::new();
    desk.serves(40, "/repo", 5173);
    desk.looks(0);
    desk.mac.ports.remove(&40);
    desk.looks(5);
    assert!(desk.told().is_empty());
    desk.mac.end(40);
    desk.looks(10);
    assert_eq!(seconds(desk.told()[0].ended), (None, 10));
}

#[test]
fn a_restart_on_the_port_keeps_the_start_that_ended_and_a_process_that_is_back_goes() {
    let mut desk = Desk::new();
    desk.serves(40, "/repo", 5173);
    desk.looks(0);
    desk.mac.end(40);
    desk.serves(50, "/repo", 5173);
    desk.looks(5);
    assert_eq!(desk.ports(), [5173]);

    // The number again, for another process.
    desk.serves(40, "/repo", 6000);
    let key = started_at(40, 9_999);
    let birth = desk.mac.births.get_mut(&40).unwrap();
    *birth = Birth { key, ..*birth };
    desk.looks(10);
    assert_eq!(desk.ports(), [5173]);

    // A listing that missed it for once.
    desk.mac.end(40);
    desk.serves(40, "/repo", 5173);
    desk.looks(15);
    assert_eq!(desk.ports(), [6000], "the second one ended meanwhile");
}

#[test]
fn only_servers_in_this_repository_are_told() {
    let mut desk = Desk::new();
    desk.serves(40, "/repo", 5173);
    desk.serves(41, "/elsewhere/shop", 3000);
    // An app that listens is no server, wherever it runs.
    desk.mac.add(42, 1, "Sample", None, "/repo", 64);
    desk.mac.ports.insert(42, vec![4000]);
    let app = "/Applications/Sample.app/Contents/MacOS/Sample";
    desk.mac.executables.insert(42, app.into());
    // The agent's own port, and that of a server it started.
    let agent = Some(AgentTool::ClaudeCode);
    desk.mac.add(50, 1, "2.1.330", agent, "/repo", 300);
    desk.mac.ports.insert(50, vec![7777]);
    desk.mac.add(51, 50, "node", None, "/repo", 64);
    desk.mac.ports.insert(51, vec![5174]);
    desk.looks(0);
    for pid in [40, 41, 42, 50, 51] {
        desk.mac.end(pid);
    }
    desk.looks(5);
    let mut ports = desk.ports();
    ports.sort_unstable();
    assert_eq!(ports, [5173, 5174]);
}

#[test]
fn the_newest_five_are_told() {
    let mut desk = Desk::new();
    for n in 0..7_u16 {
        desk.serves(40 + u32::from(n), "/repo", 5000 + n);
    }
    desk.looks(0);
    for n in 0..7_u16 {
        desk.mac.end(40 + u32::from(n));
        desk.looks(i64::from(n) + 1);
    }
    assert_eq!(desk.ports(), [5006, 5005, 5004, 5003, 5002]);
    assert_eq!(desk.told().len(), MOST_TOLD);
}

#[test]
fn a_reading_two_asks_share_and_one_that_comes_late_change_nothing() {
    let mut desk = Desk::new();
    let empty = desk.load();
    desk.serves(40, "/repo", 5173);
    let running = desk.load();
    desk.ended.take(&running, None);
    desk.ended.take(&empty, None);
    assert!(desk.told().is_empty(), "an older look");
    desk.mac.end(40);
    let after = desk.load();
    desk.ended.take(&after, None);
    desk.ended.take(&after, None);
    assert_eq!(desk.ports(), [5173]);
}
