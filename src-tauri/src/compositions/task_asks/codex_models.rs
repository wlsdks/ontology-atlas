//! Asks the person's Codex which models it offers them.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use agent_programs::CODEX_ASKED_BY;
use agent_programs::codex_models::{Answers, OfferedModels, questions};
use machine_calls::command_output::run_asked;

/// The person's startup files and one look at their account take a second or three. A conversation begins without
/// the answer after this.
const ANSWERS_WITHIN: Duration = Duration::from_secs(8);
/// How long an answer serves the starts that follow it.
const SERVES_FOR: Duration = Duration::from_mins(5);

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Wants {
    /// The person looks at the list.
    AsItIsNow,
    /// A conversation begins, and one asked lately does.
    Lately,
}

type FindCodex = dyn Fn(&str, &Path) -> Option<Command> + Send + Sync;

/// Asks by `codex`, which gives what runs a line in a folder.
pub(crate) struct CodexModels {
    codex: Box<FindCodex>,
    answered: Mutex<Vec<(PathBuf, Instant, OfferedModels)>>,
}

impl CodexModels {
    pub(crate) fn by(codex: Box<FindCodex>) -> Self {
        Self {
            codex,
            answered: Mutex::default(),
        }
    }

    pub(crate) fn of(&self, folder: &Path, wants: Wants) -> Option<OfferedModels> {
        let lately = || {
            let mut answered = self.answered.lock().unwrap_or_else(PoisonError::into_inner);
            answered.retain(|(_, at, _)| at.elapsed() < SERVES_FOR);
            let mut answered = answered.iter();
            let (.., offered) = answered.find(|(of, ..)| of == folder)?;
            Some(offered.clone())
        };
        if let Some(offered) = (wants == Wants::Lately).then(lately).flatten() {
            return Some(offered);
        }
        let offered = self.asked_of(folder);
        let mut answered = self.answered.lock().unwrap_or_else(PoisonError::into_inner);
        answered.retain(|(of, ..)| of != folder);
        answered.extend(
            offered
                .clone()
                .map(|offered| (folder.to_owned(), Instant::now(), offered)),
        );
        offered
    }

    fn asked_of(&self, folder: &Path) -> Option<OfferedModels> {
        // The folder of a project may bring settings and hooks of its own; which settings hold there is asked by name.
        let codex = (self.codex)(CODEX_ASKED_BY, &std::env::temp_dir())?;
        let mut answers = Answers::default();
        let asked = run_asked(codex, ANSWERS_WITHIN, questions(folder), |printed| {
            answers.take(printed)
        });
        if let Err(why) = asked {
            log::warn!("Codex did not say which models it has: {why:?}");
        }
        answers.offered()
    }
}

#[cfg(all(test, unix))]
#[path = "codex_models_tests.rs"]
mod tests;
