//! The started tasks as rows, from what their agents tell: no session list is read on Windows, so a
//! session outside Atlas stands in none.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use atlas_contract::Moment;

use crate::app_shell::asks_of_tasks::{AgentNow, Task, TaskDoing, TasksNow};
use crate::app_shell::outside_window::sessions::{OfTask, Session, Shown, State, Statement, Wish};
use crate::app_shell::outside_window::spelled_out::on_one_line;

/// By its terminal, what each does and since when it was seen to.
#[derive(Debug, Default)]
pub(super) struct Tasks(BTreeMap<String, (TaskDoing, Moment)>);

impl Tasks {
    /// `named`: the task of an id, unless it is gone from Atlas.
    pub(super) fn shown(
        &mut self,
        tasks: &TasksNow,
        named: impl Fn(&str) -> Option<Arc<Task>>,
        now: Moment,
    ) -> Shown {
        let mut shown = Shown {
            waits: asking(tasks),
            statement: None,
            others: vec![],
            works: vec![],
            idle: vec![],
            sessions: BTreeMap::new(),
            leaves: false,
        };
        let mut before = std::mem::take(&mut self.0);
        for agent in &tasks.agents {
            let since = before
                .remove(&agent.terminal)
                .filter(|(doing, _)| *doing == agent.doing)
                .map_or(now, |(_, since)| since);
            self.0.insert(agent.terminal.clone(), (agent.doing, since));
            let holds_its_request = |one: &Session| one.agent == agent.terminal;
            if shown.waits.iter().any(holds_its_request) {
                continue;
            }
            let Some(task) = named(&agent.task) else {
                continue;
            };
            let row = |state, since| row(&task, &agent.terminal, state, Some(since), vec![]);
            match agent.doing {
                TaskDoing::Works => shown.works.push(row(State::Works, since)),
                // It asks where Atlas holds no request, as with a question in its own terminal.
                TaskDoing::Asks => shown.waits.push(row(State::Waits(Wish::Answer), since)),
                TaskDoing::Finished => shown.idle.push(row(State::Idle, ended(agent, since))),
                TaskDoing::Failed => shown.others.push(row(State::Failed, ended(agent, since))),
                TaskDoing::Other => {}
            }
        }
        shown.waits.sort_by_key(|one| one.since_at);
        for group in [&mut shown.others, &mut shown.works, &mut shown.idle] {
            group.sort_by_key(|one| std::cmp::Reverse(one.since_at));
        }
        let is_calm = shown.waits.is_empty() && shown.others.is_empty();
        shown.statement = is_calm.then_some(Statement::Calm);
        shown
    }
}

/// One row for each terminal, which may ask for several things at once.
fn asking(tasks: &TasksNow) -> Vec<Session> {
    let mut rows: Vec<Session> = vec![];
    for request in &tasks.requests {
        let ask = (request.id.clone(), request.asked_at);
        let same = rows.iter_mut().find(|row| row.agent == request.terminal);
        if let Some(of_task) = same.and_then(|row| row.task.as_mut()) {
            of_task.asks.push(ask);
        } else {
            rows.push(row(
                &request.task,
                &request.terminal,
                State::Waits(Wish::Leave),
                request.asked_at,
                vec![ask],
            ));
        }
    }
    rows
}

fn ended(agent: &AgentNow, seen: Moment) -> Moment {
    agent.turn_ended_at.unwrap_or(seen)
}

fn row(
    task: &Task,
    terminal: &str,
    state: State,
    since_at: Option<Moment>,
    asks: Vec<(String, Option<Moment>)>,
) -> Session {
    Session {
        agent: terminal.to_owned(),
        project: on_one_line(&name_of(&task.repository)),
        worktree: Some(on_one_line(&task.name)),
        state,
        since_at,
        is_in_background: false,
        lives: None,
        task: Some(OfTask {
            id: task.id.clone(),
            terminal: terminal.to_owned(),
            folder: on_one_line(&name_of(&task.folder)),
            repository: task.repository.clone(),
            asks,
        }),
    }
}

fn name_of(folder: &Path) -> String {
    let name = folder.file_name().unwrap_or(folder.as_os_str());
    name.to_string_lossy().into_owned()
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use crate::app_shell::asks_of_tasks::Request;

    pub(in crate::app_shell::taskbar) fn at(minute: i64) -> Moment {
        Moment::at_epoch_ms(minute * 60_000).expect("a time of a test")
    }

    pub(in crate::app_shell::taskbar) fn task(id: &str) -> Arc<Task> {
        Arc::new(Task {
            id: id.into(),
            name: id.into(),
            folder: format!("/code/.worktrees/{id}").into(),
            repository: "/code/shop".into(),
        })
    }

    pub(in crate::app_shell::taskbar) fn agent(id: &str, doing: TaskDoing) -> AgentNow {
        AgentNow {
            task: id.into(),
            terminal: id.into(),
            doing,
            turn_ended_at: None,
        }
    }

    pub(in crate::app_shell::taskbar) fn request(id: &str, minute: i64) -> Request {
        Request {
            id: format!("{id} at {minute}"),
            terminal: id.into(),
            asked_at: Some(at(minute)),
            task: task(id),
        }
    }

    fn names(rows: &[Session]) -> Vec<&str> {
        rows.iter().map(|one| one.agent.as_str()).collect()
    }

    #[test]
    fn each_task_stands_once_by_what_its_agent_does() {
        let tasks = TasksNow {
            requests: vec![request("checkout", 3), request("checkout", 4)],
            agents: vec![
                agent("checkout", TaskDoing::Asks),
                agent("question", TaskDoing::Asks),
                agent("search", TaskDoing::Works),
                agent("footer", TaskDoing::Finished),
                agent("prices", TaskDoing::Failed),
                agent("stopped", TaskDoing::Other),
            ],
        };
        let shown = Tasks::default().shown(&tasks, |id| Some(task(id)), at(9));
        assert_eq!(names(&shown.waits), ["checkout", "question"]);
        assert_eq!(shown.waits[0].state, State::Waits(Wish::Leave));
        assert_eq!(shown.waits[1].state, State::Waits(Wish::Answer));
        let asks = shown.waits[0].task.as_ref().map(|task| task.asks.len());
        assert_eq!(asks, Some(2));
        assert_eq!(names(&shown.works), ["search"]);
        assert_eq!(names(&shown.idle), ["footer"]);
        assert_eq!(names(&shown.others), ["prices"]);
        assert_eq!(shown.statement, None);
    }

    #[test]
    fn work_is_told_since_it_was_first_seen_and_an_end_since_it_came() {
        let mut tasks = Tasks::default();
        let mut now = TasksNow {
            requests: vec![],
            agents: vec![agent("search", TaskDoing::Works)],
        };
        let named = |id: &str| Some(task(id));
        tasks.shown(&now, named, at(1));
        let later = tasks.shown(&now, named, at(5));
        assert_eq!(later.works[0].since_at, Some(at(1)));
        assert_eq!(later.statement, Some(Statement::Calm));
        now.agents[0].doing = TaskDoing::Finished;
        now.agents[0].turn_ended_at = Some(at(6));
        let ended = tasks.shown(&now, named, at(8));
        assert_eq!(ended.idle[0].since_at, Some(at(6)));
    }

    #[test]
    fn a_task_that_is_gone_from_atlas_stands_nowhere() {
        let tasks = TasksNow {
            requests: vec![],
            agents: vec![agent("gone", TaskDoing::Works)],
        };
        let shown = Tasks::default().shown(&tasks, |_| None, at(1));
        assert!(shown.works.is_empty());
    }
}
