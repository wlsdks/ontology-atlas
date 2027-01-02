//! Asks the person's Codex which models it offers them.

use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use agent_programs::codex_models::{Answers, OfferedModels, questions};
use agent_programs::{CODEX_ASKED_BY, Codex};
use agent_talk::program::{AgentProgram as _, ModelName, TalkProgram};
use machine_calls::command_output::run_asked;
use started_work::{NamesModels, StartedWork};

/// The person's startup files and one look at their account take a second or three. A conversation begins without
/// the answer after this.
const ANSWERS_WITHIN: Duration = Duration::from_secs(8);

/// Asks by `codex`, which gives what runs a line in a folder. No answer is kept: another account may be signed in by
/// the next start, and only this question would tell.
pub(crate) fn models_of(
    codex: impl Fn(&str, &Path) -> Option<Command>,
    folder: &Path,
) -> Option<OfferedModels> {
    // The folder of a project may bring settings and hooks of its own; which settings hold there is asked by name.
    let codex = codex(CODEX_ASKED_BY, &std::env::temp_dir())?;
    let mut answers = Answers::default();
    let asked = run_asked(codex, ANSWERS_WITHIN, questions(folder), |printed| {
        answers.take(printed)
    });
    if let Err(why) = asked {
        log::warn!("Codex did not say which models it has: {why:?}");
    }
    answers.offered()
}

/// The model a task begins with where the person's settings name one that their account lacks.
pub(crate) struct ModelsOfTasks<F>(F);

impl<F> ModelsOfTasks<F>
where
    F: Fn(&Path) -> Option<OfferedModels> + Send + Sync + 'static,
{
    /// `offered` asks the person's Codex in a folder.
    pub(crate) fn stand_by(work: &StartedWork, offered: F) {
        work.name_models_with(Arc::new(Self(offered)));
    }
}

impl<F: Fn(&Path) -> Option<OfferedModels> + Send + Sync> NamesModels for ModelsOfTasks<F> {
    fn in_place_of_theirs(&self, program: &dyn TalkProgram, folder: &Path) -> Option<ModelName> {
        if program.command() != Codex.command() {
            return None;
        }
        let offered = (self.0)(folder)?;
        let named = offered.named.as_deref()?;
        ModelName::read(&offered.in_place_of(named)?.id)
    }
}

#[cfg(all(test, unix))]
#[path = "codex_models_tests.rs"]
mod tests;
