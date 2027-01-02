//! Which checks the agents of a task ran, as Atlas heard them run, and not as an agent tells of them.

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Component, Path, PathBuf};

use agent_talk::{Does, EndTells, ItemKey, Said, StepDetail, StepState, Wanted};
use atlas_contract::{Count, Moment, wire};
use masked_words::masked;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::test_counts::{
    SumsOf, could_not_begin, counted, found_no_test, names_a_failed_run, names_an_error_of_lint,
    names_an_error_of_types, only_files_passed, sums_up_a_failure,
};
use crate::what_came::OfATurn;

/// One more begins to push out the oldest.
const MOST_RUNS: usize = 12;
/// A call that never ended stays open here.
const MOST_OPEN: usize = 64;
/// Files that the agents made, whose later edits may be those of a trial.
const MOST_MADE: usize = 256;
const LONGEST_COMMAND: usize = 300;
/// With these Node.js runs only some tests of a file.
const PICKS_TESTS: [&str; 3] = ["--test-name-pattern", "--test-only", "--test-skip-pattern"];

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
    /// Each once, in the order they run.
    pub kinds: Vec<KindOfCheck>,
    /// The command ends well only if each check did.
    pub end_is_proof: bool,
    /// There is one check, and the sum its program prints comes back whole.
    pub sum_is_proof: bool,
    /// The end of the command is the end of a check.
    pub ends_with_a_check: bool,
    pub files: FilesAfter,
    /// The whole paths of the folders in which Git puts files back, where the words name them. `files` leaves these out.
    pub puts_back_in: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KindOfCheck {
    pub kind: CheckKind,
    /// The command may write files before it.
    pub edits_first: bool,
}

/// What a command does to files that the time of no file on the disk tells.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum FilesAfter {
    #[default]
    AsTheyWere,
    TakenAway,
    /// Git puts them back, or brings in those of others.
    PutBack,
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
    /// When a tool of the agents last edited a file that was there, or Git put files back or brought in those of
    /// others: a file that is now as it was before the work stands in no list of changes.
    pub edited_at: Option<Moment>,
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
    /// The command may write files before the check, so what was written while it ran was there for it.
    pub edits_first: bool,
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
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    edits_first: bool,
    /// Tells one command in one folder from another whose line is cut to the same.
    same: u64,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    edited_at: Option<i64>,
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
            edited_at: None,
            later: Map::new(),
        }
    }

    /// With what was heard up to the end of `turn`. A turn between that nobody noted the checks of, as in an older
    /// build, leaves a gap.
    pub(crate) fn take_in(&mut self, heard: NewlyHeard, turn: u64) {
        self.has_gaps |= heard.has_gaps || (self.turn > 0 && turn > self.turn + 1);
        self.turn = self.turn.max(turn);
        self.commands = self.commands.saturating_add(heard.commands);
        self.took_away_at = self.took_away_at.max(heard.took_away_at);
        self.edited_at = self.edited_at.max(heard.edited_at);
        for run in heard.runs {
            keep(&mut self.runs, run);
        }
    }

    pub(crate) const fn tells_up_to(&self, turn: u64) -> bool {
        self.turn >= turn
    }

    pub(crate) fn has_a_gap(&mut self) {
        self.has_gaps = true;
    }

    /// As it is read from a file, which anybody may have written in.
    pub(crate) fn short(mut self) -> Self {
        let too_many = self.runs.len().saturating_sub(MOST_RUNS);
        self.runs.drain(..too_many);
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
                edits_first: run.edits_first,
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
            edited_at: self.edited_at.and_then(Moment::at_epoch_ms),
        }
    }
}

/// Of each command in each folder its newest run, the newest at the end.
fn keep(runs: &mut Vec<KeptRun>, run: KeptRun) {
    let is_same = |one: &KeptRun| (one.kind, one.same) == (run.kind, run.same);
    // How a run went may be told behind the next one.
    if runs
        .iter()
        .any(|one| is_same(one) && one.began_at > run.began_at)
    {
        return;
    }
    runs.retain(|one| !is_same(one));
    let place = runs.partition_point(|one| one.began_at <= run.began_at);
    runs.insert(place, run);
    let too_many = runs.len().saturating_sub(MOST_RUNS);
    runs.drain(..too_many);
}

/// Whether files in `folder` may be those the agent works on in `here`: a merge into the main branch is made in
/// another folder of the repository and changes nothing that was checked.
fn may_hold_the_work(folder: &str, here: Option<&str>) -> bool {
    let Some(here) = here else { return true };
    // macOS gives `/tmp` and `/var` under both names.
    let plain = |path: &str| PathBuf::from(path.strip_prefix("/private").unwrap_or(path));
    let (folder, here) = (plain(folder), plain(here));
    let goes_up = folder.components().any(|part| part == Component::ParentDir);
    goes_up || folder.starts_with(&here) || here.starts_with(&folder)
}

/// What was heard since the line was written last.
#[derive(Default)]
pub(crate) struct NewlyHeard {
    runs: Vec<KeptRun>,
    commands: u64,
    has_gaps: bool,
    took_away_at: Option<i64>,
    edited_at: Option<i64>,
}

impl NewlyHeard {
    pub(crate) fn is_nothing(&self) -> bool {
        self.runs.is_empty() && self.commands == 0 && !self.has_gaps && self.edited_at.is_none()
    }
}

enum OpenStep {
    Command(OpenCommand),
    /// The files that it names, none where nobody knows.
    Change(Vec<String>),
}

struct OpenCommand {
    began_at: i64,
    /// `None` where it runs no check.
    line: Option<Line>,
    in_background: bool,
    picks_tests: bool,
    checks: CommandChecks,
}

struct Line {
    shown: String,
    same: u64,
}

impl Line {
    fn of(command: &str, folder: Option<&str>) -> Self {
        let words = masked(command);
        Self {
            same: same_command(folder.unwrap_or_default(), &words),
            shown: on_one_line(&words),
        }
    }
}

/// Hears the commands of one agent and its helpers.
#[derive(Default)]
pub(crate) struct HearsChecks {
    open: HashMap<String, OpenStep>,
    made: HashSet<String>,
    /// Checks that are over and of which nobody told yet how they went, the oldest first.
    untold: VecDeque<Untold>,
    new: NewlyHeard,
}

struct Untold {
    of: String,
    command: OpenCommand,
    ended_at: i64,
}

impl HearsChecks {
    /// Whether a command or an edit ended with it, which may be after the turn it was of.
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
                match what {
                    Some(step) if !is_known && step.does == Does::Run => {
                        self.begins(of, detail, at, reads);
                    }
                    Some(step) if !is_known && step.does == Does::Change => {
                        self.opens(of, OpenStep::Change(step.files.clone()));
                    }
                    _ => {}
                }
                *state != StepState::Runs && self.ends(of, *state, detail, at)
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
        detail: &StepDetail,
        began_at: i64,
        reads: &dyn ReadsCommands,
    ) {
        let Some(Wanted::Command {
            command,
            in_background,
            ..
        }) = detail.given.as_deref()
        else {
            // What it ran stays unknown, and it may have been a check.
            self.new.has_gaps = true;
            return;
        };
        let mut checks = reads.checks_of(command);
        let here = detail.folder.as_deref();
        if (checks.puts_back_in.iter()).any(|folder| may_hold_the_work(folder, here)) {
            checks.files = FilesAfter::PutBack;
        }
        let open = OpenCommand {
            began_at,
            line: (!checks.kinds.is_empty()).then(|| Line::of(command, detail.folder.as_deref())),
            in_background: *in_background,
            picks_tests: PICKS_TESTS.iter().any(|option| command.contains(option)),
            checks,
        };
        self.opens(of, OpenStep::Command(open));
    }

    fn opens(&mut self, of: &ItemKey, step: OpenStep) {
        if self.open.len() == MOST_OPEN {
            self.open.clear();
            self.new.has_gaps = true;
        }
        self.open.insert(of.as_str().to_owned(), step);
    }

    /// An edit of a file outside the folder changes nothing that was checked, and one of a file that the agents
    /// made is seen on the disk as long as that is there.
    fn edited(&mut self, files: Vec<String>, made_its_files: bool, at: i64) -> bool {
        // Windows calls `/tmp/a` of Git Bash not absolute, as it names no drive.
        let is_outside = |file: &str| file.starts_with('~') || Path::new(file).has_root();
        if made_its_files {
            if self.made.len() + files.len() > MOST_MADE {
                self.made.clear();
            }
            self.made.extend(files);
            return false;
        }
        let is_known = !files.is_empty();
        if is_known
            && files
                .iter()
                .all(|file| is_outside(file) || self.made.contains(file))
        {
            return false;
        }
        self.new.edited_at = self.new.edited_at.max(Some(at));
        true
    }

    fn ends(&mut self, of: &ItemKey, state: StepState, detail: &StepDetail, at: i64) -> bool {
        let Some(open) = self.open.remove(of.as_str()) else {
            return self.went(of, state, detail);
        };
        let open = match open {
            OpenStep::Command(open) => open,
            // One that failed wrote nothing.
            OpenStep::Change(_) if matches!(state, StepState::Refused | StepState::Failed) => {
                return false;
            }
            OpenStep::Change(files) => return self.edited(files, detail.made_its_files, at),
        };
        if state == StepState::Refused || detail.end_tells == EndTells::ItNeverRan {
            return false;
        }
        self.new.commands += 1;
        match open.checks.files {
            FilesAfter::AsTheyWere => {}
            FilesAfter::TakenAway => {
                self.new.took_away_at = self.new.took_away_at.max(Some(at));
            }
            FilesAfter::PutBack => self.new.edited_at = self.new.edited_at.max(Some(at)),
        }
        let has_failed = self.judges(&open, state, detail, at);
        // A failure that it printed stands, whatever is told of its end later.
        if open.line.is_some() && !has_failed && detail.end_tells == EndTells::NotHowItWent {
            if self.untold.len() == MOST_OPEN {
                self.untold.pop_front();
            }
            self.untold.push_back(Untold {
                of: of.as_str().to_owned(),
                command: open,
                ended_at: at,
            });
        }
        true
    }

    /// The program's own file tells how a command went that was over before.
    fn went(&mut self, of: &ItemKey, state: StepState, detail: &StepDetail) -> bool {
        let Some(place) = self.untold.iter().position(|one| one.of == of.as_str()) else {
            return false;
        };
        let Some(Untold {
            command, ended_at, ..
        }) = self.untold.remove(place)
        else {
            return false;
        };
        self.judges(&command, state, detail, ended_at);
        true
    }

    /// Whether one of its checks failed.
    fn judges(
        &mut self,
        open: &OpenCommand,
        state: StepState,
        detail: &StepDetail,
        ended_at: i64,
    ) -> bool {
        let Some(line) = &open.line else {
            return false;
        };
        let end = End {
            checks: &open.checks,
            picks_tests: open.picks_tests,
            state,
            tells: if open.in_background {
                EndTells::ItStillRuns
            } else {
                detail.end_tells
            },
            printed: detail.returned.as_deref().unwrap_or_default(),
        };
        let mut has_failed = false;
        for (one, (outcome, tests)) in open.checks.kinds.iter().zip(end.outcomes()) {
            has_failed |= outcome == KeptOutcome::Failed;
            let run = KeptRun {
                kind: one.kind.into(),
                command: line.shown.clone(),
                began_at: open.began_at,
                ended_at,
                outcome,
                tests,
                edits_first: one.edits_first,
                same: line.same,
            };
            keep(&mut self.new.runs, run);
        }
        has_failed
    }
}

type Outcome = (KeptOutcome, Option<u64>);

/// How a command ended, as far as Atlas heard it.
struct End<'a> {
    checks: &'a CommandChecks,
    picks_tests: bool,
    state: StepState,
    tells: EndTells,
    printed: &'a str,
}

impl End<'_> {
    /// One for each kind of check, up to the one that failed: in a chain of `&&` nothing runs behind it, and all
    /// before it passed.
    fn outcomes(&self) -> Vec<Outcome> {
        let mut outcomes: Vec<Outcome> = Vec::new();
        for one in &self.checks.kinds {
            let outcome = self.outcome_of(one.kind);
            let has_failed = outcome.0 == KeptOutcome::Failed;
            if has_failed && self.checks.end_is_proof {
                for (before, one) in outcomes.iter_mut().zip(&self.checks.kinds) {
                    if before.0 != KeptOutcome::RanNone && !self.may_have_run_none(one.kind) {
                        *before = (KeptOutcome::Passed, None);
                    }
                }
                outcomes.push(outcome);
                return outcomes;
            }
            outcomes.push(outcome);
        }
        outcomes
    }

    /// `Passed` is said only where nothing could hide a failure: by the end of the command, or by the sum that
    /// the test program itself printed. A failure it printed counts against both.
    fn outcome_of(&self, kind: CheckKind) -> Outcome {
        const NOT_KNOWN: Outcome = (KeptOutcome::NotKnown, None);
        let is_over = matches!(self.state, StepState::Done | StepState::Failed);
        let goes_on = matches!(self.tells, EndTells::ItStillRuns | EndTells::ItWasCutShort);
        if !is_over || goes_on {
            return NOT_KNOWN;
        }
        let has_ended_badly = self.state == StepState::Failed;
        let is_alone = self.checks.kinds.len() == 1;
        let sums_of = self.sums_of(kind);
        let counts = kind
            .is_of_tests()
            .then(|| counted(self.printed, sums_of))
            .flatten();
        let failed = counts
            .map(|counts| counts.failed)
            .filter(|failed| *failed > 0);
        let names_a_failure = match kind {
            CheckKind::Typecheck => names_an_error_of_types(self.printed),
            CheckKind::Lint => names_an_error_of_lint(self.printed),
            _ => sums_up_a_failure(self.printed, sums_of),
        };
        if failed.is_some() || names_a_failure {
            return (KeptOutcome::Failed, failed);
        }
        let ran_none = match counts {
            Some(counts) => {
                counts.passed == 0 || (self.picks_tests && only_files_passed(self.printed))
            }
            None => {
                found_no_test(self.printed) || (has_ended_badly && could_not_begin(self.printed))
            }
        };
        // A sum is of one of those that share it, and words without a sum of any.
        let may_be_of = |of: SumsOf| {
            let mut tests = self
                .checks
                .kinds
                .iter()
                .filter(|one| one.kind.is_of_tests());
            tests.all(|one| one.kind == kind || (counts.is_some() && self.sums_of(one.kind) != of))
        };
        if ran_none {
            return if kind.is_of_tests() && may_be_of(sums_of) {
                (KeptOutcome::RanNone, None)
            } else {
                NOT_KNOWN
            };
        }
        if self.may_have_run_none(kind) {
            return NOT_KNOWN;
        }
        let sum_is_proof = self.checks.sum_is_proof
            && counts.is_some_and(|counts| counts.tells_failures)
            && !names_a_failed_run(self.printed);
        let end_is_proof =
            !has_ended_badly && self.checks.end_is_proof && self.tells == EndTells::HowItWent;
        // A bad end behind a good sum is the one of what ran after the tests.
        if end_is_proof || (sum_is_proof && !(has_ended_badly && self.checks.ends_with_a_check)) {
            return (KeptOutcome::Passed, counts.map(|counts| counts.passed));
        }
        if has_ended_badly && is_alone && self.checks.ends_with_a_check {
            return (KeptOutcome::Failed, None);
        }
        NOT_KNOWN
    }

    /// Of several programs in one command one said that it ran no test, and not which.
    fn may_have_run_none(&self, kind: CheckKind) -> bool {
        let sums_of = self.sums_of(kind);
        let shares =
            |one: &&KindOfCheck| one.kind.is_of_tests() && self.sums_of(one.kind) == sums_of;
        let counts = || counted(self.printed, sums_of);
        found_no_test(self.printed)
            || (kind.is_of_tests()
                && self.checks.kinds.iter().filter(shares).count() > 1
                && counts().is_some_and(|counts| counts.has_an_empty_sum))
    }

    /// Where the tests of Cargo and of another program run in one command, each has its own sums.
    fn sums_of(&self, kind: CheckKind) -> SumsOf {
        let has = |rust: bool| {
            let mut kinds = self.checks.kinds.iter().map(|one| one.kind);
            kinds.any(|kind| kind.is_of_tests() && (kind == CheckKind::RustTest) == rust)
        };
        match (has(true) && has(false), kind) {
            (false, _) => SumsOf::Every,
            (true, CheckKind::RustTest) => SumsOf::Cargo,
            (true, _) => SumsOf::Others,
        }
    }
}

/// FNV-1a, which stays the same from build to build as the number is kept.
fn same_command(folder: &str, command: &str) -> u64 {
    let bytes = folder.bytes().chain([0]).chain(command.bytes());
    bytes.fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    })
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
