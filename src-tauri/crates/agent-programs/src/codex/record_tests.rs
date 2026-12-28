use agent_talk::Step;
use agent_talk::program::TalkProgram as _;
use serde_json::{Value, json};

use super::*;
use crate::Codex;

const SESSION: &str = "0199a2f3-0000-7000-8000-000000000001";

/// The lines of one file, each a second after the one before it.
struct Kept(Vec<Value>);

impl Kept {
    fn new() -> Self {
        Self::beginning(&json!({ "id": SESSION, "session_id": SESSION, "cwd": "/work" }))
    }

    fn beginning(meta: &Value) -> Self {
        Self(vec![json!({ "type": "session_meta", "payload": meta })])
    }

    fn event(mut self, event: &Value) -> Self {
        self.0
            .push(json!({ "type": "event_msg", "payload": event }));
        self
    }

    fn item(self, turn: &str, item: &Value) -> Self {
        self.event(&json!({
            "type": "item_completed", "thread_id": SESSION, "turn_id": turn, "item": item,
        }))
    }

    fn person(self, turn: &str, text: &str) -> Self {
        let content = json!([{ "type": "text", "text": text, "text_elements": [] }]);
        self.event(&json!({ "type": "task_started", "turn_id": turn }))
            .item(
                turn,
                &json!({ "type": "UserMessage", "id": "u", "content": content }),
            )
    }

    fn agent(self, turn: &str, id: &str, text: &str) -> Self {
        let content = json!([{ "type": "Text", "text": text }]);
        self.item(
            turn,
            &json!({ "type": "AgentMessage", "id": id, "content": content }),
        )
    }

    fn response(mut self, response: &Value) -> Self {
        self.0
            .push(json!({ "type": "response_item", "payload": response }));
        self
    }

    fn runs(self, id: &str, command: &str) -> Self {
        let given = json!({ "cmd": command, "yield_time_ms": 30_000 }).to_string();
        self.response(&json!({
            "type": "function_call", "name": "exec_command", "arguments": given, "call_id": id,
        }))
    }

    fn gave_back(self, id: &str, output: &Value) -> Self {
        self.response(&json!({ "type": "function_call_output", "call_id": id, "output": output }))
    }

    fn runs_a_script(self, id: &str, script: &str) -> Self {
        self.response(&json!({
            "type": "custom_tool_call", "id": format!("ctc_{id}"), "status": "completed",
            "call_id": id, "name": "exec", "input": script,
        }))
    }

    fn script_gave_back(self, id: &str, text: &str) -> Self {
        let output = json!([{ "type": "input_text", "text": text }]);
        self.response(
            &json!({ "type": "custom_tool_call_output", "call_id": id, "output": output }),
        )
    }

    fn command_over(self, turn: &str, id: &str, command: &str, status: &str) -> Self {
        self.item(
            turn,
            &json!({
                "type": "CommandExecution", "id": id, "command": ["/bin/zsh", "-lc", command],
                "cwd": "/work", "parsed_cmd": [], "source": "agent", "status": status,
                "aggregated_output": "", "exit_code": 1,
            }),
        )
    }

    fn stopped(self, turn: &str) -> Self {
        self.event(&json!({ "type": "turn_aborted", "turn_id": turn, "reason": "interrupted" }))
    }

    fn over(self, turn: &str) -> Self {
        self.event(&json!({ "type": "task_complete", "turn_id": turn, "last_agent_message": null }))
    }

    fn bytes(&self) -> Vec<u8> {
        let lines = self.0.iter().enumerate().map(|(second, line)| {
            let mut line = line.clone();
            line["timestamp"] = json!(format!("2026-12-26T01:00:{:02}.123Z", second + 10));
            format!("{line}\n")
        });
        lines.collect::<String>().into_bytes()
    }

    fn told(&self) -> (Vec<String>, Earlier) {
        told(&self.bytes(), false)
    }
}

fn told(bytes: &[u8], begins_later: bool) -> (Vec<String>, Earlier) {
    let session = SessionName::read(SESSION).unwrap();
    let mut heard = Codex.said_before(&Record {
        bytes,
        begins_later,
        session: &session,
        atlas_server: "atlas-vault-k3",
        places: &|file| file.trim_start_matches("/work/").to_owned(),
    });
    let Said::Open(earlier) = heard.remove(0).said else {
        panic!("it opens first");
    };
    let mut last = SaidAt::epoch_micros(0);
    let lines = heard.into_iter().filter_map(|one| {
        assert!(one.at >= last, "in the order it was said");
        last = one.at;
        Some(match one.said {
            Said::Person { text, .. } => format!("person: {}", text.unwrap()),
            Said::Words { text, .. } => format!("agent: {text}"),
            Said::Step {
                what,
                state,
                detail,
                ..
            } => match what {
                Some(Step {
                    tool,
                    files,
                    command,
                    is_atlas,
                    ..
                }) => {
                    let about = command.unwrap_or_else(|| files.join(","));
                    format!("{tool} {about} {state:?} {is_atlas}")
                }
                None => format!("{state:?}: {}", detail.returned.unwrap_or_default()),
            },
            Said::Rests { how, .. } => format!("{how:?}"),
            _ => return None,
        })
    });
    (lines.collect(), earlier)
}

#[test]
fn a_conversation_reads_as_it_was_said_with_what_each_call_did() {
    let kept = Kept::new()
        .person("t1", "Look")
        .agent("t1", "m1", "I look.")
        .item("t1", &json!({
            "type": "CommandExecution", "id": "c1", "command": ["/bin/zsh", "-lc", "ls | wc"],
            "cwd": "/work", "parsed_cmd": [], "source": "agent", "status": "failed",
            "aggregated_output": "no such", "exit_code": 1,
        }))
        .item("t1", &json!({
            "type": "FileChange", "id": "c2", "status": "completed", "stdout": "done", "stderr": "",
            "changes": {
                "/work/a.txt": { "type": "update", "unified_diff": "@@ -1 +1 @@\n-a\n+b\n", "move_path": null },
                "/work/b.txt": { "type": "add", "content": "one\ntwo\n" },
            },
        }))
        .item("t1", &json!({
            "type": "McpToolCall", "id": "c3", "server": "atlas-vault-k3", "tool": "get_concepts",
            "arguments": { "slug": "a" }, "status": "completed",
            "result": { "content": [{ "type": "text", "text": "A" }] },
        }))
        .agent("t1", "m2", "Three.")
        .over("t1")
        .person("t2", "Again")
        .event(&json!({ "type": "turn_aborted", "turn_id": "t2", "reason": "interrupted" }))
        .event(&json!({ "type": "a_kind_of_tomorrow", "x": 1 }));
    let (lines, earlier) = kept.told();
    assert_eq!(
        lines,
        [
            "person: Look",
            "agent: I look.",
            "Bash ls | wc Runs false",
            "Failed: no such",
            "apply_patch a.txt,b.txt Runs false",
            "Done: done",
            "mcp__atlas_vault_k3__get_concepts  Runs true",
            "Done: A",
            "agent: Three.",
            "Whole",
            "person: Again",
            "Stopped",
        ]
    );
    assert_eq!(earlier, Earlier::Nothing);
    let (words, _) = Codex
        .began(&kept.bytes(), &SessionName::read(SESSION).unwrap())
        .unwrap();
    assert_eq!(words, "Look");
}

#[test]
fn a_command_that_outlived_its_turn_stands_in_it_with_what_became_of_it() {
    let aborted = json!("Wall time: 3.0 seconds\naborted by user");
    let kept = Kept::new()
        .person("t1", "Wait")
        .runs("c1", "sleep 90")
        .gave_back("c1", &aborted)
        .stopped("t1");
    let runs = ["person: Wait", "Bash sleep 90 Runs false", "Stopped"];
    let ended = |lines: Vec<String>, last: &[&str]| {
        assert_eq!(lines, [&runs[..], last].concat());
    };
    ended(kept.told().0, &["Stopped: "]);

    let on = |status: &str| {
        let kept = Kept(kept.0.clone()).person("t2", "And?");
        kept.command_over("t1", "c1", "sleep 90", status).over("t2")
    };
    ended(
        on("completed").told().0,
        &["person: And?", "Done: ", "Whole"],
    );
    ended(
        on("failed").told().0,
        &["person: And?", "Stopped: ", "Whole"],
    );

    let left = Kept::new()
        .person("t1", "Serve")
        .runs("c1", "vite")
        .gave_back("c1", &json!("Process running with session ID 7"))
        .agent("t1", "m1", "It runs.")
        .over("t1");
    let lines = [
        "person: Serve",
        "Bash vite Runs false",
        "agent: It runs.",
        "Whole",
        "Stopped: ",
    ];
    assert_eq!(left.told().0, lines, "it went with its program");

    let never_ran = Kept::new()
        .person("t1", "Look")
        .runs("c1", "cat .env")
        .gave_back("c1", &json!("Command blocked by PreToolUse hook: No."))
        .over("t1");
    assert_eq!(never_ran.told().0, ["person: Look", "Whole"]);

    let once = Kept::new()
        .person("t1", "Look")
        .runs("c1", "ls")
        .command_over("t1", "c1", "ls", "completed")
        .gave_back("c1", &json!("a.txt"))
        .over("t1");
    let lines = ["person: Look", "Bash ls Runs false", "Done: ", "Whole"];
    assert_eq!(once.told().0, lines);

    let went_back = Kept(kept.0.clone())
        .event(&json!({ "type": "thread_rolled_back", "num_turns": 1 }))
        .told();
    assert_eq!(went_back.0, Vec::<String>::new());
}

#[test]
fn a_command_of_a_script_stands_once_whether_its_end_is_kept_or_not() {
    let script = r#"const r = await tools.exec_command({cmd:"sleep 90",workdir:"/work"});
text(r.output);
if (r.session_id) text((await tools.write_stdin({session_id:r.session_id})).output);
"#;
    let begun = Kept::new().person("t1", "Wait").runs_a_script("c1", script);
    let begun = |then: fn(Kept) -> Kept| then(Kept(begun.0.clone())).told().0;
    let row = "Bash sleep 90 Runs false";
    let stopped = |kept: Kept| {
        kept.script_gave_back("c1", "aborted by user after 2.1s")
            .stopped("t1")
    };
    assert_eq!(
        begun(stopped),
        ["person: Wait", row, "Stopped", "Stopped: "]
    );
    let over_later = begun(|kept| {
        kept.script_gave_back("c1", "aborted by user after 2.1s")
            .stopped("t1")
            .person("t2", "And?")
            .command_over("t1", "exec-9", "sleep 90", "completed")
            .over("t2")
    });
    let lines = [
        "person: Wait",
        row,
        "Stopped",
        "person: And?",
        "Done: ",
        "Whole",
    ];
    assert_eq!(over_later, lines);
    let over = begun(|kept| {
        kept.command_over("t1", "exec-9", "sleep 90", "completed")
            .script_gave_back("c1", "Script completed\nWall time 1.0 seconds")
            .over("t1")
    });
    assert_eq!(over, ["person: Wait", row, "Done: ", "Whole"]);
    for refused in [
        "Script failed\nWall time 0.1 seconds",
        "Command blocked by PreToolUse hook: No.",
    ] {
        let kept = Kept::new()
            .person("t1", "Wait")
            .runs_a_script("c1", script)
            .script_gave_back("c1", refused)
            .over("t1");
        assert_eq!(kept.told().0, ["person: Wait", "Whole"], "{refused}");
    }
    let two = Kept::new()
        .person("t1", "Both")
        .runs_a_script(
            "c1",
            r#"await tools.exec_command({cmd:"ls"}); await tools.exec_command({cmd:"vite"});"#,
        )
        .command_over("t1", "exec-1", "ls", "completed")
        .stopped("t1");
    let lines = [
        "person: Both",
        "Bash vite Runs false",
        "Bash ls Runs false",
        "Done: ",
        "Stopped",
        "Stopped: ",
    ];
    assert_eq!(two.told().0, lines);
}

#[test]
fn the_form_of_before_tells_the_words_of_both() {
    let kept = Kept::new()
        .event(&json!({ "type": "turn_started", "turn_id": "t1" }))
        .event(&json!({ "type": "user_message", "message": "Look" }))
        .event(&json!({ "type": "agent_message", "message": "Three." }))
        .event(&json!({ "type": "turn_complete", "turn_id": "t1" }));
    assert_eq!(kept.told().0, ["person: Look", "agent: Three.", "Whole"]);
}

#[test]
fn what_the_person_went_back_behind_is_gone() {
    let kept = Kept::new()
        .person("t1", "One")
        .over("t1")
        .person("t2", "Two")
        .agent("t2", "m1", "Wrong.")
        .over("t2")
        .event(&json!({ "type": "thread_rolled_back", "num_turns": 1 }))
        .person("t3", "Three")
        .over("t3");
    let (lines, earlier) = kept.told();
    assert_eq!(lines, ["person: One", "Whole", "person: Three", "Whole"]);
    assert_eq!(earlier, Earlier::Nothing);
}

#[test]
fn a_file_that_is_not_the_whole_of_it_or_of_another_says_so() {
    let whole = Kept::new().person("t1", "Look").over("t1").bytes();
    let cut = &whole[20..];
    assert_eq!(
        told(cut, true),
        (
            vec!["person: Look".to_owned(), "Whole".to_owned()],
            Earlier::NotHeard
        )
    );
    let forked = json!({ "id": SESSION, "session_id": SESSION, "forked_from_id": "x" });
    let (lines, earlier) = Kept::beginning(&forked).person("t1", "Look").told();
    assert!(lines.len() == 2 && earlier == Earlier::NotHeard);
    let of_another = json!({ "id": "another", "session_id": "another" });
    let of_another = Kept::beginning(&of_another).person("t1", "Look");
    assert_eq!(of_another.told(), (Vec::new(), Earlier::NotHeard));
    let session = SessionName::read(SESSION).unwrap();
    assert!(Codex.began(&of_another.bytes(), &session).is_none());
    assert_eq!(told(b"", false), (Vec::new(), Earlier::NotHeard));
}

#[test]
fn only_a_file_where_codex_keeps_that_conversation_is_its_record() {
    let session = SessionName::read(SESSION).unwrap();
    let of = |file: &str| {
        Codex
            .folder_of_records(Path::new(file), &session)
            .map(Path::to_owned)
    };
    let day = "/me/.codex/sessions/2026/12/27";
    for name in [
        format!("rollout-2026-12-27T10-00-00-{SESSION}.jsonl"),
        format!("rollout-2026-12-27T10-00-00-{SESSION}_0199b.jsonl"),
    ] {
        assert_eq!(
            of(&format!("{day}/{name}")).as_deref(),
            Some(Path::new("/me/.codex"))
        );
        assert!(of(&format!("/me/.codex/other/2026/12/27/{name}")).is_none());
    }
    for name in [
        "rollout-2026-12-27T10-00-00-another.jsonl",
        "auth.json",
        &format!("{SESSION}.jsonl"),
        &format!("rollout-x{SESSION}.jsonl"),
    ] {
        assert!(of(&format!("{day}/{name}")).is_none(), "{name}");
    }
}

#[test]
fn the_model_that_answered_last_is_known_with_whose_it_is() {
    let settings = |model: &str, maker: &str| json!({ "type": "thread_settings_applied", "thread_settings": { "model": model, "model_provider_id": maker } });
    let last = |kept: &Kept| {
        let lines = kept.0.iter().map(|line| format!("{line}\n"));
        let last = Codex.model_last(lines.collect::<String>().as_bytes())?;
        Some((last.model, last.is_of_another_maker))
    };
    let kept = Kept::new();
    assert_eq!(last(&kept), None);
    let kept = kept
        .event(&settings("astra", "openai"))
        .person("t1", "look")
        .event(&settings("luna", "openai"))
        .person("t2", "again");
    assert_eq!(last(&kept), Some(("luna".to_owned(), false)));
    let kept = kept.event(&settings("own", "ollama"));
    assert_eq!(last(&kept), Some(("own".to_owned(), true)));
}
