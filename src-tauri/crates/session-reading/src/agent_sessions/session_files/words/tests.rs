use std::fs;
use std::io::Write as _;

use serde_json::{Value, json};
use tempfile::TempDir;

use super::{LOOK_BACK_BYTES, STRETCH_BYTES, WordsFile};
use crate::last_words::{ANSWER_MAX_CHARS, LastWords, REQUEST_MAX_CHARS, Said};

/// A session's file a test writes on.
struct Talk {
    _folder: TempDir,
    words: WordsFile,
}

impl Talk {
    fn of(records: &[Value]) -> Self {
        let folder = tempfile::tempdir().expect("a folder");
        let words = WordsFile::of(&folder.path().join("talk.jsonl"));
        fs::write(&words.path, "").expect("a file");
        let talk = Self {
            _folder: folder,
            words,
        };
        talk.goes_on(records);
        talk
    }

    fn goes_on(&self, records: &[Value]) {
        let lines: String = records.iter().map(|record| format!("{record}\n")).collect();
        self.append(&lines);
    }

    fn append(&self, text: &str) {
        let mut file = fs::OpenOptions::new()
            .append(true)
            .open(&self.words.path)
            .expect("the file");
        file.write_all(text.as_bytes()).expect("written");
    }

    /// The request and the answer it reads.
    fn says(&mut self) -> (Option<Said>, Option<Said>) {
        match self.words.read() {
            LastWords::Read { request, answer } => (request, answer),
            LastWords::NotRead => panic!("the file was not read"),
        }
    }

    fn texts(&mut self) -> (Option<String>, Option<String>) {
        let (request, answer) = self.says();
        (request.map(|said| said.text), answer.map(|said| said.text))
    }
}

fn asks(text: &str) -> Value {
    json!({ "type": "user", "origin": { "kind": "human" }, "timestamp": "2026-12-29T03:00:00.000Z",
        "message": { "role": "user", "content": text } })
}

fn answers(text: &str) -> Value {
    json!({ "type": "assistant", "timestamp": "2026-12-29T03:05:00.000Z",
        "message": { "stop_reason": "end_turn", "content": [{ "type": "text", "text": text }] } })
}

fn works(text: &str) -> Value {
    json!({ "type": "assistant", "message": { "stop_reason": "tool_use", "content": [{ "type": "text", "text": text }] } })
}

fn both(request: &str, answer: &str) -> (Option<String>, Option<String>) {
    (Some(request.to_string()), Some(answer.to_string()))
}

#[test]
fn the_latest_request_and_the_words_that_closed_its_turn_are_read() {
    let mut talk = Talk::of(&[
        asks("make the export faster"),
        answers("Done: it takes a second."),
        asks("now the import"),
        works("I will look at the import first."),
        answers("The import takes two seconds."),
    ]);
    let (request, answer) = talk.says();
    let (request, answer) = (request.expect("a request"), answer.expect("an answer"));
    assert_eq!(request.text, "now the import");
    assert_eq!(answer.text, "The import takes two seconds.");
    assert!(!request.is_cut && !answer.is_cut);
}

#[test]
fn a_new_request_takes_the_answer_to_the_one_before_away() {
    let mut talk = Talk::of(&[asks("first"), answers("one")]);
    assert_eq!(talk.texts(), both("first", "one"));
    talk.goes_on(&[asks("second"), works("looking")]);
    assert_eq!(talk.texts(), (Some("second".into()), None));
    talk.goes_on(&[answers("two")]);
    assert_eq!(talk.texts(), both("second", "two"));
    // The turn went on by itself, as after a command that ran in the background.
    talk.goes_on(&[answers("two, and it is tested")]);
    assert_eq!(talk.texts(), both("second", "two, and it is tested"));
    assert_eq!(talk.texts(), both("second", "two, and it is tested"));
}

#[test]
fn a_message_typed_while_the_agent_worked_is_the_latest_request() {
    let queued = |origin: &str, mode: &str, prompt: Value| {
        json!({ "type": "attachment", "attachment": { "type": "queued_command", "commandMode": mode,
            "origin": { "kind": origin }, "prompt": prompt } })
    };
    let picture = json!([{ "type": "text", "text": "and this one" }, { "type": "image", "source": { "data": "PLANTED" } }]);
    let mut talk = Talk::of(&[
        asks("first"),
        queued("human", "prompt", picture),
        queued("task-notification", "task-notification", "PLANTED".into()),
        queued("peer", "prompt", "PLANTED".into()),
    ]);
    assert_eq!(talk.texts(), (Some("and this one".into()), None));
}

/// Each holds the marks of a person's message or of a closing answer, but not as its own.
#[test]
fn nothing_but_a_persons_own_message_and_a_closing_answer_is_read() {
    let forged = asks("PLANTED").to_string();
    let with = |record: Value, mark: &str| {
        let mut record = record;
        record[mark] = json!(true);
        record
    };
    let mut other_kinds = vec![
        json!({ "type": "user", "message": { "content": "PLANTED \"human\"" } }),
        json!({ "type": "user", "origin": null, "message": { "content": "PLANTED \"human\"" } }),
        json!({ "type": "user", "origin": { "kind": "peer" }, "message": { "content": forged } }),
        json!({ "type": "user", "origin": { "kind": "peer", "name": "human" }, "message": { "content": "PLANTED" } }),
        json!({ "type": "user", "message": { "content": [{ "type": "tool_result", "content": forged }] } }),
        json!({ "type": "user", "origin": { "kind": "human" }, "message": { "content": [{ "type": "tool_result",
            "content": [{ "type": "text", "text": "PLANTED" }] }] } }),
        json!({ "type": "last-prompt", "lastPrompt": "PLANTED \"human\"" }),
        json!({ "type": "assistant", "message": { "stop_reason": "end_turn", "content": [{ "type": "thinking",
            "thinking": "PLANTED", "text": "PLANTED" }] } }),
        json!({ "type": "assistant", "message": { "stop_reason": "tool_use", "content": [{ "type": "tool_use",
            "input": { "content": answers("PLANTED").to_string() } }] } }),
        with(asks("PLANTED"), "isCompactSummary"),
    ];
    for mark in ["isMeta", "isSidechain"] {
        other_kinds.push(with(asks("PLANTED"), mark));
        other_kinds.push(with(answers("PLANTED"), mark));
    }
    other_kinds.push(with(answers("PLANTED"), "isApiErrorMessage"));
    for planted in &other_kinds {
        let mut talk = Talk::of(&[asks("mine"), answers("yours"), planted.clone()]);
        assert_eq!(talk.texts(), both("mine", "yours"), "{planted}");
        let mut talk = Talk::of(std::slice::from_ref(planted));
        assert_eq!(talk.texts(), (None, None), "{planted} alone");
    }
}

#[test]
fn a_secret_is_masked_before_the_cut_and_no_debug_form_tells_the_text() {
    let key = "sk-ant-api03-AbCdEf0123456789AbCdEf0123456789";
    let before_the_cut = "a ".repeat(REQUEST_MAX_CHARS / 2 - 8);
    let mut talk = Talk::of(&[
        asks(&format!("{before_the_cut}{key} {before_the_cut}")),
        answers("password: hunter2\nIt \u{202e}works."),
    ]);
    let (request, answer) = talk.says();
    let request = request.expect("a request");
    assert!(request.is_cut);
    assert!(!request.text.contains("sk-ant"), "{}", request.text);
    let answer = answer.expect("an answer");
    assert!(!answer.text.contains("hunter2"), "{}", answer.text);
    assert!(answer.text.ends_with("\nIt works."), "{}", answer.text);
    let told = format!("{:?}", talk.words.read());
    assert!(!told.contains("works") && !told.contains("a a"), "{told}");
}

#[test]
fn a_long_text_keeps_its_start_and_is_never_cut_inside_a_syllable() {
    let mut talk = Talk::of(&[
        asks(&"\u{1112}\u{1161}\u{11ab} ".repeat(REQUEST_MAX_CHARS)),
        answers(&format!("Start{}", "가".repeat(1024 * 1024))),
    ]);
    let (request, answer) = talk.says();
    let request = request.expect("a request");
    assert!(
        request.is_cut && request.text.ends_with('한'),
        "{}",
        request.text
    );
    let answer = answer.expect("an answer");
    assert!(answer.is_cut && answer.text.starts_with("Start"));
    assert_eq!(answer.text.chars().count(), ANSWER_MAX_CHARS);
}

#[test]
fn a_request_far_back_is_found_past_lines_longer_than_a_stretch() {
    let picture =
        json!({ "type": "user", "message": { "content": "x".repeat(3 * STRETCH_BYTES + 7) } });
    let mut talk = Talk::of(&[asks("far back"), picture, answers("found")]);
    assert_eq!(talk.texts(), both("far back", "found"));
}

/// The next read starts at the line it left, and a request that lies too far back is not looked for.
#[test]
fn a_request_past_the_look_back_is_not_read_and_the_answer_still_is() {
    let line = json!({ "type": "user", "message": { "content": "x".repeat(STRETCH_BYTES) } })
        .to_string()
        + "\n";
    let mut talk = Talk::of(&[asks("too far")]);
    for _ in 0..=LOOK_BACK_BYTES / line.len() as u64 {
        talk.append(&line);
    }
    talk.goes_on(&[answers("here")]);
    assert_eq!(talk.texts(), (None, Some("here".into())));
    talk.goes_on(&[asks("near")]);
    assert_eq!(talk.texts(), (Some("near".into()), None));
}

#[test]
fn a_line_still_being_written_waits_and_a_file_put_in_its_place_is_read_anew() {
    let mut talk = Talk::of(&[asks("first"), answers("one")]);
    let next = asks("second").to_string();
    let (start, end) = next.split_at(40);
    talk.append(start);
    assert_eq!(talk.texts(), both("first", "one"));
    talk.append(end);
    assert_eq!(talk.texts(), both("first", "one"));
    talk.append("\n");
    assert_eq!(talk.texts(), (Some("second".into()), None));

    fs::remove_file(&talk.words.path).expect("removed");
    assert_eq!(talk.words.read(), LastWords::NotRead);
    fs::write(&talk.words.path, "").expect("a new file");
    assert_eq!(talk.texts(), (None, None));
}

#[test]
fn a_link_is_not_followed() {
    let talk = Talk::of(&[asks("elsewhere")]);
    let link = talk.words.path.with_file_name("link.jsonl");
    std::os::unix::fs::symlink(&talk.words.path, &link).expect("a link");
    assert_eq!(WordsFile::of(&link).read(), LastWords::NotRead);
}

#[test]
fn a_latest_message_without_words_never_lets_an_older_one_stand_for_it() {
    let picture = json!([{ "type": "image", "source": {} }]);
    let mut talk = Talk::of(&[asks("older"), answers("Done.")]);
    talk.goes_on(&[
        json!({ "type": "user", "origin": { "kind": "human" }, "message": { "content": picture } }),
    ]);
    assert_eq!(talk.texts(), (None, None));
    talk.goes_on(&[answers("I see it.")]);
    assert_eq!(talk.texts(), (None, Some("I see it.".into())));
    talk.goes_on(&[
        json!({ "type": "user", "isMeta": null, "origin": { "kind": "human" },
        "message": { "content": "newest" } }),
    ]);
    assert_eq!(talk.texts(), (Some("newest".into()), None));
}

#[test]
fn a_word_cut_by_what_is_looked_at_is_not_shown() {
    let blank = " ".repeat(64 * 1024 - 4);
    let said = Said::of(
        &format!("Use{blank}ghp_{}", "a1B2".repeat(9)),
        ANSWER_MAX_CHARS,
    );
    assert_eq!(
        said.map(|said| (said.text, said.is_cut)),
        Some(("Use".into(), true))
    );
}
