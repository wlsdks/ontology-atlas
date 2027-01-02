#![expect(
    clippy::needless_pass_by_value,
    reason = "a case reads better with its values in place"
)]

use std::path::PathBuf;
use std::time::Instant;

use agent_programs::ClaudeCode;
use agent_talk::{Answers, Can, Ended};
use serde_json::{Value, json};
use turn_engine::{LineBody, Talk, TalkView};

use super::*;

const SESSION: &str = "0f3a5b1c-0000-4000-8000-000000000001";

struct Planted {
    folder: tempfile::TempDir,
    lines: Vec<String>,
    last: Option<String>,
}

impl Planted {
    fn new() -> Self {
        Self {
            folder: tempfile::tempdir().unwrap(),
            lines: Vec::new(),
            last: None,
        }
    }

    fn file(&self) -> PathBuf {
        let folder = self.folder.path().join("projects/-work");
        folder.join(format!("{SESSION}.jsonl"))
    }

    /// Behind the last one, as Claude Code writes them.
    fn add(&mut self, id: &str, kind: &str, message: Value) -> &mut Self {
        let parent = self.last.replace(id.to_owned());
        self.add_behind(parent.as_deref(), id, kind, message)
    }

    fn add_behind(
        &mut self,
        parent: Option<&str>,
        id: &str,
        kind: &str,
        message: Value,
    ) -> &mut Self {
        let second = self.lines.len() + 10;
        self.lines.push(
            json!({
                "type": kind, "uuid": id, "parentUuid": parent, "message": message,
                "timestamp": format!("2026-12-26T01:00:{second}.123Z"), "isSidechain": false,
                "cwd": "/work", "sessionId": SESSION, "version": "2.1.358",
            })
            .to_string(),
        );
        self.last = Some(id.to_owned());
        self
    }

    fn asks(&mut self, id: &str, text: &str) -> &mut Self {
        self.add(id, "user", json!({ "role": "user", "content": text }))
    }

    fn says(&mut self, id: &str, text: &str) -> &mut Self {
        let part = json!([{ "type": "text", "text": text }]);
        self.add(
            id,
            "assistant",
            json!({ "content": part, "stop_reason": "end_turn" }),
        )
    }

    fn calls(&mut self, id: &str, call: &str, tool: &str, input: Value) -> &mut Self {
        let part = json!([{ "type": "tool_use", "id": call, "name": tool, "input": input }]);
        self.add(
            id,
            "assistant",
            json!({ "content": part, "stop_reason": "tool_use" }),
        )
    }

    fn write(&self) {
        std::fs::create_dir_all(self.file().parent().unwrap()).unwrap();
        std::fs::write(self.file(), self.lines.join("\n")).unwrap();
    }

    fn read(&self) -> TalkView {
        let session = SessionName::read(SESSION).unwrap();
        let of = EarlierTalk {
            program: &ClaudeCode,
            file: &self.file(),
            session: &session,
            folder: Path::new("/work"),
            atlas_server: "atlas-vault-0f3a",
        };
        let answers = Answers::HereOrElsewhere;
        let mut talk = Talk::new(Can { answers });
        for heard in of.read().0 {
            talk.hear(heard, Instant::now());
        }
        talk.view().clone()
    }
}

fn shown(view: &TalkView) -> Vec<String> {
    let lines = view.lines.iter();
    lines
        .map(|line| match &line.body {
            LineBody::Person { text, .. } => format!("person: {text}"),
            LineBody::Words { text, .. } => format!("agent: {text}"),
            LineBody::Step { step, state, .. } => {
                format!("{} {} {state:?}", step.tool, step.files.join(","))
            }
            _ => "other".to_owned(),
        })
        .collect()
}

fn gave_back(call: &str, text: &str, is_error: bool) -> Value {
    json!({ "role": "user", "content": [
        { "type": "tool_result", "tool_use_id": call, "content": text, "is_error": is_error },
    ] })
}

#[test]
fn a_conversation_reads_as_it_was_said() {
    let mut planted = Planted::new();
    planted.asks("p1", "정리해 줘");
    planted.calls("a1", "t1", "Read", json!({ "file_path": "/work/a.md" }));
    planted.calls("a2", "t2", "Bash", json!({ "command": "false" }));
    // What the first gave back hangs beside the way to the last word.
    planted.add_behind(Some("a1"), "r1", "user", gave_back("t1", "text", false));
    planted.add_behind(Some("a2"), "r2", "user", gave_back("t2", "exit 1", true));
    planted.says("a3", "Both are **tidy**.\n\n| a | b |");
    planted.asks(
        "p2",
        "<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>a.md</command-args>",
    );
    planted.calls(
        "a4",
        "t3",
        "mcp__atlas-vault-0f3a__add_concept",
        json!({ "slug": "x" }),
    );
    planted.asks("p3", "[Request interrupted by user for tool use]");
    planted.asks(
        "p4",
        "<task-notification>an agent ended</task-notification>",
    );
    planted.write();
    let view = planted.read();
    assert_eq!(
        shown(&view),
        [
            "person: 정리해 줘",
            "Read a.md Done",
            "Bash  Failed",
            "agent: Both are **tidy**.\n\n| a | b |",
            "person: /review a.md",
            "mcp__atlas-vault-0f3a__add_concept  NotTold",
        ]
    );
    let ends: Vec<_> = view.turns.iter().map(|turn| turn.ended).collect();
    assert_eq!(ends, [Some(Ended::Whole), Some(Ended::Stopped)]);
    let ours = view.lines.last().map(|line| &line.body);
    assert!(matches!(ours, Some(LineBody::Step { step, .. }) if step.is_atlas));
    assert!(!view.has_unheard_past);
}

#[test]
fn what_the_person_refused_did_not_fail() {
    let mut planted = Planted::new();
    planted.asks("p1", "정리해 줘");
    let refusals = [
        "The person refused this.",
        "The person refused this: 다른 파일에\n적어 줘",
        "The user doesn't want to proceed with this tool use. The tool use was rejected",
        "The person refused this one time in a log",
    ];
    for (number, refusal) in refusals.iter().enumerate() {
        let call = format!("t{number}");
        planted.calls(
            &format!("a{number}"),
            &call,
            "Write",
            json!({ "file_path": "/work/a.md" }),
        );
        planted.add(
            &format!("r{number}"),
            "user",
            gave_back(&call, refusal, true),
        );
    }
    planted.calls("a9", "t9", "Bash", json!({ "command": "cat log" }));
    planted.add("r9", "user", gave_back("t9", refusals[0], false));
    planted.write();
    assert_eq!(
        shown(&planted.read()),
        [
            "person: 정리해 줘",
            "Write a.md Refused",
            "Write a.md Refused",
            "person: 다른 파일에\n적어 줘",
            "Write a.md Refused",
            "Write a.md Failed",
            "Bash  Done",
        ]
    );
}

#[test]
fn a_turn_ends_with_its_own_last_word_and_not_with_the_next_message() {
    let mut planted = Planted::new();
    planted.asks("p1", "one").says("a1", "first");
    planted.asks("p2", "two");
    planted.calls("a2", "t1", "Bash", json!({ "command": "true" }));
    planted.add("r1", "user", gave_back("t1", "", false));
    planted.asks("p3", "three").says("a3", "third");
    planted.write();
    let ends = planted.read().turns.into_iter();
    let seconds = ends.map(|turn| turn.ended_at.unwrap().epoch_ms() / 1_000 % 60);
    assert_eq!(seconds.collect::<Vec<_>>(), [11, 14, 16]);
}

#[test]
fn a_turn_that_the_service_gave_up_on_failed_and_did_not_end_whole() {
    let mut planted = Planted::new();
    planted.asks("u1", "Fix it").says("a1", "Limit reached");
    let line = planted.lines.pop().unwrap();
    let mut line: Value = serde_json::from_str(&line).unwrap();
    line["isApiErrorMessage"] = json!(true);
    line["error"] = json!("rate_limit");
    line["message"]["stop_reason"] = json!("stop_sequence");
    planted.lines.push(line.to_string());
    planted.write();
    let by = agent_talk::FailedBy::RateLimit;
    assert_eq!(planted.read().turns[0].ended, Some(Ended::Failed { by }));
}

#[test]
fn words_that_the_person_went_back_from_are_not_shown() {
    let mut planted = Planted::new();
    planted.asks("p1", "one").says("a1", "first");
    planted.asks("p2", "left behind").says("a2", "left too");
    let went_back = json!({ "role": "user", "content": [{ "type": "text", "text": "instead" }] });
    planted.add_behind(Some("a1"), "p3", "user", went_back);
    planted.says("a3", "second");
    planted.write();
    let view = planted.read();
    assert_eq!(
        shown(&view),
        [
            "person: one",
            "agent: first",
            "person: instead",
            "agent: second"
        ]
    );
    assert!(!view.has_unheard_past);
}

#[test]
fn a_file_that_is_cut_short_or_in_another_form_says_that_there_was_more() {
    let mut planted = Planted::new();
    planted
        .asks("p1", "one")
        .says("a1", "first")
        .asks("p2", "two");
    planted.write();
    let whole = std::fs::read_to_string(planted.file()).unwrap();
    let cut = |text: &str| {
        std::fs::write(planted.file(), text).unwrap();
        planted.read()
    };
    // Its last record was being written.
    let view = cut(whole.get(..whole.len() - 20).unwrap());
    assert_eq!(shown(&view), ["person: one", "agent: first"]);
    // Its first ones are gone.
    let (_, rest) = whole.split_once('\n').unwrap();
    let view = cut(rest);
    assert!(view.has_unheard_past);
    assert_eq!(shown(&view), ["agent: first", "person: two"]);
    for other in [
        "",
        "\u{0}\u{1}",
        "{\"type\":\"user\",\"said\":\"one\"}",
        "[]",
    ] {
        let view = cut(other);
        assert!(view.has_unheard_past && view.lines.is_empty(), "{other}");
    }
}

#[cfg(unix)]
#[test]
fn only_the_file_of_the_conversation_itself_is_opened() {
    let mut planted = Planted::new();
    planted.asks("p1", "one");
    planted.write();
    let session = SessionName::read(SESSION).unwrap();
    let is_there = |file: &Path| {
        EarlierTalk {
            program: &ClaudeCode,
            file,
            session: &session,
            folder: Path::new("/work"),
            atlas_server: "",
        }
        .is_there()
    };
    let file = planted.file();
    assert!(is_there(&file));
    let other = planted.folder.path().join("other.jsonl");
    std::fs::rename(&file, &other).unwrap();
    assert!(!is_there(&other) && !is_there(&file));
    std::os::unix::fs::symlink(&other, &file).unwrap();
    assert!(!is_there(&file));
    assert!(!is_there(Path::new(&format!("{SESSION}.jsonl"))));
    // Its folder is a link, though the file in it is none.
    std::fs::remove_file(&file).unwrap();
    let project = file.parent().unwrap();
    let real = planted.folder.path().join("elsewhere");
    std::fs::rename(project, &real).unwrap();
    std::fs::write(real.join(file.file_name().unwrap()), "").unwrap();
    std::os::unix::fs::symlink(&real, project).unwrap();
    assert!(file.is_file() && !is_there(&file));
}

#[test]
fn a_word_of_another_conversation_in_the_file_is_left_out() {
    let mut planted = Planted::new();
    planted.asks("p1", "one").says("a1", "first");
    planted.asks("p2", "planted");
    planted.write();
    let text = std::fs::read_to_string(planted.file()).unwrap();
    let (before, last) = text.rsplit_once('\n').unwrap();
    let other = last.replace(SESSION, "another");
    std::fs::write(planted.file(), format!("{before}\n{other}")).unwrap();
    assert_eq!(shown(&planted.read()), ["person: one", "agent: first"]);
}

#[test]
fn the_version_that_wrote_last_is_told() {
    let mut planted = Planted::new();
    planted.asks("p1", "one");
    let of_an_older = planted.lines[0].replace("2.1.358", "2.1.282");
    planted.lines.insert(0, of_an_older);
    let without_one = json!({ "type": "summary", "summary": "one" }).to_string();
    let cut_off = r#"{"type":"user","version":"2.1."#.to_owned();
    planted.lines.extend([without_one, cut_off]);
    planted.write();
    let session = SessionName::read(SESSION).unwrap();
    let file = planted.file();
    let of = EarlierTalk {
        program: &ClaudeCode,
        file: &file,
        session: &session,
        folder: Path::new("/work"),
        atlas_server: "",
    };
    assert_eq!(of.ran_last().as_deref(), Some("2.1.358"));
    std::fs::write(&file, "{}").unwrap();
    assert_eq!(of.ran_last(), None);
}

#[test]
fn what_claude_code_answers_by_itself_as_a_stopped_conversation_goes_on_is_left_out() {
    let mut planted = Planted::new();
    let by_itself = |text: &str| {
        json!({ "model": "<synthetic>", "stop_reason": "stop_sequence",
            "content": [{ "type": "text", "text": text }] })
    };
    planted.asks("p1", "one");
    planted.add("s1", "assistant", by_itself("No response requested."));
    planted
        .asks("p2", "two")
        .says("a2", "No response requested.");
    planted.asks("p3", "three");
    planted.add("s3", "assistant", by_itself("API Error: 529 Overloaded"));
    planted.write();
    assert_eq!(
        shown(&planted.read()),
        [
            "person: one",
            "person: two",
            "agent: No response requested.",
            "person: three",
            "agent: API Error: 529 Overloaded",
        ]
    );
}
