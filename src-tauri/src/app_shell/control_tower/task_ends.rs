//! Which tasks of Atlas ended their work, each end once. Their agents tell of each turn themselves, so the
//! shortest counts too, and one that no session list names.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use atlas_contract::Moment;

use crate::app_shell::asks_of_tasks::{AgentNow, TaskDoing};

/// One turn's end is often the next one's start, as where a message waits.
const SETTLES: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::app_shell) struct TaskEnd {
    /// The id of its task.
    pub(crate) task: String,
    pub(crate) terminal: String,
    /// Waits for the person included. Zero where the work was over before anybody saw it run.
    pub(crate) took: Duration,
}

#[derive(Debug)]
struct Seen {
    task: String,
    began: Option<Instant>,
    /// Of the last turn that is over.
    ended_at: Option<Moment>,
    /// An end not told yet: when it came, and how long the work took.
    untold: Option<(Instant, Duration)>,
}

/// By its terminal.
#[derive(Debug, Default)]
pub(super) struct TaskEnds(BTreeMap<String, Seen>);

impl TaskEnds {
    /// Takes how each stands now. What an agent had ended before it was first heard here is no news.
    pub(super) fn hears(&mut self, agents: Vec<AgentNow>, now: Instant) {
        let mut before = std::mem::take(&mut self.0);
        for agent in agents {
            let mut seen = before.remove(&agent.terminal).unwrap_or(Seen {
                task: agent.task,
                began: None,
                ended_at: agent.turn_ended_at,
                untold: None,
            });
            match agent.doing {
                TaskDoing::Works => {
                    seen.began.get_or_insert(now);
                    seen.untold = None;
                }
                TaskDoing::Asks | TaskDoing::WaitsInItsTerminal { .. } => {}
                TaskDoing::Rests => seen.began = None,
                TaskDoing::Finished => {
                    let is_new = agent.turn_ended_at != seen.ended_at;
                    if seen.began.is_some() || is_new {
                        let took = seen
                            .began
                            .take()
                            .map_or(Duration::ZERO, |began| now.saturating_duration_since(began));
                        seen.untold = Some((now, took));
                    }
                }
                TaskDoing::Other => (seen.began, seen.untold) = (None, None),
            }
            seen.ended_at = agent.turn_ended_at.or(seen.ended_at);
            self.0.insert(agent.terminal, seen);
        }
    }

    /// Those that stayed ended.
    pub(super) fn settled(&mut self, now: Instant) -> Vec<TaskEnd> {
        let told = self.0.iter_mut().filter_map(|(terminal, seen)| {
            let (_, took) = seen.untold.take_if(|(at, _)| *at + SETTLES <= now)?;
            Some(TaskEnd {
                task: seen.task.clone(),
                terminal: terminal.clone(),
                took,
            })
        });
        told.collect()
    }

    pub(super) fn due_at(&self) -> Option<Instant> {
        let untold = self.0.values().filter_map(|seen| seen.untold);
        untold.map(|(at, _)| at + SETTLES).min()
    }

    /// The terminals whose agents tell of themselves.
    pub(super) fn terminals(&self) -> impl Iterator<Item = &str> {
        self.0.keys().map(String::as_str)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Desk {
        ends: TaskEnds,
        start: Instant,
    }

    impl Desk {
        fn new() -> Self {
            let (ends, start) = (TaskEnds::default(), Instant::now());
            Self { ends, start }
        }

        fn hears(&mut self, second: u64, doing: TaskDoing, ended_at: Option<i64>) {
            let agent = AgentNow {
                task: "login".into(),
                terminal: "t1".into(),
                doing,
                turn_ended_at: ended_at.map(|at| Moment::at_epoch_ms(at).unwrap()),
            };
            let now = self.start + Duration::from_secs(second);
            self.ends.hears(vec![agent], now);
        }

        /// How many seconds each work took that is told now.
        fn told(&mut self, second: u64) -> Vec<u64> {
            let told = self.ends.settled(self.start + Duration::from_secs(second));
            told.iter().map(|one| one.took.as_secs()).collect()
        }
    }

    #[test]
    fn a_task_that_worked_for_seconds_is_told_once() {
        let mut desk = Desk::new();
        desk.hears(0, TaskDoing::Works, None);
        desk.hears(8, TaskDoing::Finished, Some(8));
        assert!(desk.told(9).is_empty(), "it may go on");
        assert_eq!(
            desk.ends.due_at(),
            Some(desk.start + Duration::from_secs(11))
        );
        assert_eq!(desk.told(11), [8]);
        desk.hears(12, TaskDoing::Finished, Some(8));
        assert!(desk.told(60).is_empty(), "a second notice");
        assert_eq!(desk.ends.due_at(), None);
    }

    #[test]
    fn one_that_rests_right_after_its_end_is_told_and_one_that_was_stopped_is_not() {
        let mut desk = Desk::new();
        desk.hears(0, TaskDoing::Works, None);
        desk.hears(5, TaskDoing::Finished, Some(5));
        desk.hears(6, TaskDoing::Rests, None);
        assert_eq!(desk.told(8), [5]);
        desk.hears(9, TaskDoing::Works, None);
        desk.hears(12, TaskDoing::Rests, None);
        assert!(desk.told(60).is_empty());
    }

    #[test]
    fn a_turn_that_begins_right_after_another_is_one_end() {
        let mut desk = Desk::new();
        desk.hears(0, TaskDoing::Works, None);
        desk.hears(5, TaskDoing::Finished, Some(5));
        desk.hears(6, TaskDoing::Works, None);
        assert!(desk.told(20).is_empty());
        desk.hears(30, TaskDoing::Asks, None);
        desk.hears(40, TaskDoing::Finished, Some(40));
        assert_eq!(desk.told(43), [34]);
    }

    #[test]
    fn a_turn_so_short_that_nobody_saw_it_run_is_told() {
        let mut desk = Desk::new();
        desk.hears(0, TaskDoing::Other, None);
        desk.hears(4, TaskDoing::Finished, Some(4));
        assert_eq!(desk.told(7), [0]);
        desk.hears(9, TaskDoing::Finished, Some(9));
        assert_eq!(desk.told(12), [0]);
    }

    #[test]
    fn what_ended_before_it_was_heard_or_was_stopped_is_no_news() {
        let mut desk = Desk::new();
        desk.hears(0, TaskDoing::Finished, Some(0));
        desk.hears(1, TaskDoing::Finished, Some(0));
        assert!(desk.told(9).is_empty());
        desk.hears(10, TaskDoing::Works, Some(0));
        desk.hears(20, TaskDoing::Other, Some(20));
        assert!(desk.told(30).is_empty());
        desk.ends.hears(vec![], desk.start);
        assert_eq!(desk.ends.terminals().count(), 0);
    }
}
