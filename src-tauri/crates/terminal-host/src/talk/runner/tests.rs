//! One made-up task as the hooks of Claude Code 2.1.358 would report it, by their public reference. No
//! word of it is from a real conversation. What is heard goes through the fold, as a person sees it.

use std::path::Path;
use std::time::Instant;

use agent_talk::{Answers, Can, Leave, Order};
use serde_json::json;
use turn_engine::{AnswerGiven, HowHeard, LineBody, Talk, TalkLine, TalkStanding, TalkView};

use super::*;
use Happens::{Allows, Hook, Types};

const FOLDER: &str = "/work/lamps";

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
            runner: Runner::new(WorkFolder::of(Path::new(FOLDER)), None),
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
                match Report::read(written.as_bytes()) {
                    Some(Report::PermissionRequest(request)) => {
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
        LineBody::Words { text, heard } => match heard {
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

#[test]
fn a_helper_asks_in_the_terminal_alone_and_goes_on_after_the_turn() {
    let of_a_helper = |mut report: Value| {
        report["agent_id"] = json!("h1");
        report["agent_type"] = json!("Explore");
        report
    };
    let mut scene = Scene::play(&in_order()[..4]);
    let mut happens = |second: usize, report: Value| scene.happens(second, &Happens::Hook(report));
    happens(4, of_a_helper(tool("PreToolUse", "h-1", "Bash", &count())));
    let request = Report::read(of_a_helper(asks("Bash", &count())).to_string().as_bytes());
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
