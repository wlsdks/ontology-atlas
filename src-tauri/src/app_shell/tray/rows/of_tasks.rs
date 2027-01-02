//! The agents of started tasks that ask, one row for each, in place of the sessions the lists name.
//! Atlas holds what they ask itself, so they stand here also where no list can be read.

use std::path::Path;

use control_tower::Row;
use tower_watch::Standing;

use super::{Session, State, Wish, names};
use crate::app_shell::asks_of_tasks::Request;
use crate::app_shell::control_tower::Asking;
use crate::app_shell::outside_window::sessions::OfTask;
use crate::app_shell::outside_window::spelled_out::on_one_line;

/// Whether a request held here stands for this session.
pub(super) fn is_of_one(row: &Row, asking: &Asking) -> bool {
    let mut requests = asking.requests.iter();
    requests.any(|one| asking.sessions.get(&one.terminal) == Some(&row.agent))
}

pub(super) fn rows(standing: &Standing, asking: &Asking) -> Vec<Session> {
    let mut rows: Vec<Session> = vec![];
    for request in &asking.requests {
        let ask = (request.id.clone(), request.asked_at);
        let mut tasks = rows.iter_mut().filter_map(|row| row.task.as_mut());
        if let Some(task) = tasks.find(|task| task.terminal == request.terminal) {
            task.asks.push(ask);
        } else {
            let task = OfTask {
                id: request.task.id.clone(),
                terminal: request.terminal.clone(),
                folder: on_one_line(&name_of(&request.task.folder)),
                repository: request.task.repository.clone(),
                asks: vec![ask],
            };
            rows.push(row(standing, asking, request, task));
        }
    }
    rows
}

fn row(standing: &Standing, asking: &Asking, request: &Request, task: OfTask) -> Session {
    let projects = &standing.answer.projects;
    let session = asking.sessions.get(&request.terminal);
    let is_it = |row: &&Row| Some(&row.agent) == session;
    let mut listed = projects
        .iter()
        .filter_map(|project| Some((project, project.rows.iter().find(is_it)?)));
    let listed = listed.next();
    let holding = || standing.projects.holding(&request.task.folder);
    let project = match (&listed, holding()) {
        (Some((project, _)), _) => names(projects).remove(project.key.as_str()),
        (None, Some(project)) => {
            let known = names(projects).remove(project.key.as_str());
            known.or_else(|| Some(on_one_line(&project.name)))
        }
        (None, None) => None,
    };
    Session {
        agent: format!("task {}", task.terminal),
        project: project.unwrap_or_else(|| on_one_line(&name_of(&task.repository))),
        worktree: Some(on_one_line(&request.task.name)),
        state: State::Waits(Wish::Leave),
        since_at: request.asked_at,
        is_in_background: false,
        lives: listed.and_then(|(_, row)| standing.whereabouts(row)),
        task: Some(task),
    }
}

fn name_of(folder: &Path) -> String {
    let name = folder.file_name().unwrap_or(folder.as_os_str());
    name.to_string_lossy().into_owned()
}
