//! Which checks the agents of a task ran, as Atlas heard them run, and not as an agent tells of them.

use std::collections::HashMap;

use agent_talk::{Does, ItemKey, Said, StepState, Wanted};
use atlas_contract::{Count, Moment, wire};
use masked_words::masked;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::test_counts::{counted, found_no_test, names_a_failed_run, names_an_error};
use crate::what_came::OfATurn;

/// One more begins to push out the oldest.
const MOST_RUNS: usize = 12;
/// A call that never ended stays open here.
const MOST_OPEN: usize = 64;
const LONGEST_COMMAND: usize = 300;

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CheckKind {
    Test,
    BrowserTest,
    RustTest,
    Typecheck,
    Lint,
}

impl CheckKind {
    const fn is_of_tests(self) -> bool {
        matches!(self, Self::Test | Self::BrowserTest | Self::RustTest)
    }
}

/// What a command runs, as its words tell.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CommandChecks {
    pub kinds: Vec<CheckKind>,
    /// The command ends well only if each check did.
    pub end_is_proof: bool,
    /// It removes or moves files, which no time of a file on the disk tells.
    pub takes_away: bool,
}

/// Knows checks by the words of a command.
pub trait ReadsCommands: Send + Sync {
    fn checks_of(&self, command: &str) -> CommandChecks;
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChecksSeen {
    /// The newest run of each command for each kind of check, the newest first.
    pub runs: Vec<CheckRun>,
    /// How many commands the agents ran.
    pub commands: Count,
    /// Whether Atlas heard all that the agents did. Where it did not, a check that is not here may have run.
    pub heard: HeardOf,
    /// When a command last removed or moved files.
    pub took_away_at: Option<Moment>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HeardOf {
    All,
    Parts,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckRun {
    pub kind: CheckKind,
    /// As the agent wrote it, with what may be a secret masked, on one line.
    pub command: String,
    pub began_at: Moment,
    pub ended_at: Moment,
    pub outcome: CheckOutcome,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CheckOutcome {
    /// Nothing could hide a failure. `tests`: how many passed, where the test program said so.
    Passed { tests: Option<Count> },
    /// `tests`: how many failed.
    Failed { tests: Option<Count> },
    /// Its program said that it ran no test at all.
    RanNone,
    /// Its end could hide a failure, or nobody heard it.
    NotKnown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum KeptKind {
    Test,
    BrowserTest,
    RustTest,
    Typecheck,
    Lint,
}

impl From<CheckKind> for KeptKind {
    fn from(kind: CheckKind) -> Self {
        match kind {
            CheckKind::Test => Self::Test,
            CheckKind::BrowserTest => Self::BrowserTest,
            CheckKind::RustTest => Self::RustTest,
            CheckKind::Typecheck => Self::Typecheck,
            CheckKind::Lint => Self::Lint,
        }
    }
}

impl From<KeptKind> for CheckKind {
    fn from(kind: KeptKind) -> Self {
        match kind {
            KeptKind::Test => Self::Test,
            KeptKind::BrowserTest => Self::BrowserTest,
            KeptKind::RustTest => Self::RustTest,
            KeptKind::Typecheck => Self::Typecheck,
            KeptKind::Lint => Self::Lint,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct KeptRun {
    kind: KeptKind,
    command: String,
    began_at: i64,
    ended_at: i64,
    outcome: KeptOutcome,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tests: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum KeptOutcome {
    Passed,
    Failed,
    RanNone,
    NotKnown,
}

/// [`ChecksSeen`] on the disk.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeptChecks {
    /// The number of the newest turn it tells of.
    turn: u64,
    runs: Vec<KeptRun>,
    commands: u64,
    /// Something of the task was not heard.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    has_gaps: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    took_away_at: Option<i64>,
    #[serde(flatten)]
    later: Map<String, Value>,
}

impl OfATurn for KeptChecks {
    const FIELD: &'static str = "turn";

    fn turn(&self) -> u64 {
        self.turn
    }

    /// What two builds heard of one turn is not added up: each heard agents of its own.
    fn with(mut self, standing: Self) -> Self {
        self.has_gaps |= standing.has_gaps || self.commands < standing.commands;
        self.later = standing.later;
        self
    }
}

impl KeptChecks {
    /// `has_gaps`: the task had turns that nobody noted the checks of.
    pub(crate) fn new(has_gaps: bool) -> Self {
        Self {
            turn: 0,
            runs: Vec::new(),
            commands: 0,
            has_gaps,
            took_away_at: None,
            later: Map::new(),
        }
    }

    /// With what was heard up to the end of `turn`.
    pub(crate) fn take_in(&mut self, heard: NewlyHeard, turn: u64) {
        self.turn = self.turn.max(turn);
        self.commands = self.commands.saturating_add(heard.commands);
        self.has_gaps |= heard.has_gaps;
        self.took_away_at = self.took_away_at.max(heard.took_away_at);
        for run in heard.runs {
            self.runs
                .retain(|one| (one.kind, &one.command) != (run.kind, &run.command));
            self.runs.push(run);
        }
        self.runs.sort_by_key(|run| run.began_at);
        let too_many = self.runs.len().saturating_sub(MOST_RUNS);
        self.runs.drain(..too_many);
    }

    pub(crate) fn has_a_gap(&mut self) {
        self.has_gaps = true;
    }

    /// As it is read from a file, which anybody may have written in.
    pub(crate) fn short(mut self) -> Self {
        self.runs.truncate(MOST_RUNS);
        for run in &mut self.runs {
            run.command = on_one_line(&run.command);
        }
        self
    }

    pub(crate) fn told(&self) -> ChecksSeen {
        let runs = self.runs.iter().rev().filter_map(|run| {
            let tests = run.tests.map(Count::of);
            Some(CheckRun {
                kind: run.kind.into(),
                command: run.command.clone(),
                began_at: Moment::at_epoch_ms(run.began_at)?,
                ended_at: Moment::at_epoch_ms(run.ended_at)?,
                outcome: match run.outcome {
                    KeptOutcome::Passed => CheckOutcome::Passed { tests },
                    KeptOutcome::Failed => CheckOutcome::Failed { tests },
                    KeptOutcome::RanNone => CheckOutcome::RanNone,
                    KeptOutcome::NotKnown => CheckOutcome::NotKnown,
                },
            })
        });
        ChecksSeen {
            runs: runs.collect(),
            commands: Count::of(self.commands),
            heard: if self.has_gaps {
                HeardOf::Parts
            } else {
                HeardOf::All
            },
            took_away_at: self.took_away_at.and_then(Moment::at_epoch_ms),
        }
    }
}

/// What was heard since the line was written last.
#[derive(Default)]
pub(crate) struct NewlyHeard {
    runs: Vec<KeptRun>,
    commands: u64,
    has_gaps: bool,
    took_away_at: Option<i64>,
}

impl NewlyHeard {
    pub(crate) fn is_nothing(&self) -> bool {
        self.runs.is_empty() && self.commands == 0 && !self.has_gaps && self.took_away_at.is_none()
    }
}

struct OpenCommand {
    began_at: i64,
    command: String,
    in_background: bool,
    goes_on_after_a_failure: bool,
    checks: CommandChecks,
}

/// Hears the commands of one agent and its helpers.
#[derive(Default)]
pub(crate) struct HearsChecks {
    open: HashMap<String, OpenCommand>,
    new: NewlyHeard,
}

impl HearsChecks {
    /// Whether a command ended with it, which may be after the turn it was of.
    pub(crate) fn note(&mut self, said: &Said, at: i64, reads: &dyn ReadsCommands) -> bool {
        match said {
            Said::Step {
                of,
                what,
                state,
                detail,
                ..
            } => {
                let is_known = self.open.contains_key(of.as_str());
                let is_command = what.as_ref().is_some_and(|step| step.does == Does::Run);
                if !is_known && is_command {
                    self.begins(of, detail.given.as_deref(), at, reads);
                }
                *state != StepState::Runs && self.ends(of, *state, detail.returned.as_deref(), at)
            }
            Said::Missed { .. } | Said::TellsNothing | Said::HeardNoMore => {
                self.new.has_gaps = true;
                false
            }
            _ => false,
        }
    }

    pub(crate) fn taken(&mut self) -> NewlyHeard {
        std::mem::take(&mut self.new)
    }

    fn begins(
        &mut self,
        of: &ItemKey,
        given: Option<&Wanted>,
        began_at: i64,
        reads: &dyn ReadsCommands,
    ) {
        let Some(Wanted::Command {
            command,
            in_background,
            ..
        }) = given
        else {
            // What it ran stays unknown, and it may have been a check.
            self.new.has_gaps = true;
            return;
        };
        if self.open.len() == MOST_OPEN {
            self.open.clear();
            self.new.has_gaps = true;
        }
        let checks = reads.checks_of(command);
        let open = OpenCommand {
            began_at,
            command: on_one_line(&masked(command)),
            in_background: *in_background,
            goes_on_after_a_failure: command.contains("--no-fail-fast"),
            checks,
        };
        self.open.insert(of.as_str().to_owned(), open);
    }

    fn ends(&mut self, of: &ItemKey, state: StepState, returned: Option<&str>, at: i64) -> bool {
        let Some(open) = self.open.remove(of.as_str()) else {
            return false;
        };
        if state == StepState::Refused {
            return false;
        }
        self.new.commands += 1;
        if open.checks.takes_away {
            self.new.took_away_at = self.new.took_away_at.max(Some(at));
        }
        for kind in &open.checks.kinds {
            let (outcome, tests) = outcome_of(*kind, &open, state, returned.unwrap_or_default());
            self.new.runs.push(KeptRun {
                kind: (*kind).into(),
                command: open.command.clone(),
                began_at: open.began_at,
                ended_at: at,
                outcome,
                tests,
            });
        }
        true
    }
}

/// `Passed` is said only where nothing could hide a failure: by the end of the command, or by the sum that
/// the test program itself printed.
fn outcome_of(
    kind: CheckKind,
    open: &OpenCommand,
    state: StepState,
    returned: &str,
) -> (KeptOutcome, Option<u64>) {
    if open.in_background {
        return (KeptOutcome::NotKnown, None);
    }
    let counts = kind.is_of_tests().then(|| counted(returned)).flatten();
    let failed = counts
        .map(|counts| counts.failed)
        .filter(|failed| *failed > 0);
    let passed = counts.map(|counts| counts.passed);
    // Cargo goes on behind a failure with this, so the last sums do not speak for the ones before.
    let sum_is_proof = counts.is_some_and(|counts| counts.tells_failures)
        && !open.goes_on_after_a_failure
        && !names_a_failed_run(returned);
    match state {
        StepState::Failed if counts.is_none() && kind.is_of_tests() && found_no_test(returned) => {
            (KeptOutcome::RanNone, None)
        }
        StepState::Failed => (KeptOutcome::Failed, failed),
        StepState::Done if failed.is_some() && !open.checks.end_is_proof => {
            (KeptOutcome::Failed, failed)
        }
        StepState::Done if passed == Some(0) && (open.checks.end_is_proof || sum_is_proof) => {
            (KeptOutcome::RanNone, None)
        }
        StepState::Done if open.checks.end_is_proof || sum_is_proof => {
            (KeptOutcome::Passed, passed)
        }
        StepState::Done if !kind.is_of_tests() && names_an_error(returned) => {
            (KeptOutcome::Failed, None)
        }
        _ => (KeptOutcome::NotKnown, None),
    }
}

fn on_one_line(command: &str) -> String {
    let line = command.split_whitespace().collect::<Vec<_>>().join(" ");
    match line.char_indices().nth(LONGEST_COMMAND) {
        Some((end, _)) => format!("{}…", line.get(..end).unwrap_or_default()),
        None => line,
    }
}

#[cfg(test)]
mod tests;
