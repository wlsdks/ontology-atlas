//! One made-up task as the hooks of Claude Code 2.1.358 would report it, by their public reference. No
//! word of it is from a real conversation. What is heard goes through the fold, as a person sees it.

mod ends_late;

use std::path::Path;
use std::time::Instant;

use agent_programs::{ClaudeCode, Codex};
use agent_talk::program::TalkProgram as _;
use agent_talk::{Answers, Can, FailedBy, Leave, Order};
use serde_json::{Value, json};
use turn_engine::{
    AnswerGiven, HowHeard, LineBody, Talk, TalkChange, TalkLine, TalkStanding, TalkView,
};

use super::*;
use crate::talk::steps::Offers;
use crate::work_folder::WorkFolder;
use Happens::{Allows, Hook, Types};

const FOLDER: &str = "/work/lamps";
const ATLAS: &str = "atlas-vault-0f3a";

fn of_run() -> OfRun {
    OfRun {
        program: &ClaudeCode,
        folder: WorkFolder::of(Path::new(FOLDER)),
        atlas_server: Some(ATLAS.to_owned()),
        begins: None,
        offers: Offers::AreLeftOut,
    }
}

struct Scene {
    runner: Runner,
    talk: Talk,
    now: Instant,
    /// The page's own, made of the changes alone.
    page: TalkView,
}

#[derive(Clone)]
enum Happens {
    Hook(Value),
    /// The person lets the open question go here.
    Allows,
    /// A key in the terminal.
    Types,
}

fn at(second: usize) -> SaidAt {
    SaidAt::epoch_micros((second as u64 + 1) * 1_000_000)
}

fn hook(name: &str, fields: &Value) -> Value {
    let mut report = json!({ "session_id": "s", "cwd": FOLDER, "hook_event_name": name });
    let all = report.as_object_mut().unwrap();
    all.extend(fields.as_object().unwrap().clone());
    report
}

fn prompt(text: &str) -> Value {
    hook("UserPromptSubmit", &json!({ "prompt": text }))
}

fn words(turn: &str, message: &str, index: u32, is_final: bool, delta: &str) -> Value {
    let fields = json!({
        "turn_id": turn, "message_id": message, "index": index, "final": is_final, "delta": delta
    });
    hook("MessageDisplay", &fields)
}

fn tool(event: &str, id: &str, tool: &str, input: &Value) -> Value {
    let fields = json!({
        "tool_name": tool, "tool_use_id": id, "tool_input": input,
        "tool_response": { "stdout": "3" }
    });
    hook(event, &fields)
}

fn asks(tool: &str, input: &Value) -> Value {
    let fields = json!({ "tool_name": tool, "tool_input": input });
    hook("PermissionRequest", &fields)
}

fn stop(last: &str) -> Value {
    let fields = json!({ "last_assistant_message": last, "background_tasks": [] });
    hook("Stop", &fields)
}

fn count() -> Value {
    json!({ "command": "ls | wc -l", "description": "Count" })
}

fn the_task() -> Vec<Happens> {
    let edit = json!({
        "file_path": format!("{FOLDER}/count.txt"), "old_string": "2", "new_string": "3"
    });
    vec![
        Hook(hook("SessionStart", &json!({ "source": "startup" }))),
        Hook(prompt("How many lamps are there?")),
        Hook(words("t1", "m1", 0, false, "I will count them.\n")),
        Hook(words("t1", "m1", 1, true, "One moment.")),
        Hook(tool("PreToolUse", "u1", "Bash", &count())),
        Hook(asks("Bash", &count())),
        Allows,
        Hook(tool("PostToolUse", "u1", "Bash", &count())),
        Hook(tool("PreToolUse", "u2", "Edit", &edit)),
        Hook(asks("Edit", &edit)),
        Types,
        Hook(tool("PostToolUse", "u2", "Edit", &edit)),
        // It waits, and goes out as the turn ends.
        Hook(prompt("And which are lit?")),
        Hook(words("t1", "m2", 0, false, "There are three lamps.\n")),
        Hook(stop("There are three lamps.\nI wrote it down.")),
        Hook(words("t1", "m2", 1, true, "I wrote it down.")),
        Hook(words("t2", "m3", 0, true, "Two are lit.")),
        Hook(stop("Two are lit.")),
        Hook(prompt("Turn them off")),
        Hook(words("t3", "m4", 0, true, "They are off.")),
        Hook(stop("They are off.")),
    ]
}

const THE_ROWS: [&str; 12] = [
    "person: How many lamps are there?",
    "agent: I will count them.\nOne moment.",
    "step: Bash Done",
    "answer: allowed",
    "step: Edit Done",
    "answer: in the terminal",
    "person: And which are lit?",
    "agent: There are three lamps.\nI wrote it down.",
    "agent: Two are lit.",
    "person: Turn them off",
    "agent: They are off.",
    "stands: Answered",
];

impl Scene {
    fn new() -> Self {
        let talk = Talk::new(Can {
            answers: Answers::HereOrElsewhere,
        });
        Self {
            runner: Runner::new(of_run(), None, at(0)),
            page: talk.view().clone(),
            talk,
            now: Instant::now(),
        }
    }

    fn play(script: &[(usize, Happens)]) -> Self {
        let mut scene = Self::new();
        for (second, happens) in script {
            scene.happens(*second, happens);
        }
        scene.last_words_never_come();
        scene
    }

    fn happens(&mut self, second: usize, happens: &Happens) {
        let at = at(second);
        match happens {
            Happens::Hook(report) => {
                let written = report.to_string();
                let program = self.runner.run.program;
                self.runner.named(at, program.named(written.as_bytes()));
                match program.report(written.as_bytes()) {
                    Some(Report::Asks(request)) => {
                        let id = ItemKey::new(format!("ask-{second}"));
                        self.runner.ask(at, id, request, Waits::ForUs);
                    }
                    Some(report) => self.runner.hear(at, report),
                    None => self.runner.missed(at, WhyMissed::Unreadable),
                }
            }
            Happens::Allows => {
                let asks = self.talk.view().asks.first();
                let Some(ask) = asks.map(|ask| ask.id.as_str().to_owned()) else {
                    return;
                };
                if let Ok(Order::LetGo { right, .. }) = self.talk.let_go(&ask, Leave::Once, ()) {
                    self.runner.answered(at, right.ask(), Reply::LetGo);
                }
            }
            Happens::Types => {
                let asks = self.talk.view().asks.iter();
                let asks: Vec<ItemKey> = asks.map(|ask| ask.id.clone()).collect();
                self.runner.left_to_the_terminal(at, &asks);
            }
        }
        self.follow();
    }

    fn follow(&mut self) {
        for heard in self.runner.said() {
            self.talk.hear(heard, self.now);
        }
        for change in self.talk.changes() {
            if let TalkChange::Added { line, .. } | TalkChange::Became { line } = &change {
                let names = |turn: &ItemKey| self.page.turns.iter().any(|told| told.id == *turn);
                let is_told = line.turn.as_ref().is_none_or(names);
                assert!(is_told, "a line names a turn before it is told");
            }
            self.page.take(change);
        }
        assert!(self.page == *self.talk.view(), "a page saw another talk");
    }

    fn last_words_never_come(&mut self) {
        if let Some(until) = self.talk.waits_until() {
            self.talk.pass_time(until);
            self.follow();
        }
    }

    fn rows(&self) -> Vec<String> {
        let view = self.talk.view();
        let rows = view.lines.iter().map(row);
        rows.chain([format!("stands: {:?}", view.stands)]).collect()
    }

    fn line(&self, id: &str) -> &TalkLine {
        let mut lines = self.talk.view().lines.iter();
        lines.find(|line| line.id.as_str() == id).unwrap()
    }
}

fn row(line: &TalkLine) -> String {
    match &line.body {
        LineBody::Person { text, .. } if line.turn.is_none() => format!("waits: {text}"),
        LineBody::Person { text, .. } => format!("person: {text}"),
        LineBody::Words { text, heard, .. } => match heard {
            HowHeard::Whole => format!("agent: {text}"),
            HowHeard::Growing | HowHeard::NotWhole { .. } => format!("agent?: {text}"),
        },
        LineBody::Step { step, state, .. } => format!("step: {} {state:?}", step.tool),
        LineBody::Answer { answer, .. } => match answer {
            AnswerGiven::Allowed => "answer: allowed".into(),
            AnswerGiven::Elsewhere => "answer: in the terminal".into(),
            _ => "answer: another".into(),
        },
        LineBody::Gap { .. } => "gap".into(),
    }
}

fn in_order() -> Vec<(usize, Happens)> {
    the_task().into_iter().enumerate().collect()
}

/// Whether a row says something definite, which must then be so.
fn is_definite(row: &str) -> bool {
    let is_open = row.starts_with("agent?") || row.starts_with("waits") || row == "gap";
    !is_open && !row.ends_with("NotTold") && !row.ends_with("Runs") && !row.starts_with("stands")
}

fn is_said(row: &str) -> bool {
    row.starts_with("person") || row.starts_with("agent")
}

/// Every definite row is a true one and none stands twice. What was said stands in the true order, where a
/// message that waited may stand at its turn; a step of which only the end was heard stands where it ended.
fn claims_nothing_false(rows: &[String], what: &str) {
    let definite = rows
        .iter()
        .map(String::as_str)
        .filter(|row| is_definite(row));
    let (said, done): (Vec<&str>, Vec<&str>) = definite.partition(|row| is_said(row));
    let mut left: Vec<&str> = THE_ROWS.into_iter().filter(|row| !is_said(row)).collect();
    for row in done {
        let place = left.iter().position(|one| *one == row);
        assert!(place.is_some(), "[R-TURN-17] {what}: {row} in {rows:?}");
        left.remove(place.unwrap());
    }
    let mut at_its_turn: Vec<&str> = THE_ROWS.into_iter().filter(|row| is_said(row)).collect();
    let is_so = |order: &[&str]| {
        let mut order = order.iter();
        said.iter().all(|row| order.any(|one| one == row))
    };
    let as_typed = is_so(&at_its_turn);
    at_its_turn.swap(2, 3);
    assert!(
        as_typed || is_so(&at_its_turn),
        "[R-TURN-17] {what}: {rows:?}"
    );
}

#[test]
fn a_task_reads_as_it_happened() {
    assert_eq!(Scene::play(&in_order()).rows(), THE_ROWS);
}

#[test]
fn a_report_that_is_heard_later_changes_nothing() {
    let script = in_order();
    for from in 0..script.len() {
        for to in from + 1..script.len() {
            let mut late = script.clone();
            let one = late.remove(from);
            // What was not heard yet cannot be let go here.
            if !matches!(one.1, Hook(_)) || matches!(script[from + 1].1, Allows) {
                continue;
            }
            late.insert(to, one);
            let rows = Scene::play(&late).rows();
            let what = format!("{from} heard after {to}");
            if to == from + 1 && matches!(script[to].1, Hook(_)) {
                assert_eq!(rows, THE_ROWS, "{what}");
            } else {
                claims_nothing_false(&rows, &what);
            }
        }
    }
}

#[test]
fn a_lost_report_leaves_nothing_false() {
    let script = in_order();
    let is_report = |lost: &usize| matches!(script[*lost].1, Hook(_));
    for lost in (0..script.len()).filter(is_report) {
        let mut heard = script.clone();
        heard.remove(lost);
        let rows = Scene::play(&heard).rows();
        claims_nothing_false(&rows, &format!("{lost} lost"));
        // The hook that could not reach Atlas notes when it was.
        let mut scene = Scene::new();
        for (second, happens) in &heard {
            if *second == lost + 1 {
                scene.runner.missed(at(lost), WhyMissed::Lost);
            }
            scene.happens(*second, happens);
        }
        scene.last_words_never_come();
        claims_nothing_false(&scene.rows(), &format!("{lost} noted as lost"));
    }
}

#[test]
fn a_lost_stop_never_reads_as_answered() {
    let script = in_order();
    let lost = script.len() - 1;
    let mut scene = Scene::play(&script[..lost]);
    assert_eq!(scene.talk.view().stands, TalkStanding::Works);
    let idle = hook(
        "Notification",
        &json!({ "notification_type": "idle_prompt" }),
    );
    scene.happens(lost + 60, &Happens::Hook(idle));
    let stands = scene.talk.view().stands;
    assert_eq!(stands, TalkStanding::Unknown, "[R-TURN-17] a lost stop");
}

#[test]
fn a_turn_that_failed_says_by_what_and_shows_no_text_of_it() {
    let mut scene = Scene::play(&in_order()[..4]);
    let failure = json!({ "error": "rate_limit", "last_assistant_message": "API Error: limit" });
    scene.happens(4, &Happens::Hook(hook("StopFailure", &failure)));
    let view = scene.talk.view();
    let by = FailedBy::RateLimit;
    assert_eq!(view.turns[0].ended, Some(Ended::Failed { by }));
    assert_eq!(view.stands, TalkStanding::Failed);
    assert!(!scene.rows().iter().any(|row| row.contains("API Error")));
}

#[test]
fn a_turn_that_failed_leaves_running_what_was_heard_of() {
    let fails = |scene: &mut Scene, second| {
        let failure = json!({ "error": "authentication_failed" });
        scene.happens(second, &Happens::Hook(hook("StopFailure", &failure)));
        scene.talk.left_running()
    };
    let mut scene = Scene::new();
    scene.happens(1, &Happens::Hook(prompt("one")));
    assert_eq!(fails(&mut scene, 2), Some(RunsOn::Nothing));
    scene.happens(3, &Happens::Hook(prompt("two")));
    let helper = json!({ "last_assistant_message": "", "background_tasks": [{ "id": "h" }] });
    scene.happens(4, &Happens::Hook(hook("Stop", &helper)));
    scene.happens(5, &Happens::Hook(prompt("three")));
    assert_eq!(
        fails(&mut scene, 6),
        Some(RunsOn::MayBe),
        "a helper of before"
    );
    scene.happens(7, &Happens::Hook(prompt("four")));
    scene.happens(
        8,
        &Happens::Hook(tool("PreToolUse", "u9", "Bash", &count())),
    );
    assert_eq!(
        fails(&mut scene, 9),
        Some(RunsOn::MayBe),
        "a call that is open"
    );
}

#[test]
fn a_step_of_which_only_the_end_was_heard_has_no_start() {
    let started = |scene: &Scene| match scene.line("u1").body {
        LineBody::Step { started_at, .. } => started_at,
        _ => panic!("a step"),
    };
    let mut scene = Scene::play(&in_order()[..4]);
    scene.happens(
        7,
        &Happens::Hook(tool("PostToolUse", "u1", "Bash", &count())),
    );
    assert_eq!(started(&scene), None);
    scene.happens(
        4,
        &Happens::Hook(tool("PreToolUse", "u1", "Bash", &count())),
    );
    assert_eq!(started(&scene), at(4).moment());
    assert_eq!(scene.rows()[2], "step: Bash Done");
}

#[test]
fn a_session_that_goes_on_says_that_more_was_said() {
    let mut scene = Scene::new();
    let resumed = hook("SessionStart", &json!({ "source": "resume" }));
    scene.happens(0, &Happens::Hook(resumed));
    assert!(scene.talk.view().has_unheard_past);
}

#[test]
fn a_question_names_the_one_step_it_is_for() {
    let mut scene = Scene::play(&in_order()[..6]);
    let ask = &scene.talk.view().asks[0];
    assert_eq!(ask.step.as_ref().map(ItemKey::as_str), Some("u1"));
    // Two that are the same cannot be told apart.
    for id in ["u8", "u9"] {
        let begun = tool("PreToolUse", id, "Bash", &json!({ "command": "date" }));
        scene.happens(6, &Happens::Hook(begun));
    }
    scene.happens(
        7,
        &Happens::Hook(asks("Bash", &json!({ "command": "date" }))),
    );
    assert!(scene.talk.view().asks[1].step.is_none());
}

#[test]
fn a_refusal_here_ends_its_step_and_an_escape_stops_it() {
    let mut scene = Scene::play(&in_order()[..6]);
    let ask = scene.talk.view().asks[0].id.as_str().to_owned();
    let refused = scene.talk.refuse::<()>(&ask, "No".into());
    assert!(refused.is_ok());
    scene
        .runner
        .answered(at(6), &ItemKey::new(ask), Reply::Refused);
    scene.follow();
    let state = |scene: &Scene, id: &str| match &scene.line(id).body {
        LineBody::Step { state, .. } => *state,
        _ => panic!("a step"),
    };
    assert_eq!(state(&scene, "u1"), StepState::Refused);
    let begun = tool("PreToolUse", "u5", "Bash", &count());
    scene.happens(7, &Happens::Hook(begun));
    scene.happens(
        8,
        &Happens::Hook(hook("Interrupt", &json!({ "reason": "stop" }))),
    );
    assert_eq!(state(&scene, "u5"), StepState::Stopped);
    assert_eq!(scene.talk.view().stands, TalkStanding::Stopped);
}

/// The first turn of Codex, which the person stopped while `c1` ran in it.
fn stopped_in_a_command_of_codex() -> Scene {
    let mut scene = Scene::new();
    scene.runner.run.program = &Codex;
    let of_the_turn = |name: &str, fields: &Value| {
        let mut report = hook(name, fields);
        report["turn_id"] = json!("t1");
        report
    };
    let command = json!({ "command": "sleep 90" });
    scene.heard(
        1,
        &of_the_turn("UserPromptSubmit", &json!({ "prompt": "Wait" })),
    );
    let began = json!({ "tool_name": "Bash", "tool_use_id": "c1", "tool_input": command });
    scene.heard(2, &of_the_turn("PreToolUse", &began));
    let other = json!({ "tool_name": "web_search", "tool_use_id": "c2", "tool_input": {} });
    scene.heard(3, &of_the_turn("PreToolUse", &other));
    scene.heard(4, &of_the_turn("Interrupt", &json!({})));
    scene
}

fn state_of(scene: &Scene, id: &str) -> StepState {
    match &scene.line(id).body {
        LineBody::Step { state, .. } => *state,
        _ => panic!("a step"),
    }
}

#[test]
fn a_command_that_codex_leaves_at_a_stop_is_stopped_only_once_it_is_over() {
    for (ends, reads) in [
        (StepState::Done, StepState::Done),
        (StepState::Failed, StepState::Stopped),
    ] {
        let mut scene = stopped_in_a_command_of_codex();
        assert_eq!(scene.talk.view().stands, TalkStanding::Stopped);
        assert_eq!(state_of(&scene, "c1"), StepState::Runs);
        assert_eq!(state_of(&scene, "c2"), StepState::Stopped, "no command");
        assert_eq!(scene.talk.left_running(), Some(RunsOn::MayBe));
        assert!(scene.runner.has_left_running());
        let over = Report::CallOver {
            id: "c1".into(),
            state: ends,
            returned: None,
        };
        scene.runner.hear(at(90), over);
        scene.follow();
        assert_eq!(state_of(&scene, "c1"), reads);
        assert!(!scene.runner.has_left_running());
        assert_eq!(scene.talk.view().stands, TalkStanding::Stopped);
    }
    let mut scene = stopped_in_a_command_of_codex();
    scene.runner.gone(at(5));
    scene.follow();
    assert_eq!(
        state_of(&scene, "c1"),
        StepState::Stopped,
        "it went with it"
    );
}

#[test]
fn a_command_that_a_whole_turn_left_is_stopped_with_its_program() {
    let mut scene = Scene::play(&[(0, Hook(prompt("Serve")))]);
    let serves = json!({ "command": "vite" });
    scene.happens(1, &Hook(tool("PreToolUse", "u1", "Bash", &serves)));
    let over = Report::TurnOver {
        turn: None,
        how: Ended::Whole,
    };
    scene.runner.hear(at(90), over);
    scene.follow();
    assert_eq!(state_of(&scene, "u1"), StepState::Runs);
    scene.runner.gone(at(91));
    scene.follow();
    assert_eq!(state_of(&scene, "u1"), StepState::Stopped);
}

#[test]
fn a_helper_asks_in_the_terminal_alone_and_goes_on_after_the_turn() {
    let mut scene = Scene::play(&in_order()[..4]);
    let mut happens = |second: usize, report: Value| scene.happens(second, &Happens::Hook(report));
    happens(4, of_a_helper(tool("PreToolUse", "h-1", "Bash", &count())));
    let request = ClaudeCode.report(of_a_helper(asks("Bash", &count())).to_string().as_bytes());
    scene.runner.hear(at(5), request.unwrap());
    scene.follow();
    assert_eq!(scene.talk.view().stands, TalkStanding::AsksElsewhere);
    let helper = scene.talk.view().asks[0].helper.as_ref().unwrap();
    assert_eq!(helper.name.as_deref(), Some("Explore"));
    let goes_on = json!({ "last_assistant_message": "I will count them.\nOne moment.", "background_tasks": [{}] });
    scene.happens(6, &Happens::Hook(hook("Stop", &goes_on)));
    assert_eq!(scene.talk.view().asks.len(), 1);
    let done = of_a_helper(tool("PostToolUse", "h-1", "Bash", &count()));
    scene.happens(7, &Happens::Hook(done));
    assert_eq!(scene.talk.view().stands, TalkStanding::Answered);
    assert_eq!(scene.talk.view().turns.len(), 1);
}

#[test]
fn a_form_that_is_not_known_shows_that_something_was_missed() {
    let mut scene = Scene::play(&in_order()[..2]);
    scene.happens(2, &Happens::Hook(hook("AnotherEvent", &json!({}))));
    assert_eq!(scene.rows()[1], "gap");
    assert_eq!(scene.talk.view().hears, turn_engine::Hears::Unreadable);
}

fn of_a_helper(mut report: Value) -> Value {
    report["agent_id"] = json!("h1");
    report["agent_type"] = json!("Explore");
    report
}

impl Scene {
    fn heard(&mut self, second: usize, report: &Value) {
        let report = ClaudeCode.report(report.to_string().as_bytes()).unwrap();
        self.runner.hear(at(second), report);
        self.follow();
    }
}

#[test]
fn a_step_that_ended_takes_its_question_back() {
    let question = |scene: &Scene| scene.talk.view().asks.len();
    for event in ["PostToolUse", "PostToolUseFailure"] {
        let mut scene = Scene::play(&in_order()[..6]);
        assert_eq!(question(&scene), 1);
        scene.heard(6, &tool(event, "u1", "Bash", &count()));
        assert_eq!(question(&scene), 0, "{event}");
        let rows = scene.rows();
        assert!(rows.contains(&"answer: in the terminal".into()), "{rows:?}");
    }
    // Its beginning was lost, so nothing says which step it is for but the tool.
    let mut script = in_order();
    script.truncate(6);
    script.remove(4);
    let mut scene = Scene::play(&script);
    scene.heard(
        6,
        &tool("PostToolUse", "u0", "Read", &json!({ "file_path": "/a" })),
    );
    assert_eq!(question(&scene), 1);
    scene.heard(7, &tool("PostToolUse", "u1", "Bash", &count()));
    assert_eq!(question(&scene), 0);
}

#[test]
fn a_question_of_a_step_that_is_over_already_takes_no_answer_here() {
    let mut script = in_order();
    let question = script.remove(5);
    script.truncate(7);
    script.remove(5);
    script.push(question);
    let scene = Scene::play(&script);
    let view = scene.talk.view();
    assert_ne!(view.stands, TalkStanding::Asks);
}

#[test]
fn a_question_of_a_helper_that_was_refused_in_the_terminal_goes() {
    let asked = || {
        let mut scene = Scene::play(&in_order()[..4]);
        scene.heard(4, &of_a_helper(tool("PreToolUse", "h-1", "Bash", &count())));
        scene.heard(5, &of_a_helper(asks("Bash", &count())));
        assert_eq!(scene.talk.view().asks.len(), 1);
        scene
    };
    let mut scene = asked();
    let read = json!({ "file_path": "/work/lamps/a" });
    scene.heard(6, &tool("PreToolUse", "u7", "Read", &read));
    assert_eq!(scene.talk.view().asks.len(), 1, "another agent's step");
    scene.heard(7, &of_a_helper(tool("PreToolUse", "h-2", "Read", &read)));
    assert!(scene.talk.view().asks.is_empty());
    let mut goes_on = stop("I will count them.\nOne moment.");
    let ends = goes_on.clone();
    goes_on["background_tasks"] = json!([{ "type": "subagent" }]);
    let mut scene = asked();
    scene.heard(6, &goes_on);
    assert_eq!(scene.talk.view().asks.len(), 1, "the helper may still wait");
    scene.heard(7, &prompt("Go on"));
    assert!(scene.talk.view().asks.is_empty());
    for over in [ends, hook("Interrupt", &json!({}))] {
        let mut scene = asked();
        scene.heard(6, &over);
        assert!(scene.talk.view().asks.is_empty(), "no helper is left");
        assert_ne!(scene.talk.view().stands, TalkStanding::AsksElsewhere);
        scene.heard(7, &over);
        assert!(scene.talk.view().asks.is_empty());
    }
}

#[test]
fn a_question_of_a_helper_stands_while_another_ones_end_begins_a_turn() {
    let mut goes_on = stop("One moment.");
    goes_on["background_tasks"] = json!([{ "type": "subagent" }]);
    let mut scene = Scene::play(&in_order()[..4]);
    scene.heard(4, &of_a_helper(tool("PreToolUse", "h-1", "Bash", &count())));
    scene.heard(5, &goes_on);
    scene.heard(6, &of_a_helper(asks("Bash", &count())));
    scene.heard(7, &prompt("<task-notification>\n</task-notification>"));
    scene.heard(8, &words("t9", "m9", 0, true, "One of two is over."));
    assert_eq!(scene.talk.view().asks.len(), 1, "a turn runs");
    scene.heard(9, &goes_on);
    assert_eq!(scene.talk.view().asks.len(), 1, "it is over");
    assert_eq!(scene.talk.view().stands, TalkStanding::AsksElsewhere);
    scene.heard(
        10,
        &of_a_helper(tool("PostToolUse", "h-1", "Bash", &count())),
    );
    assert!(scene.talk.view().asks.is_empty(), "answered");
}

#[test]
fn a_question_of_a_helper_goes_where_the_turn_was_over_before_it_asked() {
    let mut scene = Scene::play(&in_order()[..4]);
    let mut goes_on = stop("One moment.");
    goes_on["background_tasks"] = json!([{ "type": "subagent" }]);
    scene.heard(4, &goes_on);
    scene.heard(5, &of_a_helper(asks("Bash", &count())));
    assert_eq!(scene.talk.view().asks.len(), 1);
    scene.heard(6, &hook("Interrupt", &json!({})));
    assert!(scene.talk.view().asks.is_empty());
}

#[test]
fn a_line_keeps_the_beginning_of_a_long_command_and_the_details_all_of_it() {
    let mut scene = Scene::play(&in_order()[..4]);
    let long = "한글 ".repeat(15_000);
    let input = json!({ "command": long, "description": long });
    for number in 0..300 {
        let id = format!("l{number}");
        scene.heard(4 + number, &tool("PreToolUse", &id, "Bash", &input));
    }
    let view = serde_json::to_string(scene.talk.view()).unwrap();
    assert!(view.len() < 3 * 1024 * 1024, "{}", view.len());
    let line = |id: &str| serde_json::to_value(scene.line(id)).unwrap()["body"]["step"].take();
    let step = line("l299");
    let command = step["command"].as_str().unwrap();
    assert!(
        long.starts_with(command) && command.len() > 4_000,
        "{}",
        command.len()
    );
    assert_eq!(step["isCut"], true);
    let given = scene.talk.detail("l299").unwrap().given.clone().unwrap();
    assert!(matches!(&*given, agent_talk::Wanted::Command { command, .. } if *command == long));
}

#[test]
fn what_a_run_leaves_open_takes_no_more_than_its_part_of_the_limit() {
    let mut scene = Scene::new();
    let mut most = 0;
    let mut happens = |second: usize, report: &Value| {
        let report = ClaudeCode.report(report.to_string().as_bytes()).unwrap();
        let runner = &mut scene.runner;
        runner.hear(at(second), report);
        runner.said();
        let open = [runner.steps.len(), runner.asks.len(), runner.queued.len()];
        assert!(
            open.iter()
                .zip([256, 64, 256])
                .all(|(open, most)| *open <= most),
            "{open:?}"
        );
        most = most.max(runner.held_bytes());
    };
    // Each of a helper of its own, as one that goes on has its question over.
    let of = |number: usize, mut report: Value| {
        report["agent_id"] = json!(format!("h{number}"));
        report
    };
    for number in 0..600 {
        let id = format!("{number}-{}", "i".repeat(400));
        let begun = tool("PreToolUse", &id, "Bash", &count());
        happens(3 * number, &of(number, begun));
        happens(3 * number + 1, &of(number, asks("Bash", &count())));
        happens(3 * number + 2, &prompt("And then?"));
    }
    for number in 0..20 {
        happens(7_000 + 2 * number, &prompt("Go on"));
        happens(7_001 + 2 * number, &stop(&"한".repeat(100_000)));
    }
    assert!(most < 2 * 1024 * 1024, "{most}");
}

#[test]
fn questions_past_the_limit_are_told_without_what_they_ask() {
    let mut scene = Scene::play(&in_order()[..2]);
    let long = "c".repeat(1024 * 1024);
    for number in 0..16 {
        let input = json!({ "command": format!("{number}{long}") });
        scene.happens(2 + number, &Hook(asks("Bash", &input)));
    }
    let asks = &scene.talk.view().asks;
    let bytes: usize = asks.iter().map(|ask| ask.what.bytes()).sum();
    assert_eq!(asks.len(), 5);
    assert!(bytes <= ASKED_BYTES, "{bytes}");
}

#[test]
fn a_name_that_is_too_long_to_keep_is_a_form_that_is_not_known() {
    let report = |id: &str| tool("PreToolUse", id, "Bash", &count()).to_string();
    assert!(ClaudeCode.report(report("u1").as_bytes()).is_some());
    assert!(
        ClaudeCode
            .report(report(&"u".repeat(513)).as_bytes())
            .is_none()
    );
}

#[test]
fn a_tool_is_atlas_s_by_where_its_server_is_from_and_not_by_a_name_a_file_can_take() {
    let cases = [
        (ATLAS, Some("dynamic"), true),
        (ATLAS, Some("project"), false),
        (ATLAS, None, false),
        ("atlas-vault", Some("dynamic"), false),
    ];
    for (server, source, is_atlas) in cases {
        let named = format!("mcp__{server}__add_concept");
        let from_there = |mut report: Value| {
            if let Some(source) = source {
                report["mcp_server"] = json!({ "name": server, "source": source });
            }
            Happens::Hook(report)
        };
        let mut scene = Scene::play(&in_order()[..3]);
        let begins = tool("PreToolUse", "u1", &named, &json!({}));
        scene.happens(3, &from_there(begins));
        scene.happens(4, &from_there(asks(&named, &json!({}))));
        assert_eq!(
            scene.talk.view().asks[0].is_atlas,
            is_atlas,
            "{server} {source:?}"
        );
        let steps = scene.talk.view().lines.iter();
        let mut steps = steps.filter_map(|line| match &line.body {
            LineBody::Step { step, .. } => Some(step.is_atlas),
            _ => None,
        });
        assert_eq!(steps.next(), Some(is_atlas), "{server} {source:?}");
    }
}

#[test]
fn a_step_of_atlas_names_its_concepts_and_not_the_code_they_stand_for() {
    let named = |input: &Value, server: &str| {
        let name = format!("mcp__{server}__add_concept");
        let mut begins = tool("PreToolUse", "u1", &name, input);
        begins["mcp_server"] = json!({ "name": server, "source": "dynamic" });
        let mut scene = Scene::play(&in_order()[..3]);
        scene.heard(3, &begins);
        let step = serde_json::to_value(scene.line("u1")).unwrap()["body"]["step"].take();
        (step["files"].clone(), step["description"].clone())
    };
    let nothing = json!([]);
    let cases = [
        (
            json!({ "slug": "capabilities/a", "path": "src/a.ts", "title": "A" }),
            "capabilities/a",
        ),
        (
            json!({ "title": "Send a bill", "path": "src/a.ts" }),
            "Send a bill",
        ),
        (
            json!({ "concepts": [{ "slug": "domains/a", "path": "a" }, { "slug": "domains/b" }] }),
            "domains/a, domains/b",
        ),
        (
            json!({ "from": "domains/a", "to": "domains/b" }),
            "domains/a, domains/b",
        ),
    ];
    for (input, is) in cases {
        assert_eq!(
            named(&input, ATLAS),
            (nothing.clone(), json!(is)),
            "{input}"
        );
    }
    let reads = named(&json!({ "path": "src/a.ts" }), ATLAS);
    assert_eq!(reads, (json!(["src/a.ts"]), Value::Null));
    let of_another = named(&json!({ "slug": "a", "path": "src/a.ts" }), "other");
    assert_eq!(of_another, (json!(["src/a.ts"]), Value::Null));
}

#[test]
fn a_message_taken_into_the_turn_that_runs_keeps_its_place_between_the_lines_of_it() {
    let mut scene = Scene::new();
    let mut second = 0;
    let mut happens = |scene: &mut Scene, report: Value| {
        second += 1;
        scene.happens(second, &Hook(report));
    };
    happens(&mut scene, prompt("one"));
    happens(&mut scene, words("t1", "m1", 0, true, "I look."));
    happens(&mut scene, tool("PreToolUse", "u1", "Bash", &count()));
    happens(&mut scene, prompt("two"));
    let waits = scene.talk.view().lines.last().unwrap().clone();
    assert!(waits.turn.is_none());
    happens(&mut scene, tool("PostToolUse", "u1", "Bash", &count()));
    happens(&mut scene, words("t1", "m2", 0, true, "Both."));
    happens(&mut scene, stop("Both."));
    let read = [
        "person: one",
        "agent: I look.",
        "step: Bash Done",
        "person: two",
        "agent: Both.",
        "stands: Answered",
    ];
    assert_eq!(scene.rows(), read);
    let lines = &scene.talk.view().lines;
    assert_eq!(lines[3].id, waits.id);
    assert!(lines.iter().all(|line| line.turn == lines[0].turn));
}

#[test]
fn the_mode_and_the_model_are_those_that_were_named_last() {
    let mut scene = Scene::play(&in_order()[..2]);
    assert!(scene.talk.view().runs_with.mode.is_none());
    let mut names = |second: usize, beside: Value| {
        scene.happens(second, &Happens::Hook(hook("UserPromptSubmit", &beside)));
    };
    names(
        3,
        json!({ "prompt": "a", "permission_mode": "plan", "model": "opus" }),
    );
    names(5, json!({ "prompt": "b", "permission_mode": "default" }));
    // Heard late, and of a form that is no name.
    names(
        4,
        json!({ "prompt": "c", "permission_mode": "acceptEdits" }),
    );
    names(
        6,
        json!({ "prompt": "d", "permission_mode": 1, "model": "m".repeat(513) }),
    );
    // What a helper runs with is its own.
    names(
        7,
        json!({ "prompt": "e", "permission_mode": "plan", "model": "haiku", "agent_id": "h1" }),
    );
    let runs_with = &scene.talk.view().runs_with;
    assert_eq!(runs_with.mode.as_deref(), Some("default"));
    assert_eq!(runs_with.model.as_deref(), Some("opus"));
}

#[test]
fn a_turn_of_before_goes_on_under_its_own_key_and_nothing_is_called_missing() {
    let mut scene = Scene::new();
    let turn = ItemKey::new("of before");
    scene.runner.goes_on_from(HeardBefore::Works(TurnUnderWay {
        turn: turn.clone(),
        began: at(1),
    }));
    let works = Said::Works { turn: turn.clone() };
    let now = scene.now;
    scene.talk.hear(
        Heard {
            at: at(1),
            said: works,
        },
        now,
    );
    scene.happens(15, &Hook(stop("Done.")));
    scene.last_words_never_come();
    let view = scene.talk.view();
    let keys = view.turns.iter().map(|one| one.id.as_str());
    assert_eq!(keys.collect::<Vec<_>>(), [turn.as_str()]);
    assert_eq!(view.stands, TalkStanding::Answered);
}

#[test]
fn a_turn_counts_from_when_the_person_sent_what_it_answers() {
    let started_with = |text: &str| Runner::new(of_run(), Some(text.to_owned()), at(0));
    let since = |scene: &Scene, turn: usize| scene.talk.view().turns[turn].asked_at;
    let answers = |scene: &mut Scene| {
        scene.happens(15, &Hook(prompt("Say hi")));
        scene.happens(17, &Hook(stop("Hi.")));
    };

    let mut scene = Scene::new();
    scene.runner = started_with("Say hi");
    answers(&mut scene);
    assert_eq!(since(&scene, 0), at(0).moment(), "it was started with it");
    scene.happens(20, &Hook(prompt("And now?")));
    // Taken into the turn that runs.
    scene.happens(21, &Hook(prompt("Quick")));
    scene.happens(22, &Hook(tool("PreToolUse", "u1", "Bash", &count())));
    scene.happens(23, &Hook(tool("PostToolUse", "u1", "Bash", &count())));
    scene.happens(24, &Hook(stop("Now.")));
    assert_eq!(since(&scene, 1), at(20).moment());

    let mut scene = Scene::new();
    scene.runner = started_with("Say hi");
    scene.runner.typed_in_the_terminal();
    answers(&mut scene);
    assert_eq!(
        since(&scene, 0),
        None,
        "the person answered a question first"
    );

    let mut scene = Scene::new();
    scene.happens(17, &Hook(words("t1", "m1", 0, true, "Hi.")));
    assert_eq!(since(&scene, 0), None, "its message was not heard");
    scene.happens(15, &Hook(prompt("Say hi")));
    assert_eq!(since(&scene, 0), at(15).moment(), "it came late");
}

#[test]
fn what_claude_code_tells_itself_begins_a_turn_and_is_nobodys_message() {
    let its_own = "<task-notification>\n<status>completed</status>\n</task-notification>";
    let mut scene = Scene::new();
    let mut second = 0;
    let mut happens = |scene: &mut Scene, report: Value| {
        second += 1;
        scene.happens(second, &Hook(report));
    };
    happens(&mut scene, prompt("one"));
    // While the turn runs it changes nothing.
    happens(&mut scene, prompt(its_own));
    happens(&mut scene, words("t1", "m1", 0, true, "It goes on."));
    happens(&mut scene, stop("It goes on."));
    happens(&mut scene, prompt(its_own));
    happens(&mut scene, words("t2", "m2", 0, true, "It is over."));
    happens(&mut scene, stop("It is over."));
    let read = [
        "person: one",
        "agent: It goes on.",
        "agent: It is over.",
        "stands: Answered",
    ];
    assert_eq!(scene.rows(), read);
    let lines = &scene.talk.view().lines;
    assert_ne!(lines[1].turn, lines[2].turn);
}
