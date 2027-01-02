//! The person quit while agents were at work and chose to have Atlas end once they are done. Its window
//! closes at once, and Atlas ends after no agent worked or needed the person for a while. What cannot be
//! told counts as work, so that nothing is cut off by mistake. Asking for the window ends the plan.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use started_work::{Agent, Phase, StartedTask, StartedWork, TaskTerminal, ToldState};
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
    // A first session where none ever ran is told of by nothing, and else found minutes later.
    control_tower::looks_again(app);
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
}

async fn waits(app: &AppHandle, number: u64) {
    let Some(mut standings) = control_tower::standings(app) else {
        return;
    };
    let mut done_since: Option<Instant> = None;
    let mut asked_at: Option<Instant> = None;
    while closed_window::leaves(app) == Some(number) {
        let is_done = closed_window::is_page_done(app) && {
            let tasks = started_tasks(app).await;
            let standing = standings.borrow_and_update();
            tasks.is_some_and(|tasks| are_done(&tasks, standing.sessions.as_deref()))
        };
        if is_done {
            let since = *done_since.get_or_insert_with(Instant::now);
            if since.elapsed() >= STAYS_DONE {
                // An agent may have gone on with no notice of it, so Atlas looks once more.
                let asked = *asked_at.get_or_insert_with(|| {
                    control_tower::looks_again(app);
                    Instant::now()
                });
                if control_tower::last_look_began(app).is_some_and(|began| began >= asked) {
                    ends(app, number);
                    return;
                }
            }
        } else {
            (done_since, asked_at) = (None, None);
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

fn are_done(tasks: &[StartedTask], sessions: Option<&[(PathBuf, Doing)]>) -> bool {
    tasks
        .iter()
        .all(|task| is_task_done(&In::from(task), sessions))
}

/// What counts of a task here.
struct In<'a> {
    folder: &'a Path,
    is_making: bool,
    runs_terminal: bool,
    /// Those that Atlas started, that did not leave their terminal and that a list of sessions names.
    agents: usize,
    /// One that no list names runs, and did not say that it is at rest.
    may_work_unlisted: bool,
}

impl<'a> From<&'a StartedTask> for In<'a> {
    fn from(task: &'a StartedTask) -> Self {
        let terminals = &task.terminals;
        Self {
            folder: &task.folder,
            is_making: matches!(task.phase, Phase::Making),
            runs_terminal: terminals.iter().any(|terminal| terminal.is_running),
            agents: terminals
                .iter()
                .filter(|terminal| terminal.told.is_none() && runs_an_agent(terminal))
                .count(),
            may_work_unlisted: terminals.iter().any(|terminal| {
                let rests =
                    |state| matches!(state, ToldState::Idle | ToldState::Done | ToldState::Failed);
                let told = terminal.told.as_ref();
                runs_an_agent(terminal) && told.is_some_and(|it| !it.state.is_some_and(rests))
            }),
        }
    }
}

fn runs_an_agent(terminal: &TaskTerminal) -> bool {
    let agent = terminal.agent.as_ref();
    terminal.is_running
        && agent.is_some_and(|agent| !matches!(agent, Agent::Ended { .. } | Agent::NotFound))
}

/// The person may have started Claude Code themselves in any of its terminals, so what is known of the
/// folder counts for each. No list names an agent that asks whether to trust the folder, so each of Atlas's
/// own has to be in one.
fn is_task_done(task: &In<'_>, sessions: Option<&[(PathBuf, Doing)]>) -> bool {
    if task.is_making || !task.runs_terminal {
        return !task.is_making;
    }
    if task.may_work_unlisted {
        return false;
    }
    let Some(sessions) = sessions else {
        return false;
    };
    let mut here = sessions
        .iter()
        .filter(|(lies_in, _)| lies_in.starts_with(task.folder));
    here.clone().count() >= task.agents
        && here.all(|(_, doing)| match doing {
            Doing::Replied | Doing::Failed => true,
            Doing::Works | Doing::Unclear | Doing::WaitsForLeave | Doing::WaitsForAnswer => false,
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    const FOLDER: &str = "/code/shop-task";

    fn is_done(agents: usize, doings: &[Doing]) -> bool {
        let folder = Path::new(FOLDER);
        let told = doings.iter().map(|doing| (folder.join("src"), *doing));
        is_task_done(&with(agents), Some(&told.collect::<Vec<_>>()))
    }

    fn with(agents: usize) -> In<'static> {
        In {
            folder: Path::new(FOLDER),
            is_making: false,
            runs_terminal: true,
            agents,
            may_work_unlisted: false,
        }
    }

    #[test]
    fn a_task_is_done_once_every_agent_known_in_its_folder_ended_its_turn() {
        assert!(is_done(1, &[Doing::Replied, Doing::Failed]));
        for doing in [
            Doing::Works,
            Doing::Unclear,
            Doing::WaitsForLeave,
            Doing::WaitsForAnswer,
        ] {
            assert!(!is_done(1, &[Doing::Replied, doing]), "{doing:?}");
            assert!(!is_done(0, &[doing]), "the person started it: {doing:?}");
        }
    }

    #[test]
    fn an_agent_of_atlas_that_nobody_told_of_is_not_done_and_a_plain_terminal_is() {
        assert!(!is_done(1, &[]));
        assert!(
            !is_done(2, &[Doing::Replied]),
            "one asks to trust the folder"
        );
        assert!(is_done(2, &[Doing::Replied, Doing::Replied]));
        assert!(is_done(0, &[]));
        let elsewhere = [(PathBuf::from("/code/shop-task-2"), Doing::Replied)];
        assert!(!is_task_done(&with(1), Some(&elsewhere)));
        assert!(!is_task_done(&with(0), None), "a list was not read");
    }

    #[test]
    fn an_agent_no_list_names_is_done_only_where_it_says_so() {
        let unlisted = In {
            may_work_unlisted: true,
            ..with(0)
        };
        assert!(!is_task_done(&unlisted, Some(&[])));
    }

    #[test]
    fn a_task_being_made_is_not_done_and_one_with_no_terminal_is() {
        let no_terminal = |is_making| In {
            is_making,
            runs_terminal: false,
            ..with(0)
        };
        assert!(!is_task_done(&no_terminal(true), Some(&[])));
        assert!(is_task_done(&no_terminal(false), None));
    }
}
