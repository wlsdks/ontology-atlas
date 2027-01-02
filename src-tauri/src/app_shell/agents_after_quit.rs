//! Whether agents go on once Atlas is gone: as the person answered the question before this quit, else as they
//! chose for every quit, and always over a restart, as after an update. Where nobody could be asked, as at the Dock's
//! Quit, and nothing was chosen, they end with Atlas as they always did.

use std::sync::{Mutex, PoisonError};
#[cfg(unix)]
use std::time::Duration;

use started_work::StartedWork;
use tauri::{AppHandle, Manager, RunEvent};
use terminal_host::Terminals;

/// Where the holder of what went on did not answer, as on a computer that has too much to do.
#[cfg(unix)]
const ASKS_AGAIN_AFTER: Duration = Duration::from_secs(2);
#[cfg(unix)]
const ASKS_AGAIN_AT_LEAST_EVERY: Duration = Duration::from_secs(30);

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

    fn goes_on(&self, usual: Option<bool>, is_restart: bool) -> bool {
        let answer = *self.0.lock().unwrap_or_else(PoisonError::into_inner);
        is_restart
            || match answer {
                Answer::GoOn => true,
                Answer::Stop => false,
                Answer::NotAsked => usual == Some(true),
                Answer::Open => usual != Some(false),
            }
    }
}

/// Every terminal ends with the app, or is left to the next one. After [`StartedWork::stop`].
pub(crate) fn leave_or_end(app: &AppHandle, event: &RunEvent) {
    let is_restart = matches!(
        event,
        RunEvent::ExitRequested { code: Some(code), .. } if *code == tauri::RESTART_EXIT_CODE
    );
    let usual = usual_of(app);
    if app.state::<AnsweredAtQuit>().goes_on(usual, is_restart) {
        leave(app);
    }
    // What was left is not held here any more.
    super::terminal::end_all(&app.state::<Terminals>());
}

/// As the person chose in Settings. `None` where each quit asks.
fn usual_of(app: &AppHandle) -> Option<bool> {
    let chosen = super::closed_window::agents_go_on(app);
    // A page asks only about what it knows runs, and these were left running on purpose.
    #[cfg(unix)]
    if chosen.is_none() && app.state::<StartedWork>().has_come_back_unseen() {
        return Some(true);
    }
    chosen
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

/// Finds what the Atlas before this one left. Called once the tasks know where their lines are kept, and who hears
/// and judges their agents is set.
#[cfg(unix)]
pub(crate) fn finds_what_went_on(app: &AppHandle) {
    let Ok(store) = app.path().app_data_dir() else {
        return;
    };
    let work = app.state::<StartedWork>().inner().clone();
    work.takes_back_from(&store);
    // An agent may wait for an answer while nobody looks at Work.
    tauri::async_runtime::spawn_blocking(move || {
        let mut asks_again_after = ASKS_AGAIN_AFTER;
        loop {
            let taken = work.take_back_what_was_left();
            if taken.lost > 0 {
                log::error!(
                    "terminal: {} that went on could not be taken back, and ended",
                    taken.lost
                );
            }
            let Some(why) = taken.stays_held else {
                return;
            };
            log::warn!("terminal: what went on without Atlas is still held: {why}");
            std::thread::sleep(asks_again_after);
            asks_again_after = (asks_again_after * 2).min(ASKS_AGAIN_AT_LEAST_EVERY);
        }
    });
}

#[cfg(not(unix))]
pub(crate) const fn finds_what_went_on(_: &AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_answer_of_this_quit_counts_before_the_choice_and_a_restart_before_both() {
        let answered = AnsweredAtQuit::default();
        assert!(!answered.goes_on(None, false));
        assert!(!answered.goes_on(Some(false), false));
        assert!(answered.goes_on(Some(true), false));
        answered.stop();
        assert!(!answered.goes_on(Some(true), false));
        assert!(answered.goes_on(Some(false), true));
        answered.go_on();
        assert!(answered.goes_on(Some(false), false));
        answered.leaves_it_open();
        assert!(answered.goes_on(None, false));
        assert!(!answered.goes_on(Some(false), false));
    }
}
