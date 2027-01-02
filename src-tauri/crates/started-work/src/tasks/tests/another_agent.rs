//! Tasks of an agent other than the one Atlas opens by itself: Codex, by its stand-in, and one that no build has.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, channel};

use agent_programs::{CODEX_WITH_HOOKS, Codex, MadeUp};
use agent_talk::program::{ModelName, TalkProgram};
use serde_json::{Value, json};
use terminal_host::HearsTalk as _;

use super::ends::{Nobody, agent_of, goes_on_as};
use super::*;
use crate::{LostLine, NamesModels, WhyLost};

/// What the stand-in names its conversation.
pub(super) const NAMED: &str = "0199a2f3-0000-7000-8000-000000000001";

pub(super) const CODEXS_FILE: &str =
    "rollout-2026-12-27T10-00-00-0199a2f3-0000-7000-8000-000000000001.jsonl";

/// Notes how it was called, and goes on until Enter.
const NOTES_ITS_CALL: &str = r#"#!/bin/sh
echo "$*" >> "$HOME/said/calls"
read -r typed
"#;

impl Desk {
    /// `codex` is a stand-in whose hooks the person trusts, and which tells of one turn.
    pub(super) fn with_codex() -> Self {
        let desk = Self::new();
        let node = desk.at("home/bin/node");
        fs::remove_file(&node).unwrap();
        std::os::unix::fs::symlink("/usr/bin/perl", node).unwrap();
        desk.write_program("home/bin/codex", CODEX_WITH_HOOKS);
        fs::write(desk.at("home/answers"), "trust").unwrap();
        desk.codex_says(&["fix login"]);
        desk.work.tell_talks(Arc::new(Nobody));
        desk
    }

    /// Each message is a turn of its own, answered at once.
    fn codex_says(&self, messages: &[&str]) {
        let report = |event: &str, turn: usize, beside: Value| {
            let mut report = json!({
                "hook_event_name": event, "session_id": NAMED, "turn_id": format!("t{turn}"),
                "transcript_path": null, "cwd": "/work", "model": "gpt-5.6",
            });
            let fields = report.as_object_mut().unwrap();
            fields.extend(beside.as_object().unwrap().clone());
            report.to_string()
        };
        let turns = messages.iter().enumerate().flat_map(|(turn, message)| {
            [
                report("UserPromptSubmit", turn, json!({ "prompt": message })),
                report("Stop", turn, json!({ "last_assistant_message": "Done." })),
            ]
        });
        let reports = turns.collect::<Vec<_>>().join("\n");
        fs::write(self.at("home/reports"), reports).unwrap();
    }

    fn start_with(&self, program: &'static dyn TalkProgram, message: &str) -> StartAnswer {
        let ask = Ask {
            own: ForThisTask {
                program: Some(program),
                ..ForThisTask::default()
            },
            ..self.ask(message)
        };
        self.work.start(&Turns::of_the_app(), &ask)
    }

    #[track_caller]
    pub(super) fn started_with(
        &self,
        program: &'static dyn TalkProgram,
        message: &str,
    ) -> StartedTask {
        match self.start_with(program, message) {
            StartAnswer::Started { task } => task,
            other => panic!("{other:?}"),
        }
    }

    fn args_of_codex(&self) -> Vec<String> {
        let seen = fs::read_to_string(self.at("home/seen")).unwrap_or_default();
        let seen: Value = serde_json::from_str(&seen).unwrap_or_default();
        let args = seen["args"].as_array().cloned().unwrap_or_default();
        let args = args.iter().filter_map(|one| one.as_str());
        args.filter(|one| !one.starts_with("--config="))
            .map(str::to_owned)
            .collect()
    }

    #[track_caller]
    pub(super) fn wait_for_name(&self, id: Uuid) {
        let named = || self.row(id).session.to_string();
        until(|| named() == NAMED, || format!("named {}", named()));
    }

    /// The name of the file its agent keeps its conversation in.
    #[track_caller]
    fn file_it_named(&self, id: Uuid) -> String {
        let named = self.work.conversation_it_named(id).unwrap();
        assert_eq!(named.name.as_str(), NAMED);
        let file = named.file.unwrap();
        file.file_name().unwrap().to_str().unwrap().to_owned()
    }

    /// A task of an earlier run, whose agent ran without Atlas's hooks and so told nothing.
    fn resting_untold(&mut self) -> Uuid {
        fs::write(self.at("home/answers"), "no").unwrap();
        let task = self.started_with(&Codex, "fix login");
        self.wait_for_agent(task.id, Agent::Running);
        until(|| self.at("home/ready").exists(), || "it runs".into());
        assert_ne!(self.row(task.id).session.to_string(), NAMED);
        self.restart();
        fs::remove_file(self.at("home/seen")).unwrap();
        self.work.list().unwrap().remove(0).id
    }

    fn line_named_by(&self, first: Uuid) -> Value {
        let line = self.at(&format!("home/kept/{first}.json"));
        serde_json::from_slice(&fs::read(line).unwrap()).unwrap()
    }
}

#[test]
fn a_task_on_codex_goes_on_with_the_conversation_codex_named_also_after_a_restart() {
    let mut desk = Desk::with_codex();
    let task = desk.started_with(&Codex, "fix login");
    assert_eq!(task.program, "codex");
    desk.wait_for_name(task.id);
    assert_eq!(desk.args_of_codex(), ["--", "fix login"]);
    let line = || desk.line_named_by(task.session);
    until(|| line()["lastTurn"].is_object(), || line().to_string());
    assert_eq!(
        [&line()["tool"], &line()["format"], &line()["named"]["id"]],
        [&json!("codex"), &json!(3), &json!(NAMED)]
    );

    desk.restart();
    let rows = desk.work.list().unwrap();
    let row = rows.first().expect("it came back");
    assert_eq!(
        (row.program, row.session.to_string()),
        ("codex", NAMED.into())
    );
    assert!(row.can_continue && !row.holds_message);
    assert_eq!(desk.file_it_named(row.id), CODEXS_FILE);
    fs::remove_file(desk.at("home/seen")).unwrap();
    desk.work.continue_with(row.id, "and then?", SIZE).unwrap();
    until(|| !desk.args_of_codex().is_empty(), || "it goes on".into());
    assert_eq!(desk.args_of_codex(), ["resume", NAMED, "--", "and then?"]);
    desk.wait_for_agent(row.id, Agent::Running);
}

/// Codex cleared the conversation away, so it begins another one, which is the task's from then on.
#[test]
fn where_codex_does_not_find_the_conversation_the_next_one_is_the_tasks() {
    let desk = Desk::with_codex();
    let task = desk.started_with(&Codex, "fix login");
    desk.wait_for_name(task.id);
    fs::write(desk.at("home/leave"), "0").unwrap();
    desk.wait_for_agent(task.id, Agent::Ended { status: 0 });
    for file in ["leave", "ready"] {
        fs::remove_file(desk.at("home").join(file)).unwrap();
    }
    fs::write(desk.at("home/forgot"), "").unwrap();
    let another = "0199a2f3-0000-7000-8000-000000000002";
    let codex = CODEX_WITH_HOOKS.replace(NAMED, another);
    desk.write_program("home/bin/codex", &codex);
    let reports = fs::read_to_string(desk.at("home/reports")).unwrap();
    fs::write(desk.at("home/reports"), reports.replace(NAMED, another)).unwrap();

    desk.work.continue_with(task.id, "", SIZE).unwrap();
    let now = || desk.row(task.id).session.to_string();
    until(|| now() == another, now);
    // The row has it first, and the line right after.
    let line = || desk.line_named_by(task.session);
    until(|| line()["named"]["id"] == another, || line().to_string());
}

/// `/new` in the same terminal begins one that is not the task's, as with Claude Code.
#[test]
fn a_second_conversation_in_the_same_terminal_is_not_the_tasks() {
    let desk = Desk::new();
    desk.write_program("home/bin/codex", NOTES_ITS_CALL);
    let task = desk.started_with(&Codex, "fix login");
    let ear = agent_of(&desk, task.id);
    let first: Uuid = NAMED.parse().unwrap();
    for (at, conversation) in [(1, first), (2, Uuid::new_v4())] {
        ear.hear("t", vec![goes_on_as(at, conversation)], Instant::now());
        assert_eq!(desk.row(task.id).session, first);
    }
}

#[test]
fn a_report_without_the_file_forgets_none_that_was_told() {
    let mut desk = Desk::with_codex();
    let task = desk.started_with(&Codex, "fix login");
    desk.wait_for_name(task.id);
    let line = || desk.line_named_by(task.session);
    until(
        || line()["named"]["file"].is_string(),
        || line().to_string(),
    );
    let ear = agent_of(&desk, task.id);
    let named = goes_on_as(1, NAMED.parse().unwrap());
    ear.hear("t", vec![named], Instant::now());
    assert_eq!(desk.file_it_named(task.id), CODEXS_FILE);
    desk.restart();
    desk.work.list().unwrap();
    assert_eq!(desk.file_it_named(task.id), CODEXS_FILE);
}

/// None can be gone on with before it was named, and a made-up name would open nothing.
#[test]
fn a_conversation_that_nobody_can_name_is_begun_anew() {
    let mut desk = Desk::with_codex();
    let task = desk.resting_untold();
    fs::remove_dir_all(desk.at("home/.codex/sessions")).unwrap();
    assert_eq!(desk.work.conversation_it_named(task), None);
    desk.work.continue_with(task, "", SIZE).unwrap();
    until(|| desk.at("home/seen").exists(), || "it begins".into());
    assert_eq!(desk.args_of_codex(), Vec::<String>::new());
}

#[test]
fn only_an_agent_that_lists_nothing_is_looked_for_in_the_folder_of_its_task() {
    let desk = Desk::with_codex();
    let codex = desk.started_with(&Codex, "one");
    assert_eq!(
        desk.work.runs_unlisted_in(codex.id),
        Some(("codex", codex.folder))
    );
    let claude = desk.started_with(&agent_programs::ClaudeCode, "two");
    assert_eq!(desk.work.runs_unlisted_in(claude.id), None);
}

#[test]
fn a_conversation_that_codex_told_nothing_of_is_found_in_its_own_files() {
    let mut desk = Desk::with_codex();
    let task = desk.resting_untold();
    desk.work.continue_with(task, "and then?", SIZE).unwrap();
    until(|| !desk.args_of_codex().is_empty(), || "it goes on".into());
    assert_eq!(desk.args_of_codex(), ["resume", NAMED, "--", "and then?"]);
    assert_eq!(desk.file_it_named(task), CODEXS_FILE);

    desk.restart();
    fs::remove_dir_all(desk.at("home/.codex/sessions")).unwrap();
    let row = desk.work.list().unwrap().remove(0);
    assert_eq!(row.session.to_string(), NAMED, "it is not looked for again");
}

#[test]
fn an_agent_nobody_has_yet_starts_ends_and_comes_back() {
    let mut desk = Desk::new();
    let calls = || desk.said("calls").unwrap_or_default();
    desk.write_program("home/bin/made-up", NOTES_ITS_CALL);
    let task = desk.started_with(&MadeUp, "fix login");
    until(|| calls().ends_with("-- fix login\n"), calls);
    desk.wait_for_agent(task.id, Agent::Running);
    desk.press_enter(task.id);
    desk.wait_for_agent(task.id, Agent::Ended { status: 0 });

    desk.restart();
    let row = desk.work.list().unwrap().remove(0);
    assert_eq!((row.program, row.can_continue), ("made-up", true));
    desk.work.continue_with(row.id, "", SIZE).unwrap();
    desk.wait_for_agent(row.id, Agent::Running);
}

#[test]
fn a_task_of_an_agent_this_build_does_not_know_stays_on_the_disk() {
    let mut desk = Desk::new();
    desk.write_program("home/bin/made-up", NOTES_ITS_CALL);
    let task = desk.started_with(&MadeUp, "fix login");
    let file = desk.at(&format!("home/kept/{}.json", task.session));
    desk.work.stop();
    let before = fs::read(&file).unwrap();
    desk.work.settings.others = &[];
    desk.restart();
    assert!(desk.work.list().unwrap().is_empty());
    let lost = LostLine {
        id: Some(task.session),
        why: WhyLost::WrittenByNewerAtlas,
    };
    assert_eq!(desk.work.lost().unwrap(), [lost]);
    assert!(desk.work.take_off(task.session).is_err());
    assert_eq!(fs::read(&file).unwrap(), before);
}

#[test]
fn an_agent_without_accounts_starts_on_none_and_one_that_is_not_there_starts_nothing() {
    let desk = Desk::new();
    let ask = Ask {
        own: ForThisTask {
            program: Some(&Codex),
            ..ForThisTask::default()
        },
        account: AccountId::Own(desk.account("first")).into(),
        ..desk.ask("fix login")
    };
    let refused = |why| StartAnswer::Refused {
        why: Refusal::Account { why },
    };
    let answer = desk.work.start(&Turns::of_the_app(), &ask);
    assert_eq!(answer, refused(agent_accounts::Refusal::NotListed));
    let answer = desk.start_with(&Codex, "fix login");
    assert_eq!(answer, refused(agent_accounts::Refusal::NoProgram));
    assert!(desk.work.list().unwrap().is_empty());
}

struct AlwaysStandIn;

impl NamesModels for AlwaysStandIn {
    fn in_place_of_theirs(&self, program: &dyn TalkProgram, _: &Path) -> Option<ModelName> {
        assert_eq!(program.command(), "codex");
        ModelName::read("gpt-5.6")
    }
}

#[test]
fn a_first_conversation_begins_with_the_model_that_stands_in_and_a_later_one_keeps_its_own() {
    let desk = Desk::with_codex();
    desk.work.name_models_with(Arc::new(AlwaysStandIn));
    let task = desk.started_with(&Codex, "fix login");
    desk.wait_for_name(task.id);
    assert_eq!(
        desk.args_of_codex(),
        ["--model", "gpt-5.6", "--", "fix login"]
    );
    fs::write(desk.at("home/leave"), "0").unwrap();
    desk.wait_for_agent(task.id, Agent::Ended { status: 0 });
    for file in ["leave", "seen"] {
        fs::remove_file(desk.at("home").join(file)).unwrap();
    }
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    until(|| !desk.args_of_codex().is_empty(), || "it goes on".into());
    assert_eq!(desk.args_of_codex(), ["resume", NAMED]);
}

/// Asked for a model, it answers once the test has dropped the other end.
struct Slow(Mutex<Receiver<()>>, AtomicBool);

impl NamesModels for Slow {
    fn in_place_of_theirs(&self, _: &dyn TalkProgram, _: &Path) -> Option<ModelName> {
        self.1.store(true, Ordering::SeqCst);
        let _ = self.0.lock().unwrap().recv();
        None
    }
}

#[test]
fn a_task_ended_while_the_models_are_asked_for_opens_no_agent() {
    let desk = Desk::with_codex();
    let (answers, waits) = channel();
    let models = Arc::new(Slow(Mutex::new(waits), AtomicBool::new(false)));
    desk.work.name_models_with(Arc::clone(&models) as _);
    thread::scope(|scope| {
        let start = scope.spawn(|| desk.start_with(&Codex, "fix login"));
        until(|| models.1.load(Ordering::SeqCst), || "never asked".into());
        let id = desk.work.list().unwrap()[0].id;
        desk.work.end(&Turns::of_the_app(), id).unwrap();
        drop(answers);
        let answer = start.join().unwrap();
        let why = UnopenedAgent::Ended;
        assert!(
            matches!(&answer, StartAnswer::WithoutAgent { why: told, .. } if *told == why),
            "{answer:?}"
        );
    });
    assert!(!desk.at("home/seen").exists());
}
