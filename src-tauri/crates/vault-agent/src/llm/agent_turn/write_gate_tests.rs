use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use turn_judge::{Asking, Copies, OpenedFolders};

use super::super::ordered_json;
use super::super::protocol::{AgentTurnEventBody, ToolGate, WaitsBecause};
use super::super::provider::AgentTool;
use super::super::rounds::Gate;
use super::super::tool_branches::{GateAnswer, GateQuestion, ServerReply};
use super::{AskedPage, WriteGate};
use crate::llm::folder_side::{Conversation, FolderSide, ToolCall, TurnUndo, WriteToHold};
use model_calls::llm_audit::AuditToolReply;

const VAULT: &str = "/vault";
const PATCH: &str = r#"{"slug":"capabilities/pay","body":"Charges a card."}"#;

/// What the gate did, in order, beside what it told the panel.
#[derive(Clone, Default)]
struct Steps(Arc<Mutex<Vec<String>>>);

impl Steps {
    fn add(&self, step: impl Into<String>) {
        self.0.lock().unwrap().push(step.into());
    }

    fn take(&self) -> Vec<String> {
        std::mem::take(&mut self.0.lock().unwrap())
    }
}

struct Folder {
    steps: Steps,
    copies: Copies,
    undo: Result<(), &'static str>,
}

struct Record(Steps);

impl TurnUndo for Record {
    fn before_write(&mut self) {
        self.0.add("set others apart");
    }

    fn after_write(&mut self) {
        self.0.add("record the write");
    }
}

impl Drop for Record {
    fn drop(&mut self) {
        self.0.add("end the record");
    }
}

impl FolderSide for Folder {
    fn opened_folders(&self, vault_path: &str) -> OpenedFolders {
        OpenedFolders::new(vault_path, None)
    }

    fn copies_of(&self, _: &str, files: &[String]) -> Copies {
        self.steps.add(format!("copied? {}", files.join(" ")));
        self.copies
    }

    fn begin_undo(&self, _: &str, _: &str) -> Result<Box<dyn TurnUndo>, String> {
        self.undo
            .map(|()| Box::new(Record(self.steps.clone())) as Box<dyn TurnUndo>)
            .map_err(str::to_string)
    }

    fn granted_vault(&self, _: &str) -> Result<PathBuf, String> {
        unreachable!("the gate resolves no folder")
    }

    fn is_granted(&self, _: &Path) -> bool {
        unreachable!("the store and the server ask it")
    }

    fn tools(&self) -> Vec<AgentTool> {
        unreachable!("the gate lists no tool")
    }

    fn call(&self, _: &ToolCall<'_>) -> Result<ServerReply, String> {
        unreachable!("the gate calls no tool")
    }

    fn folder_to_connect(&self, _: &str, _: Option<&str>) -> Option<String> {
        unreachable!("the call names its folder before the gate")
    }

    fn hold(&self, _: WriteToHold<'_>) {
        unreachable!("the gate holds no write")
    }

    fn forget_held(&self, _: Conversation<'_>) {
        unreachable!("the gate holds no write")
    }

    fn replies_in(&self, _: &str) -> Vec<AuditToolReply> {
        unreachable!("the gate sends nothing")
    }
}

/// Answers in this order; past the end the turn is stopped.
struct Page {
    answers: RefCell<Vec<Asking>>,
}

impl AskedPage for Page {
    fn expect_answer(&self, _: u32) {}

    fn wait_answer(&self, _: u32, _: Duration) -> Option<Asking> {
        let mut answers = self.answers.borrow_mut();
        (!answers.is_empty()).then(|| answers.remove(0))
    }
}

struct Ran {
    answer: Option<GateAnswer>,
    steps: Vec<String>,
}

/// One turn with one call; `steps` begin after the record opened.
fn run(folder: &Folder, answers: &[Asking], gate: ToolGate, name: &str, args: &str) -> Ran {
    let page = Page {
        answers: RefCell::new(answers.to_vec()),
    };
    let steps = folder.steps.clone();
    let mut tell = |body: AgentTurnEventBody| match body {
        AgentTurnEventBody::UndoOpened { unavailable } => {
            steps.add(format!(
                "undo {}",
                unavailable.as_deref().unwrap_or("ready")
            ));
        }
        AgentTurnEventBody::SettingAsked { .. } => steps.add("ask the setting"),
        AgentTurnEventBody::WriteWaits { because, files, .. } => {
            steps.add(format!("waits {because:?} {files:?}"));
        }
        other => panic!("the gate said {other:?}"),
    };
    let mut writes = WriteGate::new(&page, Duration::ZERO, folder, VAULT, "c1");
    writes.open(&mut tell);
    let args = ordered_json::parse(args).unwrap();
    let question = GateQuestion {
        call_id: "call-1",
        name,
        args: &args,
        gate,
        previews: true,
    };
    let answer = writes.ask(&question, &mut tell);
    writes.landed();
    drop(writes);
    Ran {
        answer,
        steps: folder.steps.take(),
    }
}

fn folder() -> Folder {
    Folder {
        steps: Steps::default(),
        copies: Copies::EveryFile,
        undo: Ok(()),
    }
}

fn write(folder: &Folder, answers: &[Asking]) -> Ran {
    run(folder, answers, ToolGate::Write, "patch_concept", PATCH)
}

const HELD: Option<GateAnswer> = Some(GateAnswer::Write {
    apply: false,
    may_preview: true,
});
const APPLIED: Option<GateAnswer> = Some(GateAnswer::Write {
    apply: true,
    may_preview: true,
});
const PATCHED: &str = r#"Some(["capabilities/pay.md"])"#;

fn waits(because: WaitsBecause) -> String {
    format!("waits {because:?} {PATCHED}")
}

#[test]
fn a_write_goes_once_others_changes_are_set_apart_and_the_setting_is_asked_again() {
    let ran = write(&folder(), &[Asking::ByTheRule, Asking::ByTheRule]);
    assert_eq!(ran.answer, APPLIED);
    assert_eq!(
        ran.steps,
        [
            "undo ready",
            "ask the setting",
            "copied? capabilities/pay.md",
            "set others apart",
            "ask the setting",
            "record the write",
            "end the record",
        ]
    );
}

#[test]
fn ask_before_every_write_holds_the_write_it_was_on_for() {
    let ran = write(&folder(), &[Asking::EveryWrite]);
    assert_eq!(ran.answer, HELD);
    assert_eq!(
        ran.steps,
        [
            "undo ready",
            "ask the setting",
            &waits(WaitsBecause::AskEveryWrite),
            "end the record",
        ]
    );
}

#[test]
fn a_switch_turned_on_while_the_folder_is_read_holds_that_write() {
    let ran = write(&folder(), &[Asking::ByTheRule, Asking::EveryWrite]);
    assert_eq!(ran.answer, HELD);
    assert!(ran.steps.contains(&waits(WaitsBecause::AskEveryWrite)));
    assert!(
        ran.steps.contains(&"record the write".to_string()),
        "the group it opened is closed"
    );
}

#[test]
fn a_setting_that_never_arrives_applies_nothing() {
    for answers in [&[][..], &[Asking::ByTheRule][..]] {
        assert_eq!(write(&folder(), answers).answer, None);
    }
}

#[test]
fn a_turn_without_its_copy_holds_every_write_and_says_why() {
    let no_copy = Folder {
        undo: Err("snapshot-failed: disk full"),
        ..folder()
    };
    let ran = write(&no_copy, &[Asking::ByTheRule]);
    assert_eq!(ran.answer, HELD);
    assert_eq!(
        ran.steps,
        [
            "undo snapshot-failed",
            "ask the setting",
            &waits(WaitsBecause::UndoNotReady),
        ]
    );
}

/// The store answers so for a folder no longer listed too.
#[test]
fn a_write_the_store_does_not_copy_waits() {
    let uncopied = Folder {
        copies: Copies::NotEvery,
        ..folder()
    };
    let ran = write(&uncopied, &[Asking::ByTheRule]);
    assert_eq!(ran.answer, HELD);
    assert!(ran.steps.contains(&waits(WaitsBecause::Policy)));
}

#[test]
fn a_read_goes_only_into_an_opened_folder_and_asks_nobody() {
    for (args, send) in [
        (r#"{"slugs":["capabilities/pay"]}"#, true),
        (r#"{"rootPath":"/vault/notes"}"#, true),
        (r#"{"rootPath":"/elsewhere"}"#, false),
        (r#"{"rootPath":7}"#, false),
    ] {
        let ran = run(&folder(), &[], ToolGate::Read, "get_concepts", args);
        assert_eq!(ran.answer, Some(GateAnswer::Read { send }), "{args}");
    }
}

#[test]
fn a_preview_asks_nobody_and_never_applies() {
    let preview = r#"{"slug":"capabilities/pay","confirm":false}"#;
    let ran = run(&folder(), &[], ToolGate::Write, "patch_concept", preview);
    assert_eq!(ran.answer, HELD);
    assert!(!ran.steps.contains(&"ask the setting".to_string()));
}
