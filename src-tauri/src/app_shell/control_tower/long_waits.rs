//! Which waits stood long enough to be told by a notice, each once. A wait is counted from when it was
//! first seen here, so one that stood before Atlas started has its whole time as well.

use std::collections::{BTreeSet, HashMap};
use std::hash::Hash;
use std::time::{Duration, Instant};

use atlas_contract::Moment;
use control_tower::{Answer, Doing, Row, Standing};

use crate::app_shell::asks_of_tasks::{AgentNow, TaskDoing, TerminalWish};

/// A person who looks at the menu bar now and then has seen it by then.
const STANDS: Duration = Duration::from_mins(5);
/// A person who looks at Atlas is told once they no longer do, if it still waits then.
const LATER: Duration = Duration::from_mins(1);

/// A session that got its answer and asks anew has another wait.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(super) struct SessionWait {
    /// The key of its project.
    project: String,
    agent: String,
    is_for_leave: bool,
    since_ms: Option<i64>,
}

#[derive(Debug, Clone, Copy)]
struct Seen {
    due: Instant,
    is_told: bool,
}

/// By the wait.
#[derive(Debug)]
pub(super) struct LongWaits<Wait>(HashMap<Wait, Seen>);

impl<Wait> Default for LongWaits<Wait> {
    fn default() -> Self {
        Self(HashMap::new())
    }
}

impl LongWaits<SessionWait> {
    /// Takes what is known now, and gives the keys of the projects in which a wait has become long.
    /// While its list is lost a wait is kept and not told: it may have been answered.
    pub(super) fn follow(
        &mut self,
        answer: &Answer,
        now: Instant,
        is_in_front: impl Fn() -> bool,
    ) -> BTreeSet<String> {
        let waits = answer.projects.iter().flat_map(|project| {
            let waits = project.rows.iter();
            waits.filter_map(|row| Some((wait_of(&project.key, row)?, row.standing)))
        });
        let waits = waits.map(|(wait, standing)| (wait, standing == Standing::Now));
        let long = self.become_long(waits, now, is_in_front).into_iter();
        long.map(|wait| wait.project).collect()
    }
}

/// Of the agent of a task that only its terminal hears.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(super) struct TerminalWait {
    /// The id of its task.
    pub(super) task: String,
    terminal: String,
    pub(super) wish: TerminalWish,
    since_ms: Option<i64>,
}

impl LongWaits<TerminalWait> {
    /// The same of agents, those that have become long now.
    pub(super) fn follow_agents(
        &mut self,
        agents: &[AgentNow],
        now: Instant,
        is_in_front: impl Fn() -> bool,
    ) -> Vec<TerminalWait> {
        let waits = agents.iter().filter_map(|agent| match agent.doing {
            TaskDoing::WaitsInItsTerminal { wish, since } => Some(TerminalWait {
                task: agent.task.clone(),
                terminal: agent.terminal.clone(),
                wish,
                since_ms: since.map(Moment::epoch_ms),
            }),
            _ => None,
        });
        self.become_long(waits.map(|wait| (wait, true)), now, is_in_front)
    }
}

impl<Wait: Clone + Eq + Hash> LongWaits<Wait> {
    /// Each wait, and whether it is known to stand now.
    fn become_long(
        &mut self,
        waits: impl Iterator<Item = (Wait, bool)>,
        now: Instant,
        is_in_front: impl Fn() -> bool,
    ) -> Vec<Wait> {
        let (mut long, mut still) = (Vec::new(), HashMap::new());
        for (wait, is_known) in waits {
            let unseen = Seen {
                due: now + STANDS,
                is_told: false,
            };
            let mut seen = self.0.get(&wait).copied().unwrap_or(unseen);
            let is_long = seen.due <= now;
            if is_long && !seen.is_told && is_known {
                if is_in_front() {
                    seen.due = now + LATER;
                } else {
                    seen.is_told = true;
                    long.push(wait.clone());
                }
            }
            still.insert(wait, seen);
        }
        self.0 = still;
        long
    }

    /// When the next wait becomes long. One that is already is told as soon as its list is read again.
    pub(super) fn due_at(&self, now: Instant) -> Option<Instant> {
        let untold = self.0.values().filter(|seen| !seen.is_told);
        let ends = untold.map(|seen| seen.due);
        ends.filter(|end| *end > now).min()
    }
}

fn wait_of(project: &str, row: &Row) -> Option<SessionWait> {
    let is_for_leave = match row.doing {
        Doing::WaitsForLeave => true,
        Doing::WaitsForAnswer => false,
        Doing::Unclear | Doing::Failed | Doing::Works | Doing::Replied => return None,
    };
    Some(SessionWait {
        project: project.to_owned(),
        agent: row.agent.clone(),
        is_for_leave,
        since_ms: row.since_at.map(Moment::epoch_ms),
    })
}

#[cfg(test)]
mod tests {
    use control_tower::{Agent, AgentId, NotRead, ProjectId, Source, Tower};

    use super::*;

    const MINUTE: Duration = Duration::from_mins(1);

    struct Desk {
        tower: Tower,
        waits: LongWaits<SessionWait>,
        start: Instant,
        minute: u32,
        is_in_front: bool,
    }

    impl Desk {
        fn new() -> Self {
            let mut tower = Tower::default();
            tower.ask([source()]);
            Self {
                tower,
                waits: LongWaits::default(),
                start: Instant::now(),
                minute: 0,
                is_in_front: false,
            }
        }

        /// What is told in that minute, with these sessions listed.
        fn told(&mut self, minute: u32, sessions: Option<&[(&str, &str, Doing)]>) -> Vec<String> {
            self.minute = minute;
            let moment = Moment::at_epoch_ms(i64::from(minute) * 60_000).expect("a moment");
            let agents = sessions.map(|sessions| sessions.iter().map(agent).collect());
            self.tower.read(&source(), agents.ok_or(NotRead), moment);
            let answer = self.tower.answer();
            let (now, is_in_front) = (self.now(), self.is_in_front);
            let long = self.waits.follow(&answer, now, || is_in_front);
            long.into_iter().collect()
        }

        fn now(&self) -> Instant {
            self.start + MINUTE * self.minute
        }
    }

    fn source() -> Source {
        Source::Sessions {
            settings: "own".into(),
        }
    }

    fn agent((id, project, doing): &(&str, &str, Doing)) -> Agent {
        Agent {
            id: AgentId((*id).into()),
            project: ProjectId {
                name: (*project).into(),
                key: (*project).into(),
            },
            title: None,
            place: (*project).into(),
            doing: *doing,
            is_in_background: false,
            is_from_before: false,
        }
    }

    const LEAVE: Doing = Doing::WaitsForLeave;

    #[test]
    fn a_wait_of_five_minutes_is_told_once_with_its_project() {
        let mut desk = Desk::new();
        let waits = [("1", "shop", LEAVE), ("2", "atlas", Doing::Works)];
        assert!(desk.told(0, Some(&waits)).is_empty());
        assert_eq!(desk.waits.due_at(desk.now()), Some(desk.start + STANDS));
        assert!(desk.told(4, Some(&waits)).is_empty());
        assert_eq!(desk.told(5, Some(&waits)), ["shop"]);
        assert_eq!(desk.waits.due_at(desk.now()), None);
        assert!(desk.told(60, Some(&waits)).is_empty(), "a second notice");
    }

    #[test]
    fn a_wait_that_got_its_answer_is_forgotten_and_the_next_one_has_its_own_time() {
        let mut desk = Desk::new();
        desk.told(0, Some(&[("1", "shop", LEAVE)]));
        assert!(
            desk.told(4, Some(&[("1", "shop", Doing::Works)]))
                .is_empty()
        );
        assert_eq!(desk.waits.due_at(desk.now()), None);
        assert!(desk.told(6, Some(&[("1", "shop", LEAVE)])).is_empty());
        assert!(desk.told(10, Some(&[("1", "shop", LEAVE)])).is_empty());
        assert_eq!(desk.told(11, Some(&[("1", "shop", LEAVE)])), ["shop"]);
    }

    #[test]
    fn an_answer_between_two_looks_begins_a_new_wait() {
        let mut desk = Desk::new();
        desk.told(0, Some(&[("1", "shop", LEAVE)]));
        assert!(
            desk.told(5, Some(&[("1", "shop", Doing::WaitsForAnswer)]))
                .is_empty()
        );
        assert_eq!(
            desk.told(10, Some(&[("1", "shop", Doing::WaitsForAnswer)])),
            ["shop"]
        );
    }

    #[test]
    fn a_wait_on_a_lost_list_is_told_when_the_list_is_read_again() {
        let mut desk = Desk::new();
        let waits = [("1", "shop", LEAVE)];
        desk.told(0, Some(&waits));
        desk.told(3, None);
        assert!(desk.told(4, None).is_empty());
        assert!(desk.told(6, None).is_empty(), "it may have been answered");
        assert_eq!(desk.waits.due_at(desk.now()), None, "it would never rest");
        assert_eq!(desk.told(7, Some(&waits)), ["shop"]);
    }

    #[test]
    fn a_person_who_looks_at_atlas_is_told_once_they_turn_away() {
        let mut desk = Desk::new();
        let waits = [("1", "shop", LEAVE)];
        desk.told(0, Some(&waits));
        desk.is_in_front = true;
        assert!(desk.told(5, Some(&waits)).is_empty());
        assert_eq!(desk.waits.due_at(desk.now()), Some(desk.now() + LATER));
        desk.is_in_front = false;
        assert_eq!(desk.told(6, Some(&waits)), ["shop"]);
        assert!(desk.told(7, Some(&waits)).is_empty());
    }

    #[test]
    fn two_that_become_long_together_in_one_project_are_one_notice() {
        let mut desk = Desk::new();
        let waits = [
            ("1", "shop", LEAVE),
            ("2", "shop", LEAVE),
            ("3", "atlas", LEAVE),
        ];
        desk.told(0, Some(&waits));
        assert_eq!(desk.told(5, Some(&waits)), ["atlas", "shop"]);
    }

    #[test]
    fn an_agent_that_waits_in_its_terminal_alone_is_told_once_and_anew_for_another_question() {
        let start = Instant::now();
        let mut waits = LongWaits::default();
        let mut told = |minute: u32, doing| {
            let agent = AgentNow {
                task: "login".into(),
                terminal: "t1".into(),
                doing,
                turn_ended_at: None,
            };
            let long = waits.follow_agents(&[agent], start + MINUTE * minute, || false);
            long.into_iter().map(|one| one.wish).collect::<Vec<_>>()
        };
        let asks = |wish, second| TaskDoing::WaitsInItsTerminal {
            wish,
            since: Some(Moment::at_epoch_ms(second).unwrap()),
        };
        let leave = asks(TerminalWish::Leave, 0);
        assert!(told(0, leave).is_empty());
        assert_eq!(told(5, leave), [TerminalWish::Leave]);
        assert!(told(30, leave).is_empty(), "a second notice");
        assert!(told(31, asks(TerminalWish::Leave, 9)).is_empty());
        assert_eq!(
            told(36, asks(TerminalWish::Leave, 9)),
            [TerminalWish::Leave]
        );
        assert!(told(37, TaskDoing::Works).is_empty());
    }
}
