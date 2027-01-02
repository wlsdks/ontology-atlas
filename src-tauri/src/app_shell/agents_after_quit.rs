//! Whether agents go on once Atlas is gone: as the person answered the question before this quit, else as they
//! chose for every quit, and always over a restart, as after an update. Where nobody could be asked, as at the Dock's
//! Quit, and nothing was chosen, they end with Atlas as they always did.

use std::sync::{Mutex, PoisonError};

use serde::{Deserialize, Serialize};
use started_work::StartedWork;
use tauri::{AppHandle, Manager, RunEvent};
use terminal_host::Terminals;

/// What the person chose in Settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum AgentsAfterQuit {
    #[default]
    Ask,
    GoOn,
    Stop,
}

#[derive(Debug, Clone, Copy, Default)]
enum Answer {
    #[default]
    NotAsked,
    GoOn,
    Stop,
    /// The question stood, and the person quit without an answer.
    Open,
}

/// The answer to the question before this quit.
#[derive(Default)]
pub(crate) struct AnsweredAtQuit(Mutex<Answer>);

impl AnsweredAtQuit {
    fn is(&self, answer: Answer) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = answer;
    }

    pub(super) fn go_on(&self) {
        self.is(Answer::GoOn);
    }

    pub(super) fn stop(&self) {
        self.is(Answer::Stop);
    }

    pub(super) fn leaves_it_open(&self) {
        self.is(Answer::Open);
    }

    fn goes_on(&self, usual: AgentsAfterQuit, is_restart: bool) -> bool {
        let answer = *self.0.lock().unwrap_or_else(PoisonError::into_inner);
        is_restart
            || match answer {
                Answer::GoOn => true,
                Answer::Stop => false,
                Answer::NotAsked => usual == AgentsAfterQuit::GoOn,
                Answer::Open => usual != AgentsAfterQuit::Stop,
            }
    }
}

/// Every terminal ends with the app, or is left to the next one. After [`StartedWork::stop`].
pub(crate) fn leave_or_end(app: &AppHandle, event: &RunEvent) {
    let is_restart = matches!(
        event,
        RunEvent::ExitRequested { code: Some(code), .. } if *code == tauri::RESTART_EXIT_CODE
    );
    let usual = super::closed_window::agents_after_quit(app);
    if app.state::<AnsweredAtQuit>().goes_on(usual, is_restart) {
        leave(app);
    }
    // What was left is not held here any more.
    super::terminal::end_all(&app.state::<Terminals>());
}

#[cfg(unix)]
fn leave(app: &AppHandle) {
    use machine_calls::bundled_server::{is_built, resolve_bundled_binary};

    let holder = resolve_bundled_binary().ok().filter(|it| is_built(it));
    let (Some(holder), Ok(store)) = (holder, app.path().app_data_dir()) else {
        log::warn!("terminal: nobody can hold what goes on, so it ends with Atlas");
        return;
    };
    let still_run = app.state::<StartedWork>().leave(&holder, &store);
    super::terminal::warn_of_what_still_runs(still_run);
}

#[cfg(not(unix))]
const fn leave(_: &AppHandle) {}

/// Finds what the Atlas before this one left, before anybody asks for the tasks.
#[cfg(unix)]
pub(crate) fn finds_what_went_on(app: &AppHandle) {
    let Ok(store) = app.path().app_data_dir() else {
        return;
    };
    let work = app.state::<StartedWork>().inner().clone();
    work.takes_back_from(&store);
    // An agent may wait for an answer while nobody looks at Work.
    tauri::async_runtime::spawn_blocking(move || work.while_closed());
}

#[cfg(not(unix))]
pub(crate) const fn finds_what_went_on(_: &AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_answer_of_this_quit_counts_before_the_choice_and_a_restart_before_both() {
        let answered = AnsweredAtQuit::default();
        assert!(!answered.goes_on(AgentsAfterQuit::Ask, false));
        assert!(!answered.goes_on(AgentsAfterQuit::Stop, false));
        assert!(answered.goes_on(AgentsAfterQuit::GoOn, false));
        answered.stop();
        assert!(!answered.goes_on(AgentsAfterQuit::GoOn, false));
        assert!(answered.goes_on(AgentsAfterQuit::Stop, true));
        answered.go_on();
        assert!(answered.goes_on(AgentsAfterQuit::Stop, false));
        answered.leaves_it_open();
        assert!(answered.goes_on(AgentsAfterQuit::Ask, false));
        assert!(!answered.goes_on(AgentsAfterQuit::Stop, false));
    }
}
