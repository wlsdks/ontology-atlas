//! Which checks a command of a task's agent runs, by the one rule for the commands of every agent.

use std::sync::Arc;

use started_work::{CheckKind, CommandChecks, FilesAfter, KindOfCheck, ReadsCommands, StartedWork};

use crate::for_tasks::{Check, OnFiles, checks_run};

pub(crate) struct ChecksOfTasks;

impl ChecksOfTasks {
    pub(crate) fn stand_by(work: &StartedWork) {
        work.read_commands_with(Arc::new(Self));
    }
}

impl ReadsCommands for ChecksOfTasks {
    fn checks_of(&self, command: &str) -> CommandChecks {
        let run = checks_run(command);
        let kinds = run.checks.into_iter().map(|one| KindOfCheck {
            kind: kind_of(one.check),
            edits_first: one.edits_first,
        });
        CommandChecks {
            kinds: kinds.collect(),
            end_is_proof: run.end_is_proof,
            sum_is_proof: run.sum_is_proof,
            ends_with_a_check: run.ends_with_a_check,
            files: match run.files {
                OnFiles::Nothing => FilesAfter::AsTheyWere,
                OnFiles::TakesAway => FilesAfter::TakenAway,
                OnFiles::PutsBack => FilesAfter::PutBack,
            },
            puts_back_in: run.puts_back_in,
        }
    }
}

const fn kind_of(check: Check) -> CheckKind {
    match check {
        Check::Test => CheckKind::Test,
        Check::BrowserTest => CheckKind::BrowserTest,
        Check::RustTest => CheckKind::RustTest,
        Check::Typecheck => CheckKind::Typecheck,
        Check::Lint => CheckKind::Lint,
    }
}
