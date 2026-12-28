//! What is seen of an agent at the work of a ticket, joined from two sources: the conversations of the tasks
//! Atlas started, and the sessions on this computer.

use std::path::{Path, PathBuf};

use atlas_contract::Moment;
use confined_files::is_same_folder;
use session_reading::agent_sessions::for_tickets::AgentStands;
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
    pub(super) sessions: Option<Vec<(PathBuf, AgentStands)>>,
    /// Each task on the list whose worktree is there.
    pub(super) tasks: Vec<(TaskId, PathBuf)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct AtWork {
    pub(super) now: AgentNow,
    pub(super) waiting_since: Option<Moment>,
    pub(super) task: Option<TaskId>,
}

impl AgentsSeen {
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
            };
        };
        let task = self.task_in(folder);
        let talks = talks.iter().filter(|talk| Some(&talk.task) == task);
        let asked = talks.clone().filter_map(|talk| talk.asked_at_ms).min();
        let sessions = self.sessions.iter().flatten();
        let here = sessions.filter(|(at, _)| is_same_folder(at, folder));
        let seen: Vec<AgentStands> = here
            .map(|(_, stands)| *stands)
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
        AtWork {
            now,
            waiting_since: asked
                .filter(|_| now == AgentNow::WaitsForYou)
                .and_then(Moment::at_epoch_ms),
            task: task.cloned(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(sessions: Option<&[(&str, AgentStands)]>) -> AgentsSeen {
        let place = |(folder, stands): &(&str, AgentStands)| (PathBuf::from(folder), *stands);
        AgentsSeen {
            sessions: sessions.map(|all| all.iter().map(place).collect()),
            tasks: vec![(TaskId("one".into()), "/wt/pay".into())],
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
}
