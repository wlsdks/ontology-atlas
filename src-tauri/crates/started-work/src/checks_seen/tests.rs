use std::sync::Arc;

use agent_talk::{Step, StepDetail};

use super::*;

/// Knows `test`, `types` and `lint`, and takes `|`, `;` and `&& git` for what they are.
struct ByTwoWords;

impl ReadsCommands for ByTwoWords {
    fn checks_of(&self, command: &str) -> CommandChecks {
        let knows = [
            ("lint", CheckKind::Lint),
            ("types", CheckKind::Typecheck),
            ("test", CheckKind::Test),
            ("cargo", CheckKind::RustTest),
        ];
        let kinds: Vec<KindOfCheck> = knows
            .iter()
            .filter(|(word, _)| command.contains(word))
            .map(|(_, kind)| KindOfCheck {
                kind: *kind,
                edits_first: command.contains("--fix"),
            })
            .collect();
        CommandChecks {
            end_is_proof: !command.contains(['|', ';']),
            sum_is_proof: kinds.len() == 1 && !command.contains("grep"),
            ends_with_a_check: !command.contains(['|', ';']) && !command.contains("&& git"),
            kinds,
            files: if command.starts_with("rm ") {
                FilesAfter::TakenAway
            } else if command.starts_with("git restore") {
                FilesAfter::PutBack
            } else {
                FilesAfter::AsTheyWere
            },
            puts_back_in: (command.strip_prefix("git merge in ").map(str::to_owned))
                .into_iter()
                .collect(),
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
            ..StepDetail::default()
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

    /// The same, in a folder, and with an end that tells as much as `tells`.
    fn ends(&mut self, line: &str, folder: &str, tells: EndTells, state: StepState) {
        let name = format!("call-{}", self.at);
        for state in [StepState::Runs, state] {
            let mut said = step(&name, state, Some(command(line, false)), Some(""));
            if let Said::Step { detail, .. } = &mut said {
                detail.end_tells = tells;
                detail.folder = Some(folder.to_owned());
            }
            self.says(&said);
        }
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

const SUM: &str = "Test Files  2 passed (2)\nTests  20 passed (20)";

#[track_caller]
fn all_are(cases: &[(&str, StepState, &str)], expected: CheckOutcome) {
    for (line, state, printed) in cases {
        assert_eq!(
            outcome(line, *state, printed),
            expected,
            "{line}: {printed}"
        );
    }
}

#[test]
fn passed_is_said_only_where_nothing_could_hide_a_failure() {
    use StepState::{Done, Failed, NotTold, Stopped};
    let twenty = passed(Some(Count::of(20)));
    all_are(
        &[("test", Done, ""), ("test", Done, "1 example")],
        passed(None),
    );
    all_are(
        &[
            ("test", Done, SUM),
            // The end is the one of `tail`, and the sum the one of the test program.
            ("test | tail", Done, SUM),
            // What failed is what ran behind the tests.
            ("test && git push", Failed, SUM),
        ],
        twenty,
    );
    all_are(
        &[
            ("test | tail", Done, ""),
            ("test | tail", Done, "all tests passed"),
            ("test | tail", Done, "  20 passed (2.0s)"),
            ("test | tail", Done, "Tests  20 passed (20)"),
            ("test | grep Tests", Done, SUM),
            (
                "test | tail",
                Done,
                "20 passed in 3.01s\nFAIL Required test coverage of 90% not reached.",
            ),
            (
                "test | tail",
                Done,
                "20 passed in 3.01s\n ELIFECYCLE  Test failed. See above for more details.",
            ),
            ("test && git push", Failed, ""),
            ("test", Stopped, ""),
            ("test", NotTold, SUM),
            ("lint | tail", Done, ""),
            ("lint", Failed, "sh: eslint: command not found"),
        ],
        CheckOutcome::NotKnown,
    );
}

#[test]
fn a_printed_failure_counts_against_a_good_end_and_a_good_sum() {
    use StepState::{Done, Failed};
    let one = failed(Some(Count::of(1)));
    all_are(
        &[
            ("test", Failed, "Tests  1 failed | 2 passed (3)"),
            ("test", Done, "Tests  1 failed | 2 passed (3)"),
            ("test | tail", Done, "Tests  1 failed | 2 passed (3)"),
            ("test && git push", Done, "Tests  1 failed | 2 passed (3)"),
        ],
        one,
    );
    all_are(
        &[
            ("test", Failed, ""),
            // Too little coverage fails a run whose tests all passed.
            ("test", Failed, SUM),
            (
                "test | tail",
                Done,
                "Test Files  1 failed | 1 passed (2)\nTests  2 passed (2)",
            ),
            (
                "test | tail",
                Done,
                "Test Suites: 1 failed, 2 passed\nTests: 20 passed, 20 total",
            ),
            (
                "test | tail",
                Done,
                "test result: ok. 3 passed; 0 failed\nerror: could not compile `b`",
            ),
            ("lint | tail", Done, "✖ 1 problem (1 error, 0 warnings)"),
        ],
        failed(None),
    );
}

#[test]
fn a_command_that_ran_no_test_passed_none() {
    use StepState::{Done, Failed};
    all_are(
        &[
            (
                "test one",
                Done,
                "test result: ok. 0 passed; 0 failed; 9 filtered out",
            ),
            ("test", Done, "No projects matched the filters in /shop"),
            ("test", Done, "No test files found, exiting with code 0"),
            (
                "node --test --test-name-pattern=honey",
                Done,
                "✔ test/cart.test.js (48.5ms)\nℹ pass 1\nℹ fail 0",
            ),
            (
                "test",
                Done,
                "Test Files  1 skipped (1)\nTests  2 skipped (2)",
            ),
            (
                "cd web && test",
                Failed,
                "(eval):cd:1: no such file or directory: web",
            ),
            (
                "test",
                Failed,
                "==== no tests ran in 0.01s ====\nERROR: not found: tests/test_cart.py::test_ad",
            ),
            ("test", Failed, "Exit code 127\ncommand not found: pytest"),
        ],
        CheckOutcome::RanNone,
    );
}

#[test]
fn in_a_chain_only_the_check_that_failed_has_failed() {
    use StepState::Failed;
    let of = |line: &str, printed: &str| {
        let mut agent = Agent::default();
        agent.runs(line, Failed, printed);
        let mut told = agent.kept().told().runs;
        told.sort_by_key(|run| run.kind as u8);
        told.iter()
            .map(|run| (run.kind, run.outcome))
            .collect::<Vec<_>>()
    };
    let chain = "lint && types && test";
    assert_eq!(
        of(chain, "✖ 1 problem (1 error, 0 warnings)"),
        [(CheckKind::Lint, failed(None))]
    );
    assert_eq!(
        of(chain, "a.ts(1,2): error TS2322: no"),
        [
            (CheckKind::Typecheck, failed(None)),
            (CheckKind::Lint, passed(None))
        ]
    );
    assert!(
        of(chain, "something else")
            .iter()
            .all(|(_, outcome)| *outcome == CheckOutcome::NotKnown)
    );
    assert_eq!(
        of(
            "test && cargo",
            &format!("{SUM}\ntest result: FAILED. 3 passed; 1 failed")
        ),
        [
            (CheckKind::Test, passed(None)),
            (CheckKind::RustTest, failed(Some(Count::of(1))))
        ]
    );
}

#[test]
fn an_end_that_does_not_tell_how_it_went_is_no_proof() {
    for (tells, expected) in [
        (EndTells::HowItWent, passed(None)),
        (EndTells::NotHowItWent, CheckOutcome::NotKnown),
        (EndTells::ItStillRuns, CheckOutcome::NotKnown),
        (EndTells::ItWasCutShort, CheckOutcome::NotKnown),
    ] {
        let mut agent = Agent::default();
        agent.ends("test", "/shop", tells, StepState::Done);
        assert_eq!(agent.kept().told().runs[0].outcome, expected, "{tells:?}");
    }
    let mut agent = Agent::default();
    agent.ends("test", "/shop", EndTells::ItNeverRan, StepState::Failed);
    assert!(agent.kept().told().runs.is_empty(), "nobody allowed it");
}

/// A hook may say only that a command is over, and the program's file a moment later how it went.
#[test]
fn how_a_check_went_may_be_told_behind_its_end() {
    let went = |state, printed: Option<&str>| {
        let mut said = step("call-0", state, None, printed);
        if let Said::Step { what, .. } = &mut said {
            *what = None;
        }
        said
    };
    for (state, expected) in [
        (StepState::Done, passed(None)),
        (StepState::Failed, failed(None)),
    ] {
        let mut agent = Agent::default();
        agent.ends("types", "/shop", EndTells::NotHowItWent, StepState::Done);
        assert_eq!(agent.kept().told().runs[0].outcome, CheckOutcome::NotKnown);
        let over_at = agent.at;
        assert!(agent.says(&went(state, None)));
        assert!(!agent.says(&went(state, None)), "once");
        let told = agent.hears.taken();
        assert_eq!((told.commands, told.runs[0].ended_at), (0, over_at));
        let mut kept = KeptChecks::new(false);
        kept.take_in(told, 1);
        assert_eq!(kept.told().runs[0].outcome, expected);
    }

    let mut agent = Agent::default();
    agent.ends("types", "/shop", EndTells::NotHowItWent, StepState::Done);
    agent.ends("types", "/shop", EndTells::HowItWent, StepState::Done);
    agent.says(&went(StepState::Failed, None));
    let told = agent.kept().told();
    assert_eq!(told.runs.len(), 1);
    assert_eq!(told.runs[0].outcome, passed(None), "the newer run stays");
}

#[test]
fn a_pass_in_one_folder_does_not_undo_the_failure_in_another() {
    let mut agent = Agent::default();
    agent.ends("test", "/shop/a", EndTells::HowItWent, StepState::Failed);
    agent.ends("test", "/shop/b", EndTells::HowItWent, StepState::Done);
    let outcomes = |agent: &mut Agent| -> Vec<CheckOutcome> {
        let runs = agent.kept().told().runs;
        runs.iter().map(|run| run.outcome).collect()
    };
    assert_eq!(outcomes(&mut agent), [passed(None), failed(None)]);
    agent.ends("test", "/shop/a", EndTells::HowItWent, StepState::Done);
    assert_eq!(outcomes(&mut agent), [passed(None)]);
    let long = "é".repeat(LONGEST_COMMAND);
    agent.runs(&format!("test {long} a"), StepState::Failed, "");
    agent.runs(&format!("test {long} b"), StepState::Done, "");
    assert_eq!(outcomes(&mut agent), [passed(None), failed(None)]);
}

#[test]
fn what_git_puts_back_and_what_a_fix_writes_is_told() {
    let mut agent = Agent::default();
    agent.runs("lint --fix", StepState::Done, "");
    agent.runs("git restore a.ts", StepState::Done, "");
    let told = agent.kept().told();
    assert!(told.runs[0].edits_first);
    assert!(told.edited_at > Some(told.runs[0].ended_at));
}

#[test]
fn a_merge_in_another_folder_changes_nothing_that_was_checked() {
    let edited = |merged_in: &str, here: &str| {
        let mut agent = Agent::default();
        agent.runs("test", StepState::Done, "");
        let line = format!("git merge in {merged_in}");
        agent.ends(&line, here, EndTells::HowItWent, StepState::Done);
        agent.kept().told().edited_at.is_some()
    };
    assert!(!edited("/dev/shop", "/dev/shop-worktrees/cart"));
    assert!(!edited("/tmp/shop", "/private/tmp/cart"));
    assert!(edited("/dev/shop", "/dev/shop"));
    assert!(edited("/tmp/cart", "/private/tmp/cart/web"));
    assert!(edited("/dev/cart/web", "/dev/cart"));
    assert!(edited("/dev/shop/../cart", "/dev/cart"));
    let mut agent = Agent::default();
    agent.runs("git merge in /dev/shop", StepState::Done, "");
    let told = agent.kept().told();
    assert!(told.edited_at.is_some(), "nobody knows where it stood");
}

/// An edit by a tool, and whether that is told as an edit.
fn edits(agent: &mut Agent, file: &str, made_its_files: bool, state: StepState) -> bool {
    let name = format!("edit-{}", agent.at);
    for state in [StepState::Runs, state] {
        let mut said = step(&name, state, None, None);
        if let Said::Step { what, detail, .. } = &mut said {
            detail.made_its_files = made_its_files;
            if let Some(what) = what {
                what.does = Does::Change;
                what.files = vec![file.to_owned()];
            }
        }
        agent.says(&said);
    }
    agent.kept().told().edited_at.is_some()
}

#[test]
fn an_edit_that_puts_a_file_back_is_told_and_one_of_a_trial_is_not() {
    let mut agent = Agent::default();
    assert!(edits(&mut agent, "src/b.ts", false, StepState::Done));
    assert!(!edits(&mut agent, "src/b.ts", false, StepState::Failed));
    assert!(!edits(&mut agent, "trial.ts", true, StepState::Done));
    assert!(!edits(&mut agent, "trial.ts", false, StepState::Done));
    assert!(!edits(&mut agent, "/tmp/notes.md", false, StepState::Done));
    let told = agent.kept().told();
    assert_eq!((told.commands, told.heard), (Count::of(0), HeardOf::All));
}

#[test]
fn of_two_checks_the_one_that_ran_nothing_did_not_pass() {
    use StepState::{Done, Failed};
    let of = |line: &str, state: StepState, printed: &str| {
        let mut agent = Agent::default();
        agent.runs(line, state, printed);
        let mut told = agent.kept().told().runs;
        told.sort_by_key(|run| run.kind as u8);
        told.iter().map(|run| run.outcome).collect::<Vec<_>>()
    };
    assert_eq!(
        of(
            "test && lint",
            Done,
            "No projects matched the filters in /shop"
        ),
        [CheckOutcome::RanNone, CheckOutcome::NotKnown]
    );
    assert_eq!(
        of("types && test", Done, "Tests  2 skipped (2)"),
        [CheckOutcome::RanNone, passed(None)]
    );
    assert_eq!(
        of(
            "test && cargo",
            Failed,
            "Tests  2 skipped (2)\ntest result: FAILED. 3 passed; 1 failed"
        ),
        [CheckOutcome::RanNone, failed(Some(Count::of(1)))]
    );
}

#[test]
fn a_turn_that_an_older_build_heard_leaves_a_gap() {
    let mut kept = KeptChecks::new(false);
    kept.take_in(NewlyHeard::default(), 1);
    kept.take_in(NewlyHeard::default(), 2);
    assert_eq!(kept.told().heard, HeardOf::All);
    kept.take_in(NewlyHeard::default(), 4);
    assert_eq!(kept.told().heard, HeardOf::Parts);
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
