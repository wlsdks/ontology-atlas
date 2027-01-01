//! Which checks a command of a task's agent runs, by the one rule for the commands of every agent.

use std::sync::Arc;

use started_work::{CheckKind, CommandChecks, ReadsCommands, StartedWork};

use crate::for_tasks::{Check, checks_run};

pub(crate) struct ChecksOfTasks;

impl ChecksOfTasks {
    pub(crate) fn stand_by(work: &StartedWork) {
        work.read_commands_with(Arc::new(Self));
    }
}

impl ReadsCommands for ChecksOfTasks {
    fn checks_of(&self, command: &str) -> CommandChecks {
        let run = checks_run(command);
        CommandChecks {
            kinds: run.checks.into_iter().map(kind_of).collect(),
            end_is_proof: run.end_is_proof,
            takes_away: run.takes_away,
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
