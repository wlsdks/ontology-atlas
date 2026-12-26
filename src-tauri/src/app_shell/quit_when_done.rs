//! The person quit while agents were at work and chose to have Atlas end once they are done. Its window
//! closes at once, and Atlas ends after no agent worked or needed the person for a while. What cannot be
//! told counts as work, so that nothing is cut off by mistake. Asking for the window ends the plan.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use started_work::{Agent, Phase, StartedTask, StartedWork, TaskTerminal};
use tauri::{AppHandle, Manager};
use tokio::time::timeout;
use tower_watch::Doing;

use super::window::show_main_window;
use super::{closed_window, control_tower};
use crate::MAIN_WINDOW_LABEL;

/// One turn's end is often the next one's start.
const STAYS_DONE: Duration = Duration::from_secs(30);
/// No notice tells that a terminal ended or that the page is done.
const LOOKS_AGAIN: Duration = Duration::from_secs(5);

/// The window closes now, and the plan stands until the person asks for it again.
pub(crate) fn begins(app: &AppHandle) {
    let number = closed_window::leaves_when_done(app);
    control_tower::draws_again(app);
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL)
        && let Err(error) = window.close()
    {
        log::warn!("quit when done: the window stays: {error}");
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move { waits(&app, number).await });
}

/// The person takes it back. They see Atlas again, which would else end with its hidden page where
/// closing the window ends it.
pub(crate) fn is_taken_back(app: &AppHandle) {
    show_main_window(app);
    control_tower::draws_again(app);
}

async fn waits(app: &AppHandle, number: u64) {
    let Some(mut standings) = control_tower::standings(app) else {
        return;
    };
    let mut done_since: Option<Instant> = None;
    while closed_window::leaves(app) == Some(number) {
        let is_done = closed_window::is_page_done(app) && {
            let tasks = started_tasks(app).await;
            let sessions = standings.borrow_and_update().sessions.clone();
            tasks.is_some_and(|tasks| tasks.iter().all(|task| is_task_done(task, &sessions)))
        };
        if !is_done {
            done_since = None;
        } else if let Some(since) = done_since {
            if since.elapsed() >= STAYS_DONE {
                ends(app, number);
                return;
            }
        } else {
            done_since = Some(Instant::now());
            // A change that no notice told of is then seen before Atlas ends.
            control_tower::looks_again(app);
        }
        let _ = timeout(LOOKS_AGAIN, standings.changed()).await;
    }
}

/// On the main thread, where nobody can ask for the window between the two steps.
fn ends(app: &AppHandle, number: u64) {
    let main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if closed_window::leaves(&main) == Some(number) {
            log::info!("quit when done: no agent works");
            main.exit(0);
        }
    });
}

async fn started_tasks(app: &AppHandle) -> Option<Vec<StartedTask>> {
    let work = app.state::<StartedWork>().inner().clone();
    let listed = tauri::async_runtime::spawn_blocking(move || work.list().ok());
    let mut tasks = listed.await.ok()??;
    for task in &mut tasks {
        if let Ok(real) = ::confined_files::verbatim::canonicalize(&task.folder) {
            task.folder = real;
        }
    }
    Some(tasks)
}

fn is_task_done(task: &StartedTask, sessions: &[(PathBuf, Doing)]) -> bool {
    let is_making = matches!(task.phase, Phase::Making);
    let runs_agent = task.terminals.iter().any(runs_an_agent);
    !is_making && (!runs_agent || is_folder_done(&task.folder, sessions))
}

fn runs_an_agent(terminal: &TaskTerminal) -> bool {
    let agent = terminal.agent.as_ref();
    terminal.is_running
        && agent.is_some_and(|agent| !matches!(agent, Agent::Ended { .. } | Agent::NotFound))
}

/// An agent that is not in the list may be at work.
fn is_folder_done(folder: &Path, sessions: &[(PathBuf, Doing)]) -> bool {
    let mut here = sessions
        .iter()
        .filter(|(lies_in, _)| lies_in.starts_with(folder))
        .peekable();
    here.peek().is_some()
        && here.all(|(_, doing)| match doing {
            Doing::Replied | Doing::Failed => true,
            Doing::Works | Doing::Unclear | Doing::WaitsForLeave | Doing::WaitsForAnswer => false,
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_is_done_once_every_agent_known_in_it_ended_its_turn() {
        let folder = Path::new("/code/shop-task");
        let told = |doings: &[Doing]| -> Vec<(PathBuf, Doing)> {
            doings
                .iter()
                .map(|doing| (folder.join("src"), *doing))
                .collect()
        };
        assert!(is_folder_done(folder, &told(&[Doing::Replied])));
        assert!(is_folder_done(
            folder,
            &told(&[Doing::Failed, Doing::Replied])
        ));
        for doing in [
            Doing::Works,
            Doing::Unclear,
            Doing::WaitsForLeave,
            Doing::WaitsForAnswer,
        ] {
            assert!(
                !is_folder_done(folder, &told(&[Doing::Replied, doing])),
                "{doing:?}"
            );
        }
        assert!(!is_folder_done(folder, &[]), "nobody told of it");
        let elsewhere = [(PathBuf::from("/code/shop-task-2"), Doing::Replied)];
        assert!(
            !is_folder_done(folder, &elsewhere),
            "another folder says nothing"
        );
    }
}
