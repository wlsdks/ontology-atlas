//! The client's rules that no recording holds.

use std::time::Duration;

use serde_json::{Value, json};

use super::replay_tests::{HABITS, a_moment, opening};
use super::*;
use agent_programs::{AskedFor, ModeHabits, ModeNews, NamedIn, Tool, adapter_of};
use agent_protocol::{ConfigId, ConfigValue};

/// A client and the lines a test's program says to it.
struct Pipe(ProtocolClient, Instant);

impl Pipe {
    fn new(news: ModeNews) -> Self {
        let client = ProtocolClient::new(Adapter {
            modes: ModeHabits { news, ..HABITS },
            ..adapter_of("codex-acp")
        });
        Self(client, a_moment())
    }

    fn says(&mut self, line: &Value) -> Vec<Step> {
        self.0.hear(AgentLine::read(line.to_string()));
        self.steps()
    }

    fn steps(&mut self) -> Vec<Step> {
        std::iter::from_fn(|| self.0.next_step()).collect()
    }

    /// What the client made of the program's answer to `call`.
    fn answers(
        &mut self,
        call: CallId,
        member: &str,
        answer: &Value,
    ) -> Result<Reply, CallFailure> {
        let steps = self.says(&json!({ "jsonrpc": "2.0", "id": call, member: answer }));
        ended(steps, call)
    }

    fn tells(&mut self, update: &Value) -> Vec<Step> {
        self.says(&json!({
            "jsonrpc": "2.0", "method": "session/update",
            "params": { "sessionId": "s1", "update": update },
        }))
    }

    fn asks(&mut self, id: u32, call: &Value, meta: &Value) -> Vec<Step> {
        self.says(&json!({
            "jsonrpc": "2.0", "id": id, "method": "session/request_permission",
            "params": {
                "sessionId": "s1", "toolCall": call, "_meta": meta,
                "options": [
                    { "optionId": "always", "kind": "allow_always" },
                    { "optionId": "yes", "kind": "allow_once" },
                    { "optionId": "no", "kind": "reject_once" },
                ],
            },
        }))
    }

    /// A conversation in `mode`, among modes of which `free` never asks.
    fn open_in(&mut self, mode: &str) {
        let now = self.1;
        let call = self.0.open(plain_opening(), now);
        self.steps();
        let modes = [
            json!({ "id": "default" }),
            json!({ "id": "plan" }),
            json!({ "id": "free" }),
        ];
        let opened = json!({
            "sessionId": "s1", "modes": { "availableModes": modes, "currentModeId": mode },
        });
        self.answers(call, "result", &opened)
            .expect("an opened conversation");
    }

    fn mode(&self) -> Option<&str> {
        self.0.mode_of(&session()).map(ModeId::as_str)
    }
}

fn ended(steps: Vec<Step>, call: CallId) -> Result<Reply, CallFailure> {
    let mut steps = steps.into_iter();
    match (steps.next(), steps.next()) {
        (Some(Step::Hear(Heard::Answered { call: of, answer })), None) if of == call => answer,
        other => panic!("one end of {call:?}: {other:?}"),
    }
}

fn session() -> SessionId {
    SessionId::new("s1")
}

fn plain_opening() -> Opening {
    opening("/work".to_string(), Vec::new(), (None, None))
}

fn answered(id: u32, outcome: &Value) -> Step {
    let line = json!({ "jsonrpc": "2.0", "id": id, "result": { "outcome": outcome } });
    Step::Write(AtlasSaid::read(&line.to_string()).expect("an answer of Atlas"))
}

fn cancelled(id: u32) -> Step {
    answered(id, &json!({ "outcome": "cancelled" }))
}

fn request_id(id: u32) -> RequestId {
    serde_json::from_str(&id.to_string()).expect("an id")
}

#[test]
fn a_call_ends_at_its_deadline_and_a_turn_has_none() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    let start = pipe.1;
    let after = |seconds| start + Duration::from_secs(seconds);
    pipe.0.prompt(session(), Vec::new(), start);
    assert_eq!(pipe.0.next_deadline(), None);
    let list = pipe.0.list("/work".to_string(), start);
    let mode = pipe.0.set_mode(session(), ModeId::new("plan"), start);
    pipe.steps();
    assert_eq!(pipe.0.next_deadline(), Some(after(5)));
    pipe.0.pass_deadlines(after(4));
    assert_eq!(pipe.steps(), []);
    pipe.0.pass_deadlines(after(5));
    assert_eq!(ended(pipe.steps(), mode), Err(CallFailure::TimedOut));
    pipe.0.extend_deadlines(after(40));
    assert_eq!(pipe.0.next_deadline(), Some(after(85)));
    pipe.0.pass_deadlines(after(85));
    assert_eq!(ended(pipe.steps(), list), Err(CallFailure::TimedOut));
    let late = json!({ "jsonrpc": "2.0", "id": list, "result": { "sessions": [] } });
    assert_eq!(pipe.says(&late), [], "a late answer ends nothing twice");
}

#[test]
fn a_cancel_goes_out_before_the_answers_it_gives_and_holds_until_the_turn_ends() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    let now = pipe.1;
    let turn = pipe.0.prompt(session(), Vec::new(), now);
    pipe.asks(7, &json!({ "title": "One" }), &json!({}));
    pipe.asks(8, &json!({ "title": "Two" }), &json!({}));
    pipe.0.cancel(session());
    let settled = |id| Step::Hear(Heard::Settled(request_id(id)));
    let cancel = AtlasSaid::Cancels(SessionCancel {
        session_id: session(),
    });
    assert_eq!(
        pipe.steps(),
        [
            Step::Write(cancel),
            cancelled(7),
            settled(7),
            cancelled(8),
            settled(8)
        ]
    );
    assert_eq!(
        pipe.asks(9, &json!({ "title": "Three" }), &json!({})),
        [cancelled(9)]
    );
    pipe.0.answer(&request_id(7), Some(OptionId::new("yes")));
    assert_eq!(pipe.steps(), [], "an Allow after the cancel is not sent");
    let end = json!({ "stopReason": "cancelled" });
    pipe.answers(turn, "result", &end).expect("the turn's end");
    let asked = pipe.asks(10, &json!({ "title": "Four" }), &json!({}));
    assert!(matches!(asked.as_slice(), [Step::Hear(Heard::Asked(_))]));
}

#[test]
fn a_question_taken_back_gets_no_answer() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    pipe.asks(7, &json!({ "title": "One" }), &json!({}));
    let back = json!({
        "jsonrpc": "2.0", "method": "$/cancel_request", "params": { "requestId": 7 },
    });
    assert_eq!(
        pipe.says(&back),
        [Step::Hear(Heard::Settled(request_id(7)))]
    );
    assert_eq!(pipe.says(&back), []);
    pipe.0.answer(&request_id(7), Some(OptionId::new("yes")));
    assert_eq!(pipe.steps(), []);
}

#[test]
fn an_answer_the_request_does_not_offer_refuses() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    for (id, chosen, sent) in [
        (1, Some("yes"), "yes"),
        (2, Some("made-up"), "no"),
        (3, None, "no"),
    ] {
        pipe.asks(id, &json!({ "title": "One" }), &json!({}));
        pipe.0.answer(&request_id(id), chosen.map(OptionId::new));
        let sent = json!({ "outcome": "selected", "optionId": sent });
        assert_eq!(pipe.steps(), [answered(id, &sent)]);
    }
}

#[test]
fn a_told_call_answers_for_one_request_and_only_while_it_runs() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    let call = |status: &str, input: Value| {
        json!({
            "sessionUpdate": "tool_call_update", "toolCallId": "c1", "status": status,
            "_meta": { "is_mcp_tool_call": true }, "rawInput": input,
        })
    };
    let whole = || json!({ "server": "atlas-vault", "tool": "add", "arguments": { "slug": "a" } });
    let ask = |pipe: &mut Pipe, id| {
        let approval = json!({ "is_mcp_tool_approval": true });
        let steps = pipe.asks(id, &json!({ "toolCallId": "c1" }), &approval);
        match steps.as_slice() {
            [Step::Hear(Heard::Asked(question))] => match &question.asking {
                AskedFor::Stated(stated) => stated.tool.clone(),
                AskedFor::Unreadable => panic!("a question that can be read"),
            },
            [refused, Step::Hear(Heard::RefusedUnstated)] => {
                assert_eq!(*refused, cancelled(id));
                None
            }
            other => panic!("{other:?}"),
        }
    };
    let verified = Some(Tool {
        name: "mcp__atlas-vault__add".to_string(),
        named_in: NamedIn::ToldCall,
        server: Some("atlas-vault".to_string()),
    });
    pipe.tells(&call("in_progress", whole()));
    pipe.tells(&json!({
        "sessionUpdate": "tool_call_update", "toolCallId": "c1", "status": "in_progress",
    }));
    assert_eq!(ask(&mut pipe, 1), verified);
    assert_eq!(ask(&mut pipe, 2), None, "it is used once");
    for gone in [
        call("completed", whole()),
        call("in_progress", json!({ "server": "atlas-vault" })),
        call(
            "in_progress",
            json!({ "server": "a", "tool": "b", "arguments": ["c"] }),
        ),
    ] {
        pipe.tells(&call("in_progress", whole()));
        pipe.tells(&gone);
        assert_eq!(ask(&mut pipe, 3), None, "{gone}");
    }
    pipe.tells(&call("in_progress", whole()));
    pipe.0.cancel(session());
    pipe.steps();
    assert_eq!(ask(&mut pipe, 4), None, "a cancel ends the call");
}

fn told_mode(mode: &str) -> Value {
    json!({ "sessionUpdate": "current_mode_update", "currentModeId": mode })
}

fn told_options(modes: &[&str]) -> Value {
    let rows = modes
        .iter()
        .map(|mode| json!({ "id": "mode", "category": "mode", "currentValue": mode }));
    json!({ "sessionUpdate": "config_option_update", "configOptions": rows.collect::<Vec<_>>() })
}

#[test]
fn a_mode_counts_as_reached_only_when_the_program_is_known_to_be_in_it() {
    use ModeNews::{BeforeTheAnswer, MaybeNone};
    let refusal = json!({ "code": -32602, "message": "no" });
    let told = |mode| Some(told_mode(mode));
    let set = |modes| Some(told_options(modes));
    for (case, news, from, meanwhile, member, reached) in [
        (
            "told",
            BeforeTheAnswer,
            "free",
            told("plan"),
            "result",
            Some(true),
        ),
        (
            "a setting",
            BeforeTheAnswer,
            "free",
            set(&["plan"]),
            "result",
            Some(true),
        ),
        (
            "another",
            MaybeNone,
            "default",
            told("free"),
            "result",
            Some(false),
        ),
        (
            "two",
            MaybeNone,
            "default",
            set(&["plan", "free"]),
            "result",
            Some(false),
        ),
        (
            "silent",
            BeforeTheAnswer,
            "free",
            None,
            "result",
            Some(false),
        ),
        (
            "maybe silent",
            MaybeNone,
            "free",
            None,
            "result",
            Some(true),
        ),
        (
            "there before",
            BeforeTheAnswer,
            "plan",
            None,
            "result",
            Some(true),
        ),
        (
            "refused there",
            BeforeTheAnswer,
            "plan",
            None,
            "error",
            Some(true),
        ),
        ("refused", MaybeNone, "free", None, "error", None),
    ] {
        let mut pipe = Pipe::new(news);
        pipe.open_in(from);
        let now = pipe.1;
        let call = pipe.0.set_mode(session(), ModeId::new("plan"), now);
        pipe.steps();
        if let Some(update) = meanwhile {
            pipe.tells(&update);
        }
        let answer = if member == "error" {
            refusal.clone()
        } else {
            json!({})
        };
        let is_reached = match pipe.answers(call, member, &answer) {
            Ok(Reply::ModeSet(moved)) => Some(moved == ModeMove::Known),
            Err(CallFailure::Refused(_)) => None,
            other => panic!("{case}: {other:?}"),
        };
        assert_eq!(is_reached, reached, "{case}");
        assert_eq!(pipe.mode() == Some("plan"), reached == Some(true), "{case}");
    }
}

#[test]
fn a_mode_told_while_a_conversation_opens_counts_and_one_that_may_not_ask_comes_first() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    let now = pipe.1;
    let load = pipe.0.reopen(session(), plain_opening(), now);
    pipe.steps();
    pipe.tells(&told_mode("free"));
    let opened = json!({ "modes": {
        "availableModes": [{ "id": "default" }, { "id": "free" }], "currentModeId": "default",
    } });
    let Ok(Reply::Opened(opened)) = pipe.answers(load, "result", &opened) else {
        panic!("an opened conversation");
    };
    assert_eq!(
        opened.session_id,
        session(),
        "the asked one, when none is named"
    );
    assert_eq!(opened.mode, Some(ModeId::new("free")));
}

#[test]
fn only_the_asked_folders_conversations_are_listed() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    let now = pipe.1;
    let list = pipe.0.list("/work/".to_string(), now);
    pipe.steps();
    let row = |id: &str, cwd: &str| json!({ "sessionId": id, "cwd": cwd });
    let rows = [
        row("a", "/work"),
        row("b", "/other"),
        row("", "/work"),
        row("c", "/work/"),
    ];
    let Ok(Reply::Listed(rows)) = pipe.answers(list, "result", &json!({ "sessions": rows })) else {
        panic!("a list");
    };
    let ids: Vec<&str> = rows.iter().map(|row| row.session_id.as_str()).collect();
    assert_eq!(ids, ["a", "c"]);
}

#[test]
fn a_conversation_without_a_name_is_not_opened() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    let now = pipe.1;
    let open = pipe.0.open(plain_opening(), now);
    pipe.steps();
    let answer = pipe.answers(open, "result", &Value::Null);
    assert_eq!(answer, Err(CallFailure::Unnamed));
}

#[test]
fn a_request_too_long_to_read_is_refused_and_the_pipe_goes_on() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    let front = r#"{"jsonrpc":"2.0","id":7,"method":"session/request_permission","params":{"#;
    pipe.0.hear(AgentLine::too_long(front, 20_000_000));
    let notice = Heard::Notice(Notice::TooLong { bytes: 20_000_000 });
    assert_eq!(
        pipe.steps(),
        [
            Step::Hear(notice),
            cancelled(7),
            Step::Hear(Heard::RefusedUnstated)
        ]
    );
}

#[test]
fn a_program_that_ends_ends_every_call_and_question() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    let now = pipe.1;
    let turn = pipe.0.prompt(session(), Vec::new(), now);
    let lost = pipe.0.set_model(session(), ModelId::new("m"), now);
    pipe.asks(7, &json!({ "title": "One" }), &json!({}));
    pipe.0.not_written(lost);
    assert_eq!(ended(pipe.steps(), lost), Err(CallFailure::NotWritten));
    let left: Vec<Step> = pipe.0.close().collect();
    let closed = Heard::Answered {
        call: turn,
        answer: Err(CallFailure::Closed),
    };
    let settled = Heard::Settled(request_id(7));
    assert_eq!(left, [Step::Hear(settled), Step::Hear(closed)]);
}

#[test]
fn a_setting_chosen_tells_the_mode_too() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    pipe.open_in("default");
    let chosen = SetConfigOption {
        session_id: session(),
        config_id: ConfigId::new("mode"),
        value: ConfigValue::new("free"),
    };
    let now = pipe.1;
    let set = pipe.0.set_option(chosen, now);
    pipe.steps();
    let answer = json!({ "configOptions": [{ "id": "mode", "currentValue": "free" }] });
    pipe.answers(set, "result", &answer).expect("the settings");
    assert_eq!(pipe.mode(), Some("free"));
}

#[test]
fn a_late_word_on_a_call_of_the_program_before_is_of_no_call_of_this_one() {
    let mut pipe = Pipe::new(ModeNews::MaybeNone);
    let now = pipe.1;
    let before = pipe.0.open(plain_opening(), now);
    pipe.0.starts_again();
    let open = pipe.0.open(plain_opening(), now);
    pipe.steps();
    pipe.0.not_written(before);
    assert_eq!(
        pipe.says(&json!({ "jsonrpc": "2.0", "id": before, "result": { "sessionId": "old" } })),
        []
    );
    let opened = pipe.answers(open, "result", &json!({ "sessionId": "s1" }));
    assert!(opened.is_ok());
}
