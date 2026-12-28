//! What is seen of an agent at the work of a ticket, joined from two sources: the conversations of the tasks
//! Atlas started, and the sessions on this computer.

use std::path::{Path, PathBuf};

use crate::agent_sessions::for_tickets::{AgentSeen, AgentStands};
use atlas_contract::Moment;
use confined_files::is_same_folder;
use task_changes::TaskId;
use turn_engine::TalkStanding;

use super::row::AgentNow;

/// The conversation of a started task's agent, without a word of it.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct TalkNow {
    pub(crate) task: TaskId,
    pub(crate) stands: AgentStands,
    /// When the oldest question came that waits for the person.
    pub(crate) asked_at_ms: Option<i64>,
}

impl TalkNow {
    pub(crate) fn of(task: TaskId, stands: TalkStanding, asked_at: Option<Moment>) -> Self {
        Self {
            task,
            stands: match stands {
                TalkStanding::Works => AgentStands::Works,
                TalkStanding::Asks | TalkStanding::AsksElsewhere => AgentStands::WaitsForThePerson,
                TalkStanding::NoTurn
                | TalkStanding::Answered
                | TalkStanding::Stopped
                | TalkStanding::Failed
                | TalkStanding::Unknown
                | TalkStanding::Ended => AgentStands::Rests,
            },
            asked_at_ms: asked_at.map(Moment::epoch_ms),
        }
    }
}

/// What the background look saw of the agents of one repository.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct AgentsSeen {
    /// `None` where this computer does not tell.
    pub(super) sessions: Option<Vec<AgentSeen>>,
    /// When an agent was last at work in each worktree, also one that is gone since.
    worked: Vec<(PathBuf, Moment)>,
    /// Each task on the list whose worktree is there.
    pub(super) tasks: Vec<(TaskId, PathBuf)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct AtWork {
    pub(super) now: AgentNow,
    pub(super) waiting_since: Option<Moment>,
    pub(super) task: Option<TaskId>,
    /// When an agent was last at work there, as far as that was seen.
    pub(super) worked_at: Option<Moment>,
}

impl AgentsSeen {
    /// What was read at `now`. The times are told to the minute, so that an agent at work is not another
    /// answer at every look.
    pub(super) fn follow(&mut self, mut sessions: Vec<AgentSeen>, now: Option<Moment>) {
        for one in &mut sessions {
            let works_now = now.filter(|_| one.stands == AgentStands::Works);
            one.worked_at = one.worked_at.max(works_now).and_then(to_the_minute);
            let Some(at) = one.worked_at else {
                continue;
            };
            let mut worked = self.worked.iter_mut();
            match worked.find(|(folder, _)| *folder == one.worktree) {
                Some((_, last)) => *last = at.max(*last),
                None => self.worked.push((one.worktree.clone(), at)),
            }
        }
        self.sessions = Some(sessions);
    }

    pub(super) fn task_in(&self, folder: &Path) -> Option<&TaskId> {
        let mut tasks = self.tasks.iter();
        tasks
            .find(|(_, at)| is_same_folder(at, folder))
            .map(|(task, _)| task)
    }

    /// `folder` is the worktree the work stands in now, and `None` where it stands in none.
    pub(super) fn at_work(&self, folder: Option<&Path>, talks: &[TalkNow]) -> AtWork {
        let Some(folder) = folder else {
            return AtWork {
                now: AgentNow::NobodySeen,
                waiting_since: None,
                task: None,
                worked_at: None,
            };
        };
        let task = self.task_in(folder);
        let talks = talks.iter().filter(|talk| Some(&talk.task) == task);
        let asked = talks.clone().filter_map(|talk| talk.asked_at_ms).min();
        let sessions = self.sessions.iter().flatten();
        let here = sessions.filter(|one| is_same_folder(&one.worktree, folder));
        let seen: Vec<AgentStands> = here
            .map(|one| one.stands)
            .chain(talks.map(|talk| talk.stands))
            .collect();
        let now = if seen.contains(&AgentStands::WaitsForThePerson) {
            AgentNow::WaitsForYou
        } else if seen.contains(&AgentStands::Works) {
            AgentNow::Works
        } else if self.sessions.is_none() || seen.contains(&AgentStands::NotTold) {
            AgentNow::NotKnown
        } else {
            AgentNow::NobodySeen
        };
        let mut worked = self.worked.iter();
        let worked = worked.find(|(at, _)| is_same_folder(at, folder));
        AtWork {
            now,
            worked_at: worked.map(|(_, at)| *at),
            waiting_since: asked
                .filter(|_| now == AgentNow::WaitsForYou)
                .and_then(Moment::at_epoch_ms),
            task: task.cloned(),
        }
    }
}

fn to_the_minute(at: Moment) -> Option<Moment> {
    Moment::at_epoch_ms(at.epoch_ms() - at.epoch_ms().rem_euclid(60_000))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(sessions: Option<&[(&str, AgentStands)]>) -> AgentsSeen {
        let place = |(folder, stands): &(&str, AgentStands)| AgentSeen {
            worktree: PathBuf::from(folder),
            stands: *stands,
            worked_at: None,
        };
        AgentsSeen {
            sessions: sessions.map(|all| all.iter().map(place).collect()),
            tasks: vec![(TaskId("one".into()), "/wt/pay".into())],
            ..AgentsSeen::default()
        }
    }

    fn talk(task: &str, stands: TalkStanding, asked_at_ms: Option<i64>) -> TalkNow {
        let asked_at = asked_at_ms.and_then(Moment::at_epoch_ms);
        TalkNow::of(TaskId(task.into()), stands, asked_at)
    }

    #[track_caller]
    fn assert_now(seen: &AgentsSeen, folder: Option<&str>, talks: &[TalkNow], now: AgentNow) {
        assert_eq!(seen.at_work(folder.map(Path::new), talks).now, now);
    }

    #[test]
    fn an_agent_is_seen_by_its_worktree_and_one_that_waits_is_said_first() {
        let sessions = [
            ("/wt/pay", AgentStands::Works),
            ("/wt/pay", AgentStands::WaitsForThePerson),
            ("/wt/card", AgentStands::Works),
            ("/wt/tax", AgentStands::Rests),
            ("/wt/codex", AgentStands::NotTold),
        ];
        let seen = seen(Some(&sessions));
        assert_now(&seen, Some("/wt/pay"), &[], AgentNow::WaitsForYou);
        assert_now(&seen, Some("/wt/card"), &[], AgentNow::Works);
        assert_now(&seen, Some("/wt/tax"), &[], AgentNow::NobodySeen);
        assert_now(&seen, Some("/wt/codex"), &[], AgentNow::NotKnown);
        assert_now(&seen, Some("/wt/other"), &[], AgentNow::NobodySeen);
        assert_now(&seen, None, &[], AgentNow::NobodySeen);
    }

    #[test]
    fn without_the_list_of_sessions_only_a_started_task_tells() {
        let seen = seen(None);
        assert_now(&seen, Some("/wt/card"), &[], AgentNow::NotKnown);
        let works = [talk("one", TalkStanding::Works, None)];
        assert_now(&seen, Some("/wt/pay"), &works, AgentNow::Works);
        assert_now(&seen, Some("/wt/card"), &works, AgentNow::NotKnown);
        // Its own agent rests, and another one there would not be seen.
        let rests = [talk("one", TalkStanding::Answered, None)];
        assert_now(&seen, Some("/wt/pay"), &rests, AgentNow::NotKnown);
    }

    #[test]
    fn a_question_of_a_started_task_says_since_when_it_waits() {
        let asks = [
            talk("one", TalkStanding::Asks, Some(9_000)),
            talk("one", TalkStanding::AsksElsewhere, Some(4_000)),
            talk("two", TalkStanding::Asks, Some(1_000)),
        ];
        let at = seen(Some(&[])).at_work(Some(Path::new("/wt/pay")), &asks);
        assert_eq!(at.now, AgentNow::WaitsForYou);
        assert_eq!(at.waiting_since.map(Moment::epoch_ms), Some(4_000));
        assert_eq!(at.task, Some(TaskId("one".into())));
    }

    #[test]
    fn the_last_work_seen_in_a_worktree_stays_known_once_its_agent_is_gone() {
        let at = |minute: Option<i64>| Moment::at_epoch_ms(minute? * 60_000 + 30_000);
        let used = |stands, minute| AgentSeen {
            worktree: "/wt/pay".into(),
            stands,
            worked_at: at(minute),
        };
        let mut seen = AgentsSeen::default();
        let worked_at = |seen: &AgentsSeen| {
            let at = seen.at_work(Some(Path::new("/wt/pay")), &[]).worked_at;
            at.map(|at| at.epoch_ms() / 60_000)
        };
        assert_eq!(worked_at(&seen), None);
        for (stands, used_at, read_at, last) in [
            (AgentStands::Rests, None, 3, None),
            (AgentStands::Rests, Some(4), 5, Some(4)),
            (AgentStands::Works, None, 9, Some(9)),
            (AgentStands::NotTold, Some(4), 10, Some(9)),
        ] {
            seen.follow(vec![used(stands, used_at)], at(Some(read_at)));
            assert_eq!(worked_at(&seen), last);
        }
        seen.follow(Vec::new(), at(Some(11)));
        assert_eq!(worked_at(&seen), Some(9));
        assert_eq!(
            seen.at_work(Some(Path::new("/wt/card")), &[]).worked_at,
            None
        );
    }
}
