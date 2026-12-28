//! Asks the person's Codex which models it offers them.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use agent_programs::codex_models::{ASKED_BY, Answers, OfferedModels, questions};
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
        let codex = (self.codex)(ASKED_BY, &std::env::temp_dir())?;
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
mod tests {
    use super::*;

    #[test]
    fn a_start_takes_what_was_told_lately_and_whoever_looks_asks_anew() {
        let folder = tempfile::tempdir().unwrap();
        let asked = folder.path().join("asked");
        let told = [
            r#"{"id":2,"result":{"data":[{"model":"luna","isDefault":true}]}}"#,
            r#"{"id":3,"result":{"config":{}}}"#,
            r#"{"id":4,"result":{"account":{"type":"chatgpt"}}}"#,
        ];
        let line = format!(
            "echo >> '{}'; printf '%s\\n' '{}'; cat > /dev/null",
            asked.display(),
            told.join("' '")
        );
        let models = CodexModels::by(Box::new(move |_, _| {
            let mut shell = Command::new("/bin/sh");
            shell.args(["-c", &line]);
            Some(shell)
        }));
        for (wants, many) in [
            (Wants::Lately, 1),
            (Wants::Lately, 1),
            (Wants::AsItIsNow, 2),
            (Wants::Lately, 2),
        ] {
            assert!(models.of(folder.path(), wants).is_some());
            assert_eq!(std::fs::read(&asked).unwrap().len(), many);
        }
        assert!(models.of(Path::new("/another"), Wants::Lately).is_some());
        assert_eq!(std::fs::read(&asked).unwrap().len(), 3);
    }
}
