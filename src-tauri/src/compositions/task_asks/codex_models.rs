//! Asks the person's Codex which models it offers them.

use std::path::Path;
use std::process::Command;
use std::time::Duration;

use agent_programs::CODEX_ASKED_BY;
use agent_programs::codex_models::{Answers, OfferedModels, questions};
use machine_calls::command_output::run_asked;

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

#[cfg(all(test, unix))]
#[path = "codex_models_tests.rs"]
mod tests;
