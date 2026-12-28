//! Asks the person's Codex which models it offers them.

use std::path::Path;
use std::process::Command;
use std::time::Duration;

use agent_programs::codex_models::{ASKED_BY, Answers, OfferedModels, questions};
use machine_calls::command_output::run_asked;

/// It answers in a few hundredths of a second. A conversation begins without the answer after this.
const ANSWERS_WITHIN: Duration = Duration::from_secs(4);

pub(crate) fn asked_of(mut codex: Command, folder: &Path) -> Option<OfferedModels> {
    // The folder of a project may bring settings and hooks of its own; which settings hold there is asked by name.
    codex.arg(ASKED_BY).current_dir(std::env::temp_dir());
    let mut answers = Answers::default();
    let asked = run_asked(codex, ANSWERS_WITHIN, questions(folder), |printed| {
        answers.take(printed)
    });
    if let Err(why) = asked {
        log::warn!("Codex did not say which models it has: {why:?}");
    }
    answers.offered()
}
