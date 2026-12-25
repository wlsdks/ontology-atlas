//! Which waits stood long enough to be told by a notice, each once. A wait is counted from when it was
//! first seen here, so one that stood before Atlas started has its whole time as well.

use std::collections::{BTreeSet, HashMap};
use std::time::{Duration, Instant};

use atlas_contract::Moment;
use control_tower::{Answer, Doing, Row, Standing};

/// A person who looks at the menu bar now and then has seen it by then.
const STANDS: Duration = Duration::from_mins(5);
/// A person who looks at Atlas is told once they no longer do, if it still waits then.
const LATER: Duration = Duration::from_mins(1);

/// A session that got its answer and asks anew has another wait.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct Wait {
    agent: String,
    is_for_leave: bool,
    since_ms: Option<i64>,
}

#[derive(Debug, Clone, Copy)]
struct Seen {
    due: Instant,
    is_told: bool,
}

#[derive(Debug, Default)]
pub(super) struct LongWaits(HashMap<Wait, Seen>);

impl LongWaits {
    /// Takes what is known now, and gives the keys of the projects in which a wait has become long.
    /// While its list is lost a wait is kept and not told: it may have been answered.
    pub(super) fn follow(
        &mut self,
        answer: &Answer,
        now: Instant,
        is_in_front: impl Fn() -> bool,
    ) -> BTreeSet<String> {
        let mut long = BTreeSet::new();
        let mut still = HashMap::new();
        for project in &answer.projects {
            for row in &project.rows {
                let Some(wait) = wait_of(row) else {
                    continue;
                };
                let unseen = Seen {
                    due: now + STANDS,
                    is_told: false,
                };
                let mut seen = self.0.get(&wait).copied().unwrap_or(unseen);
                let is_long = seen.due <= now;
                if is_long && !seen.is_told && row.standing == Standing::Now {
                    if is_in_front() {
                        seen.due = now + LATER;
                    } else {
                        seen.is_told = true;
                        long.insert(project.key.clone());
                    }
                }
                still.insert(wait, seen);
            }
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

fn wait_of(row: &Row) -> Option<Wait> {
    let is_for_leave = match row.doing {
        Doing::WaitsForLeave => true,
        Doing::WaitsForAnswer => false,
        Doing::Unclear | Doing::Failed | Doing::Works | Doing::Replied => return None,
    };
    Some(Wait {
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
        waits: LongWaits,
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
}
