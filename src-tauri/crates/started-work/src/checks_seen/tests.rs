use std::sync::Arc;

use agent_talk::{Step, StepDetail};

use super::*;

/// Knows `test` and `lint`, and takes a `|` for what it is.
struct ByTwoWords;

impl ReadsCommands for ByTwoWords {
    fn checks_of(&self, command: &str) -> CommandChecks {
        let knows = [("test", CheckKind::Test), ("lint", CheckKind::Lint)];
        let knows = knows.iter().filter(|(word, _)| command.contains(word));
        CommandChecks {
            kinds: knows.map(|(_, kind)| *kind).collect(),
            end_is_proof: !command.contains('|'),
            takes_away: command.starts_with("rm "),
        }
    }
}

fn step(name: &str, state: StepState, given: Option<Wanted>, returned: Option<&str>) -> Said {
    Said::Step {
        of: ItemKey::new(name),
        turn: ItemKey::new("turn"),
        what: Some(Step {
            tool: "Bash".into(),
            is_atlas: false,
            does: Does::Run,
            files: Vec::new(),
            command: None,
            description: None,
            is_cut: false,
            changed: None,
            helper: None,
        }),
        state,
        detail: StepDetail {
            given: given.map(Arc::new),
            returned: returned.map(str::to_owned),
        },
    }
}

fn command(command: &str, in_background: bool) -> Wanted {
    Wanted::Command {
        command: command.into(),
        description: None,
        in_background,
        limit_ms: None,
        others: Vec::new(),
    }
}

#[derive(Default)]
struct Agent {
    hears: HearsChecks,
    at: i64,
}

impl Agent {
    fn says(&mut self, said: &Said) -> bool {
        self.at += 10;
        self.hears.note(said, self.at, &ByTwoWords)
    }

    fn runs(&mut self, line: &str, state: StepState, returned: &str) {
        let name = format!("call-{}", self.at);
        let given = || Some(command(line, false));
        assert!(!self.says(&step(&name, StepState::Runs, given(), None)));
        self.says(&step(&name, state, given(), Some(returned)));
    }

    fn kept(&mut self) -> KeptChecks {
        let mut kept = KeptChecks::new(false);
        kept.take_in(self.hears.taken(), 1);
        kept
    }
}

#[track_caller]
fn outcome(line: &str, state: StepState, returned: &str) -> CheckOutcome {
    let mut agent = Agent::default();
    agent.runs(line, state, returned);
    let told = agent.kept().told();
    assert_eq!(told.runs.len(), 1, "{told:?}");
    told.runs[0].outcome
}

const fn passed(tests: Option<Count>) -> CheckOutcome {
    CheckOutcome::Passed { tests }
}

const fn failed(tests: Option<Count>) -> CheckOutcome {
    CheckOutcome::Failed { tests }
}

#[test]
fn passed_is_said_only_where_nothing_could_hide_a_failure() {
    use StepState::{Done, Failed, NotTold, Stopped};
    let some = |count| Some(Count::of(count));
    assert_eq!(outcome("test", Done, ""), passed(None));
    assert_eq!(
        outcome("test", Done, "Tests  20 passed (20)"),
        passed(some(20))
    );
    assert_eq!(
        outcome("test", Failed, "Tests  1 failed | 2 passed (3)"),
        failed(some(1))
    );
    assert_eq!(outcome("test", Failed, ""), failed(None));
    // The end is the one of `tail`, and the sum the one of the test program.
    assert_eq!(
        outcome("test | tail", Done, "Tests  20 passed (20)"),
        passed(some(20))
    );
    assert_eq!(
        outcome("test | tail", Done, "Tests  1 failed | 2 passed (3)"),
        failed(some(1))
    );
    for printed in ["", "all tests passed", "  20 passed (2.0s)"] {
        assert_eq!(
            outcome("test | tail", Done, printed),
            CheckOutcome::NotKnown,
            "{printed}"
        );
    }
    let uncovered = "82 passed in 3.01s\nFAIL Required test coverage of 100.0% not reached.";
    assert_eq!(
        outcome("test | tail", Done, uncovered),
        CheckOutcome::NotKnown
    );
    let goes_on = "test --no-fail-fast | tail";
    assert_eq!(
        outcome(goes_on, Done, "test result: ok. 2 passed; 0 failed"),
        CheckOutcome::NotKnown
    );
    assert_eq!(
        outcome(
            "test one",
            Done,
            "test result: ok. 0 passed; 0 failed; 9 filtered out"
        ),
        CheckOutcome::RanNone
    );
    let mistyped = "==== no tests ran in 0.01s ====\nERROR: not found: tests/test_cart.py::test_ad";
    assert_eq!(outcome("test", Failed, mistyped), CheckOutcome::RanNone);
    assert_eq!(outcome("test", Stopped, ""), CheckOutcome::NotKnown);
    assert_eq!(outcome("test", NotTold, ""), CheckOutcome::NotKnown);
    assert_eq!(
        outcome("lint | tail", Done, "✖ 1 problem (1 error, 0 warnings)"),
        failed(None)
    );
    assert_eq!(outcome("lint | tail", Done, ""), CheckOutcome::NotKnown);
}

#[test]
fn a_check_sent_to_the_background_is_not_known_however_it_answered() {
    let mut agent = Agent::default();
    let given = || Some(command("test", true));
    agent.says(&step("a", StepState::Runs, given(), None));
    agent.says(&step(
        "a",
        StepState::Done,
        given(),
        Some("Tests  2 passed (2)"),
    ));
    assert_eq!(agent.kept().told().runs[0].outcome, CheckOutcome::NotKnown);
}

#[test]
fn of_each_command_the_newest_run_is_kept_and_all_commands_are_counted() {
    let mut agent = Agent::default();
    agent.runs("test a", StepState::Failed, "");
    agent.runs("ls", StepState::Done, "");
    agent.runs("test b", StepState::Done, "");
    agent.runs("test a", StepState::Done, "");
    agent.runs("rm old.ts", StepState::Done, "");
    let told = agent.kept().told();
    let runs: Vec<_> = told
        .runs
        .iter()
        .map(|run| (&*run.command, run.outcome))
        .collect();
    assert_eq!(runs, [("test a", passed(None)), ("test b", passed(None))]);
    assert_eq!(told.commands, Count::of(5));
    assert_eq!(told.heard, HeardOf::All);
    assert!(told.took_away_at > Some(told.runs[0].ended_at));
}

#[test]
fn a_call_that_was_refused_ran_nothing() {
    let mut agent = Agent::default();
    agent.runs("test", StepState::Refused, "");
    let told = agent.kept().told();
    assert_eq!((told.runs.len(), told.commands), (0, Count::of(0)));
}

#[test]
fn what_was_not_heard_leaves_a_gap_that_stays() {
    let mut agent = Agent::default();
    agent.says(&Said::HeardNoMore);
    let mut kept = agent.kept();
    assert_eq!(kept.told().heard, HeardOf::Parts);
    agent.runs("test", StepState::Done, "");
    kept.take_in(agent.hears.taken(), 2);
    assert_eq!(kept.told().heard, HeardOf::Parts);

    let mut agent = Agent::default();
    agent.says(&step("a", StepState::Runs, None, None));
    assert_eq!(
        agent.kept().told().heard,
        HeardOf::Parts,
        "nobody knows what it ran"
    );
}

#[test]
fn a_command_is_kept_short_on_one_line_and_without_its_secret() {
    let mut agent = Agent::default();
    let long = format!(
        "API_TOKEN=abcdef0123456789abcdef test \\\n {}",
        "é".repeat(900)
    );
    agent.runs(&long, StepState::Done, "");
    let text = serde_json::to_string(&agent.kept()).unwrap();
    assert!(!text.contains("abcdef0123456789"), "{text}");
    let told = agent.kept();
    assert!(told.told().runs.is_empty());
    let kept: KeptChecks = serde_json::from_str(&text).unwrap();
    let line = &kept.short().told().runs[0].command;
    assert!(
        line.chars().count() <= LONGEST_COMMAND + 1 && !line.contains('\n'),
        "{line}"
    );
}

#[test]
fn the_oldest_runs_go_first() {
    let mut agent = Agent::default();
    for number in 0..30 {
        agent.runs(&format!("test {number}"), StepState::Done, "");
    }
    let told = agent.kept().told();
    assert_eq!(told.runs.len(), MOST_RUNS);
    assert_eq!(told.runs[0].command, "test 29");
}
