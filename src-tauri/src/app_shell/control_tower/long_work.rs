//! Which sessions ended work that took long, each once. Work goes from the first look that saw the session at
//! it to the one that saw it rest, waits for the person included: they asked for it once, and hear of it once.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use control_tower::{Answer, Doing, Kind, Standing};

type Session = (Kind, String);

/// Work that is over.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::app_shell) struct Ended {
    /// The key of its project.
    pub(crate) project: String,
    pub(crate) agent: String,
    /// No more than it took: what ran before Atlas looked first is not known.
    pub(crate) took: Duration,
}

#[derive(Debug, Default)]
pub(super) struct LongWork(BTreeMap<Session, Instant>);

impl LongWork {
    /// Takes what is known now, and gives the work that ended since. Of a session that is gone nobody knows
    /// whether it finished. While its list is lost it counts as at work, and is told once the list is back.
    pub(super) fn follow(&mut self, answer: &Answer, now: Instant) -> Vec<Ended> {
        let mut ended = Vec::new();
        let mut still = BTreeMap::new();
        for project in &answer.projects {
            for row in &project.rows {
                let session = (row.kind, row.agent.clone());
                let began = self.0.get(&session).copied();
                let goes_on = match row.doing {
                    _ if row.standing != Standing::Now => began,
                    Doing::Works => Some(began.unwrap_or(now)),
                    Doing::WaitsForLeave | Doing::WaitsForAnswer | Doing::Unclear => began,
                    Doing::Failed => None,
                    Doing::Replied => {
                        ended.extend(began.map(|began| Ended {
                            project: project.key.clone(),
                            agent: row.agent.clone(),
                            took: now.saturating_duration_since(began),
                        }));
                        None
                    }
                };
                still.extend(goes_on.map(|began| (session, began)));
            }
        }
        self.0 = still;
        ended
    }
}

#[cfg(test)]
mod tests {
    use atlas_contract::Moment;
    use control_tower::{Agent, AgentId, NotRead, ProjectId, Source, Tower};

    use super::*;

    const LEAVE: Doing = Doing::WaitsForLeave;
    const WORKS: Doing = Doing::Works;
    const RESTS: Doing = Doing::Replied;

    struct Desk {
        tower: Tower,
        work: LongWork,
        start: Instant,
    }

    impl Desk {
        fn new() -> Self {
            let mut tower = Tower::default();
            tower.ask([source()]);
            let (work, start) = (LongWork::default(), Instant::now());
            Self { tower, work, start }
        }

        /// The sessions whose work ended by that minute, and the minutes it took.
        fn ended(&mut self, minute: u32, listed: Option<&[(&str, Doing)]>) -> Vec<(String, u64)> {
            let moment = Moment::at_epoch_ms(i64::from(minute) * 60_000).expect("a moment");
            let agents = listed.map(|listed| listed.iter().map(agent).collect());
            self.tower.read(&source(), agents.ok_or(NotRead), moment);
            let now = self.start + Duration::from_mins(1) * minute;
            let ended = self.work.follow(&self.tower.answer(), now);
            let told = ended.into_iter().map(|one| {
                assert_eq!(one.project, "shop");
                (one.agent, one.took.as_secs() / 60)
            });
            told.collect()
        }
    }

    fn source() -> Source {
        Source::Sessions {
            settings: "own".into(),
        }
    }

    fn agent((id, doing): &(&str, Doing)) -> Agent {
        Agent {
            id: AgentId((*id).into()),
            project: ProjectId {
                name: "shop".into(),
                key: "shop".into(),
            },
            title: None,
            place: "shop".into(),
            doing: *doing,
            is_in_background: false,
            is_from_before: false,
        }
    }

    #[test]
    fn work_that_ends_is_told_once_with_how_long_it_took() {
        let mut desk = Desk::new();
        assert!(
            desk.ended(0, Some(&[("1", RESTS), ("2", WORKS)]))
                .is_empty()
        );
        assert!(
            desk.ended(1, Some(&[("1", WORKS), ("2", WORKS)]))
                .is_empty()
        );
        let both = [("1", RESTS), ("2", RESTS)];
        assert_eq!(
            desk.ended(7, Some(&both)),
            [("1".into(), 6), ("2".into(), 7)]
        );
        assert!(desk.ended(60, Some(&both)).is_empty(), "a second notice");
    }

    #[test]
    fn a_wait_in_the_middle_does_not_begin_the_work_anew() {
        let mut desk = Desk::new();
        for (minute, doing) in [(0, WORKS), (3, LEAVE), (4, WORKS), (5, Doing::Unclear)] {
            assert!(desk.ended(minute, Some(&[("1", doing)])).is_empty());
        }
        assert_eq!(desk.ended(8, Some(&[("1", RESTS)])), [("1".into(), 8)]);
    }

    #[test]
    fn a_session_that_fails_goes_or_only_waited_finished_nothing() {
        let mut desk = Desk::new();
        desk.ended(0, Some(&[("1", WORKS), ("2", WORKS), ("3", LEAVE)]));
        let now = [("1", Doing::Failed), ("3", RESTS)];
        assert!(desk.ended(9, Some(&now)).is_empty());
        let now = [("1", RESTS), ("2", RESTS)];
        assert!(desk.ended(10, Some(&now)).is_empty(), "that work is over");
    }

    #[test]
    fn work_that_ends_while_the_list_is_lost_is_told_when_it_is_read_again() {
        let mut desk = Desk::new();
        desk.ended(0, Some(&[("1", WORKS)]));
        for minute in 1..5 {
            assert!(desk.ended(minute, None).is_empty());
        }
        assert_eq!(desk.ended(6, Some(&[("1", RESTS)])), [("1".into(), 6)]);
    }
}
