//! What is heard of a turn of Codex: its hooks tell that something happens, and its own file the words.

use agent_talk::{Ended, FailedBy, ItemKey, RunsOn};
use serde_json::{Value, json};
use turn_engine::{Hears, LineBody, TalkStanding};

use super::codex::{SESSION, of_codex, panel, reported};
use super::ruled::Panel;
use super::*;

/// The hooks of a turn that asks for a command, each with the lines that Codex had kept by then.
struct Turn<'a> {
    of: &'a str,
}

impl Turn<'_> {
    fn hook(&self, event: &str, mut beside: Value) -> Value {
        beside["turn_id"] = json!(self.of);
        reported(event, &beside)
    }

    fn asks(&self, prompt: &str) -> Value {
        self.hook("UserPromptSubmit", json!({ "prompt": prompt }))
    }

    fn calls(&self, event: &str, id: &str, command: &str) -> Value {
        self.hook(
            event,
            json!({
                "tool_name": "Bash", "tool_use_id": id, "tool_input": { "command": command },
                "tool_response": "out",
            }),
        )
    }

    fn stops(&self, last: &str) -> Value {
        let beside = json!({ "last_assistant_message": last, "stop_hook_active": false });
        self.hook("Stop", beside)
    }

    fn item(&self, item: &Value) -> Value {
        keeps(&json!({
            "type": "item_completed", "thread_id": SESSION, "turn_id": self.of, "item": item,
            "completed_at_ms": 1,
        }))
    }

    fn says(&self, id: &str, text: &str) -> Value {
        let content = json!([{ "type": "Text", "text": text }]);
        self.item(&json!({ "type": "AgentMessage", "id": id, "content": content }))
    }

    fn over(&self, error: &Value) -> Value {
        keeps(&json!({
            "type": "task_complete", "turn_id": self.of, "last_agent_message": null, "error": error,
        }))
    }
}

fn keeps(event: &Value) -> Value {
    json!({ "keeps": { "type": "event_msg", "payload": event } })
}

fn waits_for(file: &str) -> Value {
    json!({ "waits_for": file })
}

/// Of a Codex whose hooks the person trusts.
fn runs(reports: &[Value]) -> Panel {
    let panel = panel("/bin/zsh");
    fs::write(panel.home().join("answers"), "trust").unwrap();
    let mut all = vec![reported("SessionStart", &json!({ "source": "startup" }))];
    all.extend_from_slice(reports);
    panel.reports(&all);
    panel.open(of_codex("look"));
    panel
}

fn shown(panel: &Panel) -> Vec<String> {
    let talk = panel.heard.talk.lock().unwrap();
    let lines = talk.view().lines.iter();
    let lines = lines.map(|line| match &line.body {
        LineBody::Person { text, .. } => format!("person: {text}"),
        LineBody::Words { text, .. } => format!("agent: {text}"),
        LineBody::Step { step, state, .. } => {
            format!(
                "{} {state:?}",
                step.command.as_deref().unwrap_or(&step.tool)
            )
        }
        _ => "other".to_owned(),
    });
    lines.collect()
}

fn ended(panel: &Panel) -> Vec<Option<Ended>> {
    let talk = panel.heard.talk.lock().unwrap();
    talk.view().turns.iter().map(|turn| turn.ended).collect()
}

fn until_shown(panel: &Panel, lines: &[&str], ends: &[Option<Ended>]) {
    until(
        "the lines and their turns",
        || shown(panel) == lines && ended(panel) == ends,
        || format!("{:?} {:?}", shown(panel), ended(panel)),
    );
}

#[test]
fn a_turn_shows_each_whole_message_as_it_is_done_and_the_last_one_once() {
    let turn = Turn { of: "t1" };
    let last = turn.says("m2", "There are three.");
    let stops = turn.stops("There are three.");
    for the_file_is_first in [true, false] {
        let end = if the_file_is_first {
            [last.clone(), waits_for("on"), stops.clone()]
        } else {
            [stops.clone(), waits_for("late"), last.clone()]
        };
        let mut reports = vec![
            turn.asks("look"),
            turn.says("m1", "I count them."),
            turn.calls("PreToolUse", "c1", "ls"),
            waits_for("on"),
            turn.calls("PostToolUse", "c1", "ls"),
        ];
        reports.extend(end);
        reports.push(turn.over(&Value::Null));
        let panel = runs(&reports);
        let begun = ["person: look", "agent: I count them.", "ls Runs"];
        until_shown(&panel, &begun, &[None]);
        fs::write(panel.home().join("on"), "").unwrap();
        let whole = [
            "person: look",
            "agent: I count them.",
            "ls Done",
            "agent: There are three.",
        ];
        until_shown(&panel, &whole, &[Some(Ended::Whole)]);
        fs::write(panel.home().join("late"), "").unwrap();
        panel.told("ready");
        thread::sleep(Duration::from_secs(1));
        assert_eq!(shown(&panel), whole, "{the_file_is_first}");
        assert_eq!(ended(&panel), [Some(Ended::Whole)]);
    }
}

/// Codex tells of no end by a hook where it is killed, and of an Escape by one that may be lost.
#[test]
fn a_turn_whose_stop_never_comes_shows_all_that_was_finished_and_ends_as_stopped() {
    let turn = Turn { of: "t1" };
    let begins = [
        turn.asks("look"),
        turn.says("m1", "I count them."),
        turn.calls("PreToolUse", "c1", "sleep 100"),
        turn.says("m2", "One so far."),
    ];
    let lines = [
        "person: look",
        "agent: I count them.",
        "sleep 100 Stopped",
        "agent: One so far.",
    ];
    let escape = turn.hook("Interrupt", json!({}));
    let aborted =
        keeps(&json!({ "type": "turn_aborted", "turn_id": "t1", "reason": "interrupted" }));
    let running = [lines[0], lines[1], "sleep 100 Runs", lines[3]];
    // Codex leaves the command running at a stop, for as long as it runs itself.
    for (end, before_it_leaves) in [
        (
            vec![aborted.clone(), escape.clone()],
            Some(Some(Ended::Stopped)),
        ),
        (vec![escape], Some(Some(Ended::Stopped))),
        (vec![aborted], Some(Some(Ended::Stopped))),
        (vec![reported("SessionEnd", &json!({}))], None),
        (vec![], Some(None)),
    ] {
        let panel = runs(&[&begins[..], &end].concat());
        panel.told("ready");
        if let Some(ended) = before_it_leaves {
            until_shown(&panel, &running, &[ended]);
            panel.leaves("137");
        }
        until_shown(&panel, &lines, &[Some(Ended::Stopped)]);
        let stands = panel.heard.talk.lock().unwrap().view().stands;
        assert!(!matches!(stands, TalkStanding::Works));
    }
}

/// No hook tells it.
#[test]
fn a_turn_that_failed_says_so_by_codex_s_own_file() {
    let turn = Turn { of: "t1" };
    let error = json!({ "message": "You hit it.", "codex_error_info": "usage_limit_exceeded" });
    let panel = runs(&[turn.asks("look"), waits_for("later"), turn.over(&error)]);
    until_shown(&panel, &["person: look"], &[None]);
    thread::sleep(Duration::from_secs(1));
    fs::write(panel.home().join("later"), "").unwrap();
    let by = FailedBy::RateLimit;
    until_shown(&panel, &["person: look"], &[Some(Ended::Failed { by })]);
}

#[test]
fn a_message_that_codex_takes_into_the_turn_that_runs_begins_none() {
    let (turn, next) = (Turn { of: "t1" }, Turn { of: "t2" });
    let panel = runs(&[
        turn.asks("look"),
        turn.asks("and count"),
        turn.says("m1", "Three."),
        turn.stops("Three."),
        next.asks("again"),
    ]);
    let lines = [
        "person: look",
        "person: and count",
        "agent: Three.",
        "person: again",
    ];
    until_shown(&panel, &lines, &[Some(Ended::Whole), None]);
    let talk = panel.heard.talk.lock().unwrap();
    let of = |line: usize| talk.view().lines[line].turn.clone();
    let first: Option<ItemKey> = of(0);
    assert!(of(1) == first && of(2) == first && of(3) != first);
}

/// Its hook says that a command is over and not how, and nothing of one that Codex left in the background.
#[test]
fn how_a_command_ended_is_read_where_codex_keeps_it() {
    let turn = Turn { of: "t1" };
    let ends = |id: &str, status: &str| {
        turn.item(&json!({
            "type": "CommandExecution", "id": id, "command": ["/bin/zsh", "-lc", id], "cwd": "/work",
            "parsed_cmd": [], "source": "agent", "status": status, "aggregated_output": "no",
        }))
    };
    let mut reports = vec![turn.asks("look")];
    for (id, status) in [
        ("false", "failed"),
        ("server", "completed"),
        ("rm", "declined"),
    ] {
        reports.push(turn.calls("PreToolUse", id, id));
        reports.push(ends(id, status));
    }
    reports.insert(3, turn.calls("PostToolUse", "false", "false"));
    let panel = runs(&reports);
    let lines = ["person: look", "false Failed", "server Done", "rm Refused"];
    until_shown(&panel, &lines, &[None]);
}

/// The file is looked at a few times a second, so the hook is heard first as a rule.
#[test]
fn a_command_that_its_hook_called_over_fails_by_the_file_behind_it() {
    let turn = Turn { of: "t1" };
    let failed = turn.item(&json!({
        "type": "CommandExecution", "id": "c1", "command": ["/bin/zsh", "-lc", "test"], "cwd": "/work",
        "parsed_cmd": [], "source": "agent", "status": "failed", "aggregated_output": "no",
    }));
    let panel = runs(&[
        turn.asks("look"),
        turn.calls("PreToolUse", "c1", "test"),
        turn.calls("PostToolUse", "c1", "test"),
        waits_for("heard"),
        failed,
    ]);
    until_shown(&panel, &["person: look", "test Done"], &[None]);
    fs::write(panel.home().join("heard"), "").unwrap();
    until_shown(&panel, &["person: look", "test Failed"], &[None]);
}

/// Nothing says it at the end of a turn, and whoever closes the terminal is told what still runs in it.
#[test]
fn a_command_in_the_background_runs_on_until_codex_s_own_file_ends_it() {
    let turns = ["t1", "t2", "t3"].map(|of| Turn { of });
    let server_ended = turns[1].item(&json!({
        "type": "CommandExecution", "id": "server", "command": ["serve"], "cwd": "/work",
        "parsed_cmd": [], "source": "agent", "status": "completed", "aggregated_output": "",
    }));
    let mut reports = vec![
        turns[0].asks("serve"),
        turns[0].calls("PreToolUse", "server", "serve"),
        turns[0].stops("It runs."),
    ];
    reports.extend([
        waits_for("second"),
        turns[1].asks("so?"),
        turns[1].stops("Yes."),
    ]);
    reports.extend([
        waits_for("third"),
        server_ended,
        turns[2].asks("now?"),
        turns[2].stops("No."),
    ]);
    let panel = runs(&reports);
    for (nth, (next, runs_on)) in [
        ("second", RunsOn::MayBe),
        ("third", RunsOn::MayBe),
        ("over", RunsOn::Nothing),
    ]
    .into_iter()
    .enumerate()
    {
        until(
            "its end",
            || ended(&panel) == vec![Some(Ended::Whole); nth + 1],
            || format!("{:?}", ended(&panel)),
        );
        let left = panel.heard.talk.lock().unwrap().left_running();
        assert_eq!(left, Some(runs_on), "turn {nth}");
        fs::write(panel.home().join(next), "").unwrap();
    }
}

/// No hook tells it, however long after the turn it comes.
#[test]
fn a_command_that_ends_long_after_the_person_stopped_its_turn_is_told_then() {
    let turn = Turn { of: "t1" };
    let killed = turn.item(&json!({
        "type": "CommandExecution", "id": "c1", "command": ["sleep", "90"], "cwd": "/work",
        "parsed_cmd": [], "source": "agent", "status": "failed", "aggregated_output": "",
    }));
    let panel = runs(&[
        turn.asks("look"),
        turn.calls("PreToolUse", "c1", "sleep 90"),
        turn.hook("Interrupt", json!({})),
        waits_for("later"),
        killed,
    ]);
    let stopped = [Some(Ended::Stopped)];
    until_shown(&panel, &["person: look", "sleep 90 Runs"], &stopped);
    thread::sleep(Duration::from_secs(4));
    fs::write(panel.home().join("later"), "").unwrap();
    until_shown(&panel, &["person: look", "sleep 90 Stopped"], &stopped);
}

#[test]
fn a_run_goes_on_with_a_conversation_and_says_nothing_of_it_twice() {
    let before = Turn { of: "t0" };
    let turn = Turn { of: "t1" };
    let panel = panel("/bin/zsh");
    fs::write(panel.home().join("answers"), "trust").unwrap();
    let mut old = before.says("m0", "Said before.");
    old["keeps"]["timestamp"] = json!("2026-12-01T01:02:03.004Z");
    panel.reports(&[
        old,
        reported("SessionStart", &json!({ "source": "resume" })),
        turn.asks("go on"),
        turn.says("m1", "On."),
        turn.stops("On."),
    ]);
    panel.open(of_codex("go on"));
    until_shown(
        &panel,
        &["person: go on", "agent: On."],
        &[Some(Ended::Whole)],
    );
    let talk = panel.heard.talk.lock().unwrap();
    assert!(talk.view().hears == Hears::Yes && talk.view().has_unheard_past);
    drop(talk);
    let kept = panel.heard.session.lock().unwrap().clone().unwrap();
    assert_eq!(kept.name.as_str(), SESSION);
    assert!(
        kept.file
            .unwrap()
            .ends_with(format!("rollout-2026-12-27T10-00-00-{SESSION}.jsonl"))
    );
}
