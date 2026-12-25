use std::path::PathBuf;

use machine_facts::AgentTool;

use super::*;
use crate::work_status::seeded_random::SeededRandom;

fn agent(pid: u32, started_at: i64, folder: &str) -> AgentProcess {
    AgentProcess {
        pid,
        tool: AgentTool::Codex,
        started_at: Some(started_at),
        folder: PathBuf::from(folder),
        stands_here: true,
        terminal: None,
    }
}

fn seen(at_work: Vec<AgentProcess>, running: &[(u32, i64)]) -> Seen {
    Seen {
        at_work,
        starts: running.iter().map(|(pid, at)| (*pid, Some(*at))).collect(),
        of_atlas: HashSet::new(),
    }
}

/// Listings of one computer, each some seconds after the first.
struct Listings {
    roll: Roll,
    began: Instant,
}

impl Listings {
    fn new() -> Self {
        Self {
            roll: Roll::new(),
            began: Instant::now(),
        }
    }

    fn after(&mut self, seconds: u64, seen: Seen) -> Agents {
        self.after_with(seconds, seen, |_| true)
    }

    fn after_with(&mut self, seconds: u64, seen: Seen, exists: fn(&Path) -> bool) -> Agents {
        let now = Moment {
            at: self.began + Duration::from_secs(seconds),
            epoch_ms: seconds.cast_signed() * 1000,
        };
        self.roll.after(seen, now, exists)
    }
}

fn folders(agents: &[AgentProcess]) -> Vec<String> {
    let folder = |agent: &AgentProcess| agent.folder.to_string_lossy().into_owned();
    agents.iter().map(folder).collect()
}

fn told(left: &[Left]) -> Vec<(u32, String, i64, Program)> {
    let one = |left: &Left| {
        let folder = left.agent.folder.to_string_lossy().into_owned();
        (left.agent.pid, folder, left.last_here_ms, left.program)
    };
    left.iter().map(one).collect()
}

#[test]
fn a_folder_is_credited_for_ninety_seconds_while_its_agent_runs() {
    let mut listings = Listings::new();
    let working = vec![agent(1, 100, "/wt/a"), agent(1, 100, "/wt/gone")];
    assert_eq!(
        listings.after(0, seen(working, &[(1, 100)])).at_work.len(),
        2
    );
    let paused = || seen(vec![], &[(1, 100)]);
    let later = listings.after_with(60, paused(), |folder| !folder.ends_with("gone"));
    assert_eq!(folders(&later.at_work), ["/wt/a"]);
    listings.after(80, seen(vec![agent(1, 100, "/wt/a")], &[(1, 100)]));
    let held = listings.after(169, paused());
    assert_eq!(
        (folders(&held.at_work), held.left),
        (vec!["/wt/a".into()], vec![])
    );
    let expired = listings.after(170, paused());
    assert_eq!(expired.at_work, []);
    assert_eq!(
        told(&expired.left),
        [(1, "/wt/a".into(), 80_000, Program::Running)]
    );
}

#[test]
fn a_program_has_ended_at_once_when_its_pid_is_gone_or_another_s_until_it_is_listed_again() {
    for running in [&[][..], &[(1, 999)]] {
        let mut listings = Listings::new();
        listings.after(0, seen(vec![agent(1, 100, "/wt/a")], &[(1, 100)]));
        let after = listings.after(2, seen(vec![], running));
        assert_eq!(after.at_work, []);
        assert_eq!(
            told(&after.left),
            [(1, "/wt/a".into(), 0, Program::Ended)],
            "{running:?}"
        );
        let again = listings.after(4, seen(vec![], &[(1, 100)]));
        assert_eq!(folders(&again.at_work), ["/wt/a"], "{running:?}");
    }
}

#[test]
fn a_start_that_was_not_read_ends_no_program() {
    let mut listings = Listings::new();
    listings.after(0, seen(vec![agent(1, 100, "/wt/a")], &[(1, 100)]));
    let unread = Seen {
        starts: [(1, None)].into(),
        ..seen(vec![], &[])
    };
    assert_eq!(folders(&listings.after(2, unread).at_work), ["/wt/a"]);
}

#[test]
fn an_agent_at_work_in_another_folder_has_left_none() {
    let mut listings = Listings::new();
    listings.after(0, seen(vec![agent(1, 100, "/wt/a")], &[(1, 100)]));
    let moved = listings.after(120, seen(vec![agent(1, 100, "/wt/b")], &[(1, 100)]));
    assert_eq!(folders(&moved.at_work), ["/wt/b"]);
    assert_eq!(moved.left, []);
    let ended = listings.after(130, seen(vec![], &[]));
    assert_eq!(
        told(&ended.left),
        [
            (1, "/wt/b".into(), 120_000, Program::Ended),
            (1, "/wt/a".into(), 0, Program::Ended),
        ]
    );
}

#[test]
fn a_program_found_to_run_under_an_atlas_conversation_is_no_agent_of_the_roll() {
    let mut listings = Listings::new();
    listings.after(0, seen(vec![agent(1, 100, "/wt/a")], &[(1, 100)]));
    let of_atlas = Seen {
        of_atlas: HashSet::from([1]),
        ..seen(vec![], &[(1, 100)])
    };
    assert_eq!(listings.after(2, of_atlas), Agents::default());
}

#[test]
fn a_table_that_is_no_listing_of_now_is_answered_with_what_the_last_one_told() {
    let mut listings = Listings::new();
    assert_eq!(listings.roll.last_told(), Agents::default());
    let working = vec![agent(1, 100, "/wt/a"), agent(2, 200, "/wt/b")];
    listings.after(0, seen(working, &[(1, 100), (2, 200)]));
    let told = listings.after(2, seen(vec![], &[(1, 100)]));
    assert_eq!((told.at_work.len(), told.left.len()), (1, 1));
    assert_eq!(listings.roll.last_told(), told);
}

#[test]
fn nobody_seen_at_work_goes_missing_and_only_a_program_that_ended_is_said_to() {
    let (mut said_ended, mut left_running) = (0, 0);
    for seed in 0..600 {
        let mut random = SeededRandom::of(seed);
        let mut listings = Listings::new();
        let mut seconds = 0;
        let mut running: Vec<(u32, i64)> = vec![];
        let mut worked: HashSet<(u32, i64)> = HashSet::new();
        for birth in 0..40 {
            seconds += [1, 5, 30, 100][random.below(4)];
            running.retain(|_| random.below(20) != 0);
            // Few numbers, so one is taken again often.
            let pid = u32::try_from(random.below(6)).expect("a small number");
            if running.iter().all(|(taken, _)| *taken != pid) {
                running.push((pid, birth));
            }
            let is_unread = random.below(4) == 0;
            if is_unread {
                continue;
            }
            let at_work: Vec<AgentProcess> = running
                .iter()
                .filter(|_| random.below(3) != 0)
                .map(|(pid, start)| agent(*pid, *start, &format!("/wt/{}", start % 3)))
                .collect();
            let key = |agent: &AgentProcess| (agent.pid, agent.started_at.expect("a start"));
            worked.extend(at_work.iter().map(key));
            let agents = listings.after(seconds, seen(at_work, &running));
            for left in &agents.left {
                let has_ended = left.program == Program::Ended;
                assert_eq!(
                    has_ended,
                    !running.contains(&key(&left.agent)),
                    "[I4] {seed}: only a program that ended is told as ended"
                );
                if has_ended {
                    said_ended += 1;
                } else {
                    left_running += 1;
                }
            }
            let at_work: HashSet<_> = agents.at_work.iter().map(key).collect();
            assert!(
                at_work.iter().all(|agent| running.contains(agent)),
                "{seed}"
            );
            let left: HashSet<_> = agents.left.iter().map(|left| key(&left.agent)).collect();
            assert!(at_work.is_disjoint(&left), "{seed}");
            assert_eq!(&at_work | &left, worked, "{seed}: someone went missing");
        }
    }
    assert!(said_ended > 0 && left_running > 0);
}

#[test]
fn only_the_last_sixty_four_to_leave_are_kept() {
    let mut listings = Listings::new();
    for pid in 0..70 {
        let working = vec![agent(pid, 1, "/wt/a")];
        listings.after(u64::from(pid), seen(working, &[(pid, 1)]));
    }
    let left = listings.after(100, seen(vec![], &[])).left;
    let pids: Vec<u32> = left.iter().map(|left| left.agent.pid).collect();
    assert_eq!(pids, (6..70).rev().collect::<Vec<_>>());
}
