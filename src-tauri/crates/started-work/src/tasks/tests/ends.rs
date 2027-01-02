//! What came of a task as its line keeps it, over a restart and beside another build of Atlas.

use agent_talk::report_request::{BEFORE_REQUEST, REPORT_REQUEST};
use agent_talk::{
    Does, Ended, FailedBy, Heard, ItemKey, KeptSession, LastWords, RunsOn, Said, SaidAt,
    SessionName, Step, StepDetail, StepState, Wanted, Written,
};
use serde_json::{Value, json};
use terminal_host::HearsTalk;

use super::*;
use crate::checks_seen::{CheckOutcome, HeardOf};
use crate::report::AgentTold;
use crate::tasks::ends::OfTask;
use crate::what_came::{HowItEnded, Settled, Since, StillRuns, WhyStopped};
use agent_talk::report::{Section, Whole};

const REPORT: &str = "All links work.\n\n**Did:**\n- Fixed `src/login.ts`\n\n**Decided:**\n- None\n\n\
**Left out:**\n- The old page\n\n**Not checked:**\n- Safari";

pub(super) struct Nobody;

impl Talks for Nobody {
    fn opened(&self, _: Uuid, _: &str, _: &str, _: &Path) {}

    fn hear(&self, _: Uuid, _: &str, _: Vec<Heard>, _: Instant) -> Option<Instant> {
        None
    }

    fn said_until_now(&self, _: KeptConversation<'_>) -> Vec<Heard> {
        Vec::new()
    }

    fn forgotten(&self, _: Uuid, _: &str) {}

    fn left_the_list(&self, _: Uuid) {}
}

/// The ear a terminal of the task has, without the terminal.
pub(super) fn agent_of(desk: &Desk, task: Uuid) -> OfTask {
    OfTask::new(
        task,
        ("claude", PathBuf::from("/task")),
        Arc::new(Nobody),
        None,
        Arc::downgrade(&desk.work.held),
    )
}

pub(super) fn heard(at: u64, said: Said) -> Heard {
    Heard {
        at: SaidAt::epoch_micros(at * 1_000),
        said,
    }
}

pub(super) fn works(at: u64) -> Heard {
    let turn = ItemKey::new(format!("turn-{at}"));
    heard(at, Said::Works { turn })
}

pub(super) fn rests(began: u64, at: u64, last: &str) -> Heard {
    heard(
        at,
        Said::Rests {
            turn: ItemKey::new(format!("turn-{began}")),
            how: Ended::Whole,
            last: LastWords::Read(last.to_owned()),
            left_running: RunsOn::Nothing,
        },
    )
}

fn ends(began: u64, at: u64, how: Ended) -> Heard {
    heard(
        at,
        Said::Rests {
            turn: ItemKey::new(format!("turn-{began}")),
            how,
            last: LastWords::NotTold,
            left_running: RunsOn::MayBe,
        },
    )
}

const FAILED: Ended = Ended::Failed {
    by: FailedBy::RateLimit,
};

pub(super) fn goes_on_as(at: u64, conversation: Uuid) -> Heard {
    let name = SessionName::read(&conversation.to_string()).unwrap();
    let session = Some(KeptSession { name, file: None });
    heard(at, Said::GoesOnAs { session })
}

fn id_of(end: &TaskEnd) -> Uuid {
    Uuid::parse_str(&end.came.id.0).unwrap()
}

#[track_caller]
fn only_end(desk: &Desk) -> TaskEnd {
    let mut ends = desk.work.ends().unwrap();
    assert_eq!(ends.len(), 1, "{ends:?}");
    ends.pop().unwrap()
}

fn line_of(desk: &Desk, task: &StartedTask) -> Value {
    let text = fs::read(desk.at(&format!("home/kept/{}.json", task.session))).unwrap();
    serde_json::from_slice(&text).unwrap()
}

fn begun(desk: &Desk) -> StartedTask {
    let task = desk.started("fix login");
    desk.wait_for_begin(task.id);
    task
}

fn asks(at: u64, text: &str) -> Heard {
    let person = Said::Person {
        of: ItemKey::new(format!("person-{at}")),
        turn: None,
        text: Some(text.to_owned()),
        written: Written::Elsewhere,
    };
    heard(at, person)
}

#[test]
fn a_task_begun_with_a_greeting_is_called_by_the_first_request_after_it() {
    let mut desk = Desk::new();
    let task = desk.started("안녕");
    desk.wait_for_begin(task.id);
    let title = |desk: &Desk| desk.row(task.id).title;
    assert_eq!(title(&desk), task.branch);
    let agent = agent_of(&desk, task.id);
    let hears = |said| agent.hear("t", vec![said], Instant::now());

    let greeting = format!("안녕{BEFORE_REQUEST}{REPORT_REQUEST}");
    hears(asks(10, &greeting));
    assert_eq!(
        title(&desk),
        task.branch,
        "Atlas's own request names nothing"
    );

    hears(goes_on_as(20, Uuid::from_u128(7)));
    hears(asks(30, "delete the old pages"));
    assert_eq!(
        title(&desk),
        task.branch,
        "it was asked in another conversation"
    );

    hears(goes_on_as(40, task.session));
    hears(asks(
        50,
        &format!("fix the login with {TOKEN}. And the logout"),
    ));
    let named = title(&desk);
    assert!(named.starts_with("fix the login with "), "{named}");
    assert!(!named.contains(TOKEN), "{named}");
    hears(asks(60, "now the menu"));
    assert_eq!(title(&desk), named, "the first request alone names it");

    desk.restart();
    assert_eq!(desk.work.list().unwrap()[0].title, named);
}

#[test]
fn a_task_begun_with_a_request_keeps_its_name() {
    let desk = Desk::new();
    let task = begun(&desk);
    agent_of(&desk, task.id).hear("t", vec![asks(10, "and the menu")], Instant::now());
    assert_eq!(desk.row(task.id).title, "fix login");
}

#[test]
fn an_end_is_kept_on_the_line_and_is_the_same_after_a_restart() {
    let mut desk = Desk::new();
    let task = begun(&desk);
    assert_eq!(desk.work.ends().unwrap(), [], "nothing came of it yet");
    let agent = agent_of(&desk, task.id);
    let last = format!("{REPORT}\n- The token {TOKEN}");
    agent.hear("t", vec![works(10), rests(10, 20, &last)], Instant::now());

    let end = only_end(&desk);
    assert_eq!(end.task.0, task.id.to_string());
    let still_runs = StillRuns::Nothing;
    assert_eq!(end.came.how, HowItEnded::AtRest { still_runs });
    let AgentTold::Report { report } = &end.came.told else {
        panic!("{end:?}")
    };
    assert_eq!(report.decided, Section::SaidNone);
    let line = line_of(&desk, &task);
    assert!(!line.to_string().contains(TOKEN), "{line}");
    assert_eq!(
        line["lastTurn"],
        json!({ "number": 1, "beganAt": 10, "endedAt": 20, "how": "atRest" })
    );
    assert_eq!(line["whatCame"]["isReport"], json!(true));

    desk.restart();
    let after = only_end(&desk);
    assert_eq!(after.came, end.came);
}

/// Claude Code's own list may be off, or not read yet, when the agent is ended.
#[test]
fn an_answer_that_was_heard_shows_its_conversation_and_a_turn_without_one_does_not() {
    let desk = Desk::new();
    let task = begun(&desk);
    let agent = agent_of(&desk, task.id);
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    let unsent = || desk.row(task.id).unsent;
    agent.hear("t", vec![works(10), ends(10, 20, FAILED)], Instant::now());
    assert_eq!(unsent().as_deref(), Some("fix login"));
    agent.hear("t", vec![works(30), rests(30, 40, "Done.")], Instant::now());
    assert_eq!(unsent(), None);
    assert_eq!(line_of(&desk, &task)["hasBegun"], json!(true));
}

#[test]
fn a_turn_the_last_atlas_did_not_see_end_is_told_as_not_heard_and_a_report_before_it_stays() {
    let mut desk = Desk::new();
    let task = begun(&desk);
    agent_of(&desk, task.id).hear("t", vec![works(10)], Instant::now());
    assert_eq!(desk.work.ends().unwrap(), [], "it works");
    desk.restart();
    let end = only_end(&desk);
    let why = WhyStopped::NotHeard;
    assert_eq!(end.came.how, HowItEnded::BeforeItsEnd { why });
    assert_eq!(end.came.told, AgentTold::Nothing);
    desk.restart();
    assert_eq!(only_end(&desk).came.id, end.came.id);

    let id = Uuid::parse_str(&only_end(&desk).task.0).unwrap();
    let agent = agent_of(&desk, id);
    let said = vec![works(30), rests(30, 40, REPORT), works(50)];
    agent.hear("t", said, Instant::now());
    let report = only_end(&desk);
    assert_eq!(report.came.since, Since::WentOn);
    desk.restart();
    let after = only_end(&desk).came;
    assert_eq!(
        (&after.id, &after.told),
        (&report.came.id, &report.came.told)
    );
    assert_eq!(report.came.last_ended, None, "it still ran");
    let last = after.last_ended.unwrap();
    let why = WhyStopped::NotHeard;
    assert_eq!(last.how, HowItEnded::BeforeItsEnd { why });
}

#[test]
fn an_agent_that_leaves_ends_the_turn_it_was_in_and_no_other() {
    let desk = Desk::new();
    let task = begun(&desk);
    let agent = agent_of(&desk, task.id);
    agent.hear("t", vec![heard(5, Said::Gone)], Instant::now());
    assert_eq!(desk.work.ends().unwrap(), []);
    let said = vec![works(10), rests(10, 20, "Done."), heard(30, Said::Gone)];
    agent.hear("t", said, Instant::now());
    let still_runs = StillRuns::Nothing;
    assert_eq!(only_end(&desk).came.how, HowItEnded::AtRest { still_runs });
    agent.hear("t", vec![works(40), heard(50, Said::Gone)], Instant::now());
    let why = WhyStopped::AgentLeft;
    let turn = ItemKey::new("turn-60");
    let silent = Said::Rests {
        turn,
        how: Ended::Whole,
        last: LastWords::NotTold,
        left_running: RunsOn::Nothing,
    };
    assert_eq!(only_end(&desk).came.how, HowItEnded::BeforeItsEnd { why });
    let said = vec![works(60), heard(70, silent), heard(80, Said::Gone)];
    agent.hear("t", said, Instant::now());
    assert_eq!(
        only_end(&desk).came.how,
        HowItEnded::AtRest { still_runs },
        "it had come to rest without a word"
    );
}

#[test]
fn what_the_person_put_away_stays_so_and_only_the_end_they_saw() {
    let mut desk = Desk::new();
    let task = begun(&desk);
    let agent = agent_of(&desk, task.id);
    let said = vec![works(10), rests(10, 20, "One.")];
    agent.hear("t", said, Instant::now());
    let first = id_of(&only_end(&desk));
    let said = vec![works(30), rests(30, 40, "Two.")];
    agent.hear("t", said, Instant::now());
    let no_such = Err(NotSettled::NoSuchEnd);
    assert_eq!(desk.work.settle(task.id, first, Settled::PutAway), no_such);
    let second = id_of(&only_end(&desk));
    assert_eq!(desk.work.standing_end(task.id), Some(second));
    assert_eq!(desk.work.settle(task.id, second, Settled::PutAway), Ok(()));
    desk.restart();
    assert_eq!(only_end(&desk).came.settled, Settled::PutAway);
}

#[test]
fn an_end_the_disk_does_not_take_as_read_is_not_read() {
    let desk = Desk::new();
    let task = begun(&desk);
    let said = vec![works(10), rests(10, 20, "One.")];
    agent_of(&desk, task.id).hear("t", said, Instant::now());
    let end = Uuid::parse_str(&only_end(&desk).came.id.0).unwrap();
    let kept = desk.at("home/kept");
    fs::set_permissions(&kept, fs::Permissions::from_mode(0o500)).unwrap();
    let settled = desk.work.settle(task.id, end, Settled::Read);
    fs::set_permissions(&kept, fs::Permissions::from_mode(0o700)).unwrap();
    assert_eq!(settled, Err(NotSettled::NotSaved));
    assert_eq!(only_end(&desk).came.settled, Settled::Not);
}

#[test]
fn a_line_without_an_end_and_one_with_a_later_builds_end_both_read_as_a_work() {
    let mut desk = Desk::new();
    let task = begun(&desk);
    let line = line_of(&desk, &task);
    for field in ["reportAsked", "lastTurn", "whatCame"] {
        assert_eq!(line.get(field), None, "{field}");
    }
    let mut later = line;
    later["whatCame"] = json!({ "turn": 90, "how": "asked", "points": [1, 2] });
    let file = desk.at(&format!("home/kept/{}.json", task.session));
    fs::write(&file, later.to_string()).unwrap();
    desk.restart();
    let rows = desk.work.list().unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(desk.work.ends().unwrap(), []);
    desk.work.rename(rows[0].id, "Login").unwrap();
    later["name"] = json!("Login");
    assert_eq!(line_of(&desk, &task), later);
}

#[test]
fn the_agent_gets_the_shown_sentence_and_nothing_else_of_the_task_does() {
    let desk = Desk::new();
    let shown = |message: &str| match desk.work.preview(
        &desk.at("shop"),
        message,
        None,
        &ForThisTask::default(),
        ReportAsked::Yes,
    ) {
        Preview::Would { report_request, .. } => report_request,
        Preview::Refused { why } => panic!("{why:?}"),
    };
    assert_eq!(shown("fix login"), Some(REPORT_REQUEST));
    assert_eq!(shown("  "), None);
    assert_eq!(shown("/review"), None);
    let starts = |message: &str, report| {
        let ask = Ask {
            report,
            ..desk.ask(message)
        };
        let StartAnswer::Started { task } = desk.work.start(&Turns::of_the_app(), &ask) else {
            panic!()
        };
        desk.wait_for_begin(task.id);
        task
    };
    let task = starts("fix login", ReportAsked::Yes);
    let sent = format!("fix login\n\n{REPORT_REQUEST}");
    assert_eq!(desk.message_of(task.id).unwrap(), sent);
    let line = line_of(&desk, &task);
    assert_eq!(
        (&task.branch, &task.title),
        (&"fix-login".into(), &"fix login".into())
    );
    assert_eq!(
        (&line["work"], &line["reportAsked"]),
        (&json!("fix login"), &json!(true))
    );

    let command = starts("/review", ReportAsked::Yes);
    assert_eq!(desk.message_of(command.id).unwrap(), "/review");
    assert_eq!(line_of(&desk, &command).get("reportAsked"), None);
    let without = starts("fix logout", ReportAsked::No);
    assert_eq!(desk.message_of(without.id).unwrap(), "fix logout");
}

#[test]
fn the_sentence_counts_for_the_length_of_the_message() {
    let desk = Desk::new();
    let long = "a".repeat(LONGEST_MESSAGE);
    let problem = |report| match desk.work.preview(
        &desk.at("shop"),
        &long,
        Some("long"),
        &ForThisTask::default(),
        report,
    ) {
        Preview::Would { problem, .. } => problem,
        Preview::Refused { why } => panic!("{why:?}"),
    };
    let without = problem(ReportAsked::No);
    let with = problem(ReportAsked::Yes);
    assert_ne!(with, without);
    assert!(matches!(with, Some(Refusal::TooLong { .. })), "{with:?}");
}

#[test]
fn what_comes_after_a_report_that_was_put_away_stands_as_a_new_end() {
    let mut desk = Desk::new();
    let task = begun(&desk);
    let agent = agent_of(&desk, task.id);
    let said = vec![works(10), rests(10, 20, REPORT)];
    agent.hear("t", said, Instant::now());
    let report = only_end(&desk);
    // Beside a report that stands, how the newest turn ended is told.
    let said = vec![works(22), ends(22, 25, FAILED)];
    agent.hear("t", said, Instant::now());
    let why = WhyStopped::Failed;
    let beside = only_end(&desk).came;
    assert_eq!(beside.id, report.came.id);
    assert_eq!(
        beside.last_ended.unwrap().how,
        HowItEnded::BeforeItsEnd { why }
    );

    let away = desk.work.settle(task.id, id_of(&report), Settled::PutAway);
    assert_eq!(away, Ok(()));
    let said = vec![works(30), ends(30, 40, FAILED)];
    agent.hear("t", said, Instant::now());
    let failed = only_end(&desk);
    assert_ne!(failed.came.id, report.came.id);
    assert_eq!(failed.came.how, HowItEnded::BeforeItsEnd { why });
    assert_eq!(failed.came.settled, Settled::Not);
    desk.restart();
    assert_eq!(only_end(&desk).came, failed.came);
}

#[test]
fn a_line_that_was_taken_off_does_not_come_back_with_what_the_agent_said() {
    let desk = Desk::new();
    let task = begun(&desk);
    let agent = agent_of(&desk, task.id);
    let file = desk.at(&format!("home/kept/{}.json", task.session));
    let said = vec![works(10), rests(10, 20, "One.")];
    agent.hear("t", said, Instant::now());
    // As another Atlas does it.
    fs::remove_file(&file).unwrap();
    let said = vec![works(30), rests(30, 40, "Two.")];
    agent.hear("t", said, Instant::now());
    assert!(!file.exists());
    desk.work.rename(task.id, "Login").unwrap();
    let line = fs::read_to_string(&file).unwrap_or_default();
    assert!(!line.contains("One.") && !line.contains("Two."), "{line}");
}

#[test]
fn an_end_that_nothing_tells_of_ends_its_turn_all_the_same() {
    let mut desk = Desk::new();
    let task = begun(&desk);
    let agent = agent_of(&desk, task.id);
    let said = vec![works(10), rests(10, 20, "One.")];
    agent.hear("t", said, Instant::now());
    let one = only_end(&desk);
    let said = vec![works(30), ends(30, 40, Ended::NotTold)];
    agent.hear("t", said, Instant::now());
    assert_eq!(line_of(&desk, &task)["lastTurn"]["endedAt"], json!(40));
    desk.restart();
    assert_eq!(only_end(&desk).came.id, one.came.id, "Atlas was not closed");
}

#[test]
fn a_clock_that_was_set_back_loses_no_end() {
    let mut desk = Desk::new();
    let task = begun(&desk);
    let agent = agent_of(&desk, task.id);
    let said = vec![works(1_000), rests(1_000, 1_020, "One.")];
    agent.hear("t", said, Instant::now());
    let said = vec![works(30), rests(30, 40, "Two.")];
    agent.hear("t", said, Instant::now());
    desk.restart();
    let whole = Whole::Yes;
    let text = "Two.".to_owned();
    assert_eq!(only_end(&desk).came.told, AgentTold::Words { text, whole });
}

#[test]
fn what_is_said_in_another_conversation_of_the_terminal_is_not_the_tasks() {
    let desk = Desk::new();
    let task = begun(&desk);
    let agent = agent_of(&desk, task.id);
    let own = goes_on_as(5, task.session);
    let said = vec![own, works(10), rests(10, 20, "One."), works(30)];
    agent.hear("t", said, Instant::now());
    let one = only_end(&desk).came.id;
    let other = goes_on_as(50, Uuid::from_u128(9));
    let said = vec![other, works(60), rests(60, 70, "Of another."), works(80)];
    agent.hear("t", said, Instant::now());
    assert_eq!(only_end(&desk).came.id, one);
    let turn = &line_of(&desk, &task)["lastTurn"];
    assert_eq!(
        (&turn["beganAt"], &turn["endedAt"]),
        (&json!(30), &json!(50))
    );
    let back = goes_on_as(90, task.session);
    let said = vec![back, works(100), rests(100, 110, "Two.")];
    agent.hear("t", said, Instant::now());
    assert_ne!(only_end(&desk).came.id, one);
}

/// Every command is a run of the tests.
struct AllAreTests;

impl crate::ReadsCommands for AllAreTests {
    fn checks_of(&self, _: &str) -> crate::CommandChecks {
        crate::CommandChecks {
            kinds: vec![crate::KindOfCheck {
                kind: crate::CheckKind::Test,
                edits_first: false,
            }],
            end_is_proof: true,
            ends_with_a_check: true,
            ..crate::CommandChecks::default()
        }
    }
}

fn runs_tests(began: u64, at: u64, state: StepState) -> Heard {
    let given = Wanted::Command {
        command: "pnpm test".into(),
        description: None,
        in_background: false,
        limit_ms: None,
        others: Vec::new(),
    };
    let what = Step {
        tool: "Bash".into(),
        is_atlas: false,
        does: Does::Run,
        files: Vec::new(),
        command: None,
        description: None,
        is_cut: false,
        changed: None,
        helper: None,
    };
    let said = Said::Step {
        of: ItemKey::new("call"),
        turn: ItemKey::new(format!("turn-{began}")),
        what: Some(what),
        state,
        detail: StepDetail {
            given: Some(Arc::new(given)),
            returned: None,
            ..StepDetail::default()
        },
    };
    heard(at, said)
}

#[test]
fn the_checks_atlas_saw_stand_beside_the_end_also_after_a_restart_and_a_later_turn_adds_to_them() {
    let mut desk = Desk::new();
    let task = begun(&desk);
    let hears = |desk: &Desk, id, said| {
        let agent = OfTask::new(
            id,
            ("claude", PathBuf::from("/task")),
            Arc::new(Nobody),
            Some(Arc::new(AllAreTests)),
            Arc::downgrade(&desk.work.held),
        );
        agent.hear("t", said, Instant::now());
    };
    let first = vec![
        works(10),
        runs_tests(10, 11, StepState::Runs),
        runs_tests(10, 15, StepState::Failed),
        rests(10, 20, REPORT),
    ];
    hears(&desk, task.id, first);
    let seen = only_end(&desk).checks.unwrap();
    assert_eq!(seen.runs.len(), 1);
    assert_eq!(seen.runs[0].outcome, CheckOutcome::Failed { tests: None });
    assert_eq!(seen.heard, HeardOf::All);

    desk.restart();
    let end = only_end(&desk);
    assert_eq!(end.checks, Some(seen));

    let id = Uuid::parse_str(&end.task.0).unwrap();
    let later = vec![
        works(30),
        runs_tests(30, 31, StepState::Runs),
        runs_tests(30, 35, StepState::Done),
        rests(30, 40, "Done."),
    ];
    hears(&desk, id, later);
    let end = only_end(&desk);
    assert_eq!(end.came.since, Since::WentOn, "the report stands");
    let seen = end.checks.unwrap();
    assert_eq!(seen.runs.len(), 1);
    assert_eq!(seen.runs[0].outcome, CheckOutcome::Passed { tests: None });

    hears(
        &desk,
        id,
        vec![works(50), runs_tests(50, 51, StepState::Runs)],
    );
    desk.restart();
    assert_eq!(only_end(&desk).checks.unwrap().heard, HeardOf::Parts);
}

#[test]
fn the_checks_of_a_turn_that_ended_with_atlas_are_kept_as_parts() {
    let mut desk = Desk::new();
    let task = begun(&desk);
    let agent = OfTask::new(
        task.id,
        ("claude", PathBuf::from("/task")),
        Arc::new(Nobody),
        Some(Arc::new(AllAreTests)),
        Arc::downgrade(&desk.work.held),
    );
    let said = vec![
        works(10),
        runs_tests(10, 11, StepState::Runs),
        runs_tests(10, 15, StepState::Failed),
    ];
    agent.hear("t", said, Instant::now());
    desk.work.stop();
    agent.hear("t", vec![heard(20, Said::Gone)], Instant::now());
    desk.restart();
    let seen = only_end(&desk).checks.unwrap();
    assert_eq!(seen.runs.len(), 1);
    assert_eq!(seen.runs[0].outcome, CheckOutcome::Failed { tests: None });
    assert_eq!(seen.heard, HeardOf::Parts);
}

#[test]
fn a_task_with_turns_that_an_older_build_heard_says_that_it_saw_parts() {
    let desk = Desk::new();
    let task = begun(&desk);
    agent_of(&desk, task.id).hear("t", vec![works(10), rests(10, 20, REPORT)], Instant::now());
    assert_eq!(only_end(&desk).checks, None);
    let agent = OfTask::new(
        task.id,
        ("claude", PathBuf::from("/task")),
        Arc::new(Nobody),
        Some(Arc::new(AllAreTests)),
        Arc::downgrade(&desk.work.held),
    );
    agent.hear("t", vec![works(30), rests(30, 40, "Done.")], Instant::now());
    let seen = only_end(&desk).checks.unwrap();
    assert_eq!((seen.runs.len(), seen.heard), (0, HeardOf::Parts));
}
