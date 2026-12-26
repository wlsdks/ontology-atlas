//! Codex in a terminal, by a stand-in that is made up from its source (`rust-v0.180.0`) and draws, asks for
//! trust and runs its hooks as that reads. No Codex runs here.

use agent_programs::Codex;
use agent_talk::program::Settings;
use agent_talk::{FirstQuestion, SessionName, TurnLimit, WhyNotBegun};
use serde_json::{Value, json};
use turn_engine::Hears;

use super::ruled::{Panel, args, run};
use super::*;
use crate::ruled_run::{RuledRun, RuledStart};

pub(super) const SESSION: &str = "0199a2f3-0000-7000-8000-000000000001";

/// Its conversations are named by itself. `trusted` in the home holds what the person said yes to, and
/// `answers` what they pick where it asks. Of `reports` one that `keeps` a line goes to its file of the
/// conversation, and one that `waits_for` a file waits; the others are given to their hook. TOML on one
/// line is JSON with another sign before each value. Where the home has `draws` it goes on with an input line: a word
/// written into `does` has it do something, and `did` tells what a key did.
const STAND_IN: &str = include_str!("codex.pl");

pub(super) fn panel(shell: &str) -> Panel {
    let panel = Panel::new(shell);
    panel.desk.program("codex", STAND_IN);
    panel
}

pub(super) fn of_codex(message: &str) -> RuledRun {
    RuledRun {
        program: &Codex,
        rules: Arc::new(|_| Some(serde_json::Map::new())),
        mode: crate::Mode::ThePersons,
        ..run(message)
    }
}

pub(super) fn reported(event: &str, beside: &Value) -> Value {
    let mut report = json!({
        "hook_event_name": event, "session_id": SESSION,
        "transcript_path": null, "cwd": "/work", "model": "gpt-5.6",
    });
    let fields = report.as_object_mut().unwrap();
    fields.extend(beside.as_object().unwrap().clone());
    report
}

fn asks_first(panel: &Panel) -> Option<FirstQuestion> {
    panel.heard.talk.lock().unwrap().view().asks_first
}

fn hears(panel: &Panel) -> Hears {
    panel.heard.talk.lock().unwrap().view().hears
}

#[test]
fn what_the_person_trusted_once_holds_for_the_next_run_too() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let panel = panel(shell);
        panel.reports(&[reported("SessionStart", &json!({ "source": "startup" }))]);
        let id = panel.open(of_codex("look"));
        panel.told("asks");
        let asks = || asks_first(&panel) == Some(FirstQuestion::LetsHooksRun);
        until("the question", asks, String::new);
        assert_eq!(hears(&panel), Hears::NotYet, "{shell}");
        fs::write(panel.home().join("answers"), "trust").unwrap();
        until("a word", || hears(&panel) == Hears::Yes, String::new);
        assert_eq!(asks_first(&panel), None);
        assert_eq!(
            panel.told("answer-0"),
            "",
            "a hook that says prints nothing"
        );
        let first = panel.seen();
        panel.leaves("0");
        panel.ends(&id);

        for file in ["leave", "seen", "ready", "asks"] {
            fs::remove_file(panel.home().join(file)).unwrap();
        }
        panel.open(of_codex("again"));
        panel.told("ready");
        assert!(
            !panel.home().join("asks").exists(),
            "{shell}: it asked again"
        );
        let second = panel.seen();
        assert_eq!(first["config"]["hooks"], second["config"]["hooks"]);
        let folder = |seen: &Value| seen["env"]["ATLAS_RUN_FOLDER"].clone();
        assert!(folder(&first).is_string() && folder(&first) != folder(&second));
    }
}

#[test]
fn a_person_who_trusts_no_hook_has_their_codex_and_the_panel_hears_nothing() {
    let panel = panel("/bin/zsh");
    fs::write(panel.home().join("answers"), "continue").unwrap();
    let id = panel.open(of_codex("look"));
    panel.told("asks");
    let since = Instant::now();
    while hears(&panel) == Hears::NotYet && since.elapsed() < PATIENCE * 2 {
        thread::sleep(LOOK_GAP);
    }
    assert_eq!(hears(&panel), Hears::Nothing);
    assert_eq!(asks_first(&panel), None);
    assert_eq!(args(&panel.seen()).last(), Some(&"look"));
    let screen = panel.desk.watch(&id);
    screen.wait_for("Ask Codex to do anything");
}

#[test]
fn codex_is_begun_and_gone_on_with_by_its_own_words_and_gets_the_server() {
    let goes_on = RuledStart::GoesOn(SessionName::read(SESSION).unwrap());
    for (start, words) in [
        (RuledStart::Anew(Uuid::nil()), &[][..]),
        (goes_on, &["resume", SESSION]),
    ] {
        let panel = panel("/bin/zsh");
        let mut asked = of_codex(HOSTILE);
        asked.start = start;
        let server = json!({
            "type": "stdio", "command": "/atlas server", "args": ["mcp"],
            "env": { "OATLAS_VAULT": "/work" },
        });
        asked.servers.0.insert("atlas-vault-k3".into(), server);
        panel.open(asked);
        let seen = panel.seen();
        let args = args(&seen);
        assert!(
            args.starts_with(words) && args.ends_with(&["--", HOSTILE]),
            "{args:?}"
        );
        assert!(
            !args
                .iter()
                .any(|one| one.contains(&Uuid::nil().to_string()))
        );
        assert!(!args.iter().any(|one| one.contains("bypass")));
        let server = &seen["config"]["mcp_servers"]["atlas-vault-k3"];
        let expected = json!({
            "command": "/atlas server", "args": ["mcp"], "env": { "OATLAS_VAULT": "/work" }
        });
        assert_eq!(*server, expected);
    }
}

#[test]
fn a_run_that_codex_cannot_be_held_to_is_not_started() {
    let panel = panel("/bin/zsh");
    let secret = json!({
        "type": "stdio", "command": "x", "args": [], "env": { "TOKEN": "s3cret" }
    });
    let header =
        json!({ "type": "http", "url": "https://x.example", "headers": { "A": "s3cret" } });
    let of = |change: &dyn Fn(&mut RuledRun)| {
        let mut run = of_codex("look");
        change(&mut run);
        run
    };
    for run in [
        of(&|run| run.settings = Settings::TheRulesAlone),
        of(&|run| run.tools = crate::Tools::None),
        of(&|run| run.attaches = crate::Attaches::Nothing),
        of(&|run| {
            run.limit = TurnLimit::ReadsOnly;
            run.atlas_server = Some("a'b".into());
        }),
        of(&|run| run.instructions = Some("Be brief.".into())),
        of(&|run| run.rules = Arc::new(|_| json!({ "a": 1 }).as_object().cloned())),
        of(&|run| drop(run.servers.0.insert("a".into(), secret.clone()))),
        of(&|run| drop(run.servers.0.insert("a".into(), header.clone()))),
    ] {
        let opened = panel.desk.try_open(Program::Ruled(Box::new(run)));
        assert!(matches!(opened, Err(Refusal::NotStarted(_))));
    }
    assert!(!panel.home().join("seen").exists());
}

#[test]
fn a_word_that_opens_another_codex_and_a_conversation_it_forgot_are_told() {
    let wrapped = panel("/bin/zsh");
    wrapped.starts_with("alias codex='codex --profile work'");
    let id = wrapped.open(of_codex("look"));
    wrapped.ends(&id);
    until("why", || wrapped.not_begun().is_some(), String::new);
    assert_eq!(wrapped.not_begun(), Some(WhyNotBegun::Wrapped));
    assert!(!wrapped.home().join("seen").exists());

    let forgot = panel("/bin/zsh");
    fs::write(forgot.home().join("forgot"), "").unwrap();
    let mut asked = of_codex("look");
    asked.start = RuledStart::GoesOn(SessionName::read("a").unwrap());
    forgot.open(asked);
    until("why", || forgot.not_begun().is_some(), String::new);
    assert_eq!(forgot.not_begun(), Some(WhyNotBegun::DidNotGoOn));
}

/// Codex tells nothing before its first turn, so its own sandbox holds the limit and the message goes with it.
#[test]
fn a_limit_is_held_by_the_sandbox_codex_is_started_with() {
    const ASKS: [&str; 5] = [
        "--sandbox",
        "read-only",
        "--ask-for-approval",
        "on-request",
        r#"--config=approvals_reviewer="user""#,
    ];
    const READS: [&str; 4] = ["--sandbox", "read-only", "--ask-for-approval", "never"];
    const WRITES_ASK: &str =
        r#"--config=mcp_servers.atlas-k3.default_tools_approval_mode="writes""#;
    use crate::Mode::{Asks, Auto, Plans, ThePersons};
    use TurnLimit::{AsksEachWrite, Follows, ReadsOnly};
    for (of_message, of_talk, mode, words) in [
        (ReadsOnly, Follows, Auto, &READS[..]),
        (Follows, ReadsOnly, ThePersons, &READS),
        (Follows, AsksEachWrite, Auto, &ASKS),
        (AsksEachWrite, Follows, Plans, &READS),
        (ReadsOnly, Follows, Asks, &READS),
        (Follows, Follows, Asks, &ASKS),
        (Follows, Follows, ThePersons, &[]),
    ] {
        let panel = panel("/bin/zsh");
        let mut asked = of_codex("look");
        (asked.limit, asked.limit_of_talk, asked.mode) = (of_message, of_talk, mode);
        asked.atlas_server = Some("atlas-k3".into());
        panel.open(asked);
        let seen = panel.seen();
        let args = args(&seen);
        assert!(
            args.starts_with(words) && args.ends_with(&["--", "look"]),
            "{args:?}"
        );
        let is_limited = of_message.max(of_talk) > Follows;
        assert_eq!(args.contains(&WRITES_ASK), is_limited, "{args:?}");
        let sandboxes = args.iter().filter(|one| **one == "--sandbox");
        assert_eq!(sandboxes.count(), usize::from(!words.is_empty()));
    }
}

#[test]
fn a_question_of_codex_takes_yes_or_no_and_only_its_own_call_ends_it() {
    let panel = panel("/bin/zsh");
    fs::write(panel.home().join("answers"), "trust").unwrap();
    let begins = |id: &str, command: &str| {
        let call = json!({ "turn_id": "t1", "tool_name": "Bash", "tool_use_id": id, "tool_input": { "command": command } });
        reported("PreToolUse", &call)
    };
    let ended = |id: &str, command: &str| {
        let call = json!({ "turn_id": "t1", "tool_name": "Bash", "tool_use_id": id, "tool_input": { "command": command }, "tool_response": "" });
        reported("PostToolUse", &call)
    };
    let asks = json!({
        "turn_id": "t1", "tool_name": "Bash",
        "tool_input": { "command": "touch a", "description": "Make the file" },
    });
    // It waits beside the other call, which ends first.
    let mut question = reported("PermissionRequest", &asks);
    question["beside"] = json!(true);
    panel.reports(&[
        reported(
            "UserPromptSubmit",
            &json!({ "turn_id": "t1", "prompt": "look" }),
        ),
        begins("c1", "touch a"),
        begins("c2", "ls"),
        question,
        json!({ "waits_for": "asked" }),
        ended("c2", "ls"),
        json!({ "waits_for": "answered" }),
        ended("c1", "touch a"),
    ]);
    panel.open(of_codex("look"));
    let asked = || panel.heard.talk.lock().unwrap().view().asks.clone();
    until("a question", || !asked().is_empty(), String::new);
    fs::write(panel.home().join("asked"), "").unwrap();
    panel.told("answer-3");
    thread::sleep(Duration::from_millis(100));
    let ask = asked().first().cloned().expect("it stands still");
    assert!(ask.offers.is_empty() && ask.step.is_some());
    let order = |leave| {
        panel
            .heard
            .talk
            .lock()
            .unwrap()
            .let_go(ask.id.as_str(), leave, ())
    };
    let Ok(order) = order(agent_talk::Leave::Once) else {
        panic!("it fits")
    };
    assert_eq!(panel.desk.terminals.answer(order), crate::Arrived::Sent);
    let answer: Value = serde_json::from_str(&panel.told("answer-beside")).unwrap();
    let decision = &answer["hookSpecificOutput"]["decision"];
    assert_eq!(*decision, json!({ "behavior": "allow" }));
}

/// As a task opens one: by the word, with the hooks beside it where the word is Codex itself.
#[test]
fn a_task_on_codex_is_heard_too() {
    let panel = panel("/bin/zsh");
    fs::write(panel.home().join("answers"), "trust").unwrap();
    panel.reports(&[reported("SessionStart", &json!({ "source": "startup" }))]);
    let start = TalkStart::First {
        session: Uuid::nil(),
        message: "look".into(),
    };
    panel.desk.open(Program::Talk(&Codex, start));
    until("a word", || hears(&panel) == Hears::Yes, String::new);
    let seen = panel.seen();
    assert_eq!(args(&seen).last(), Some(&"look"));
    assert!(seen["config"]["hooks"].is_object());
}
