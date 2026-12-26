//! What came of a task as its line keeps it, over a restart and beside another build of Atlas.

use agent_talk::{Ended, Heard, ItemKey, LastWords, RunsOn, Said, SaidAt};
use serde_json::{Value, json};
use terminal_host::HearsTalk;

use super::*;
use crate::report::{AgentTold, REPORT_REQUEST, Section};
use crate::tasks::ends::OfTask;
use crate::what_came::{HowItEnded, Settled, Since, StillRuns, WhyStopped};

const REPORT: &str = "All links work.\n\n**Did:**\n- Fixed `src/login.ts`\n\n**Decided:**\n- None\n\n\
**Left out:**\n- The old page\n\n**Not checked:**\n- Safari";

struct Nobody;

impl Talks for Nobody {
    fn opened(&self, _: Uuid, _: &str) {}

    fn hear(&self, _: Uuid, _: &str, _: Vec<Heard>, _: Instant) -> Option<Instant> {
        None
    }

    fn forgotten(&self, _: Uuid, _: &str) {}

    fn left_the_list(&self, _: Uuid) {}
}

/// The ear a terminal of the task has, without the terminal.
fn agent_of(desk: &Desk, task: Uuid) -> OfTask {
    OfTask::new(task, Arc::new(Nobody), Arc::downgrade(&desk.work.held))
}

fn heard(at: u64, said: Said) -> Heard {
    Heard {
        at: SaidAt::epoch_micros(at * 1_000),
        said,
    }
}

fn works(at: u64) -> Heard {
    let turn = ItemKey::new(format!("turn-{at}"));
    heard(at, Said::Works { turn })
}

fn rests(began: u64, at: u64, last: &str) -> Heard {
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
    assert_eq!(line["lastTurn"], json!({ "beganAt": 10, "endedAt": 20 }));
    assert_eq!(line["whatCame"]["isReport"], json!(true));

    desk.restart();
    let after = only_end(&desk);
    assert_eq!(after.came, end.came);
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
    assert_eq!(only_end(&desk).came, report.came);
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
    let id = |end: &TaskEnd| Uuid::parse_str(&end.came.id.0).unwrap();
    let first = id(&only_end(&desk));
    let said = vec![works(30), rests(30, 40, "Two.")];
    agent.hear("t", said, Instant::now());
    let no_such = Err(NotSettled::NoSuchEnd);
    assert_eq!(desk.work.settle(task.id, first, Settled::PutAway), no_such);
    let second = id(&only_end(&desk));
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
    later["whatCame"] = json!({ "at": 90, "how": "asked", "points": [1, 2] });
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
    let shown =
        |message: &str| match desk
            .work
            .preview(&desk.at("shop"), message, None, ReportAsked::Yes)
        {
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
    let problem = |report| match desk
        .work
        .preview(&desk.at("shop"), &long, Some("long"), report)
    {
        Preview::Would { problem, .. } => problem,
        Preview::Refused { why } => panic!("{why:?}"),
    };
    let without = problem(ReportAsked::No);
    let with = problem(ReportAsked::Yes);
    assert_ne!(with, without);
    assert!(matches!(with, Some(Refusal::TooLong { .. })), "{with:?}");
}
