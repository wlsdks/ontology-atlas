//! Calls that wait until they are judged, by the hook as Claude Code runs it.

use std::io::Write as _;
use std::os::unix::net::{UnixListener, UnixStream};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};

use agent_programs::{ClaudeCode, Codex};
use agent_talk::program::ToolCall;
use agent_talk::{
    Answers, Can, Heard, Leave, RightToAnswer, RunsOn, StepState, TurnLimit, WhyHeldBack,
    WhyNoUndo, WrittenBy,
};
use serde_json::json;
use tempfile::TempDir;
use turn_engine::{LineBody, Talk, TalkStanding};

use super::*;
use crate::judging::{
    AnswerKey, CallEnd, CallLetGo, CallToJudge, Goes, Judged, JudgesCalls, KeepsTurns, MayWrite,
    OfATurn, Parted,
};
use crate::sending::{HeldFrom, OwnMessage};
use crate::talk::hook::SOCKET;
use crate::talk::steps::{Begins, Offers};
use crate::work_folder::WorkFolder;

mod keys;

const PATIENCE: Duration = Duration::from_secs(20);
const BEFORE_A_CALL: &str = "PreToolUse";

/// Holds back what the limit says, by the name of the tool alone.
#[derive(Default)]
struct ByName {
    kept: Arc<Mutex<Vec<String>>>,
    begins_after: Duration,
    judges_after: Duration,
    before_takes: Duration,
    looks_at_a_key: LooksAtAKey,
    never_says_no: bool,
    refuses_all: bool,
    undo: Undo,
    /// What it hears beside the calls, and each call in between.
    heard: Arc<Mutex<Vec<String>>>,
}

#[derive(Clone)]
enum LooksAtAKey {
    /// As long as the next of these says, or not at all.
    For(Arc<Mutex<Vec<Duration>>>),
    /// Only once the program has the key.
    TooLate,
}

impl Default for LooksAtAKey {
    fn default() -> Self {
        Self::For(Arc::default())
    }
}

#[derive(Default, Clone, Copy, PartialEq, Eq)]
enum Undo {
    #[default]
    IsKept,
    CannotBeKept,
}

impl JudgesCalls for ByName {
    fn judge(&self, call: &CallToJudge<'_>, limit: TurnLimit) -> Judged {
        thread::sleep(self.judges_after);
        self.hears(format!("judges {}", call.id));
        assert_ne!(call.tool, "Faults", "planted");
        let writes = call.tool == "Write";
        let note = WriteNote {
            place: "a.md".into(),
            code: "no-quote".into(),
            detail: String::new(),
        };
        Judged {
            goes: match limit {
                TurnLimit::ReadsOnly if writes => Goes::No(WhyHeldBack::ReadsOnly),
                TurnLimit::AsksEachWrite if writes => Goes::OnlyAsked,
                _ if call.input.contains_key("persons words") => Goes::No(WhyHeldBack::NotOfAtlas),
                _ if call.server_from == Some("dynamic") => Goes::Unasked,
                _ => Goes::AsTheProgramFinds,
            },
            notes: if call.input.contains_key("odd") {
                vec![note]
            } else {
                vec![]
            },
            may_write: if writes {
                MayWrite::WhatACommandChanges
            } else {
                MayWrite::Nothing
            },
        }
    }

    fn may_hold_back(&self) -> bool {
        !self.never_says_no
    }

    fn refuses_all(&self) -> Option<WhyHeldBack> {
        let why = WhyHeldBack::FolderLeftTheList;
        self.refuses_all.then_some(why)
    }

    fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>> {
        Some(Box::new(Kept {
            did: Arc::clone(&self.kept),
            begins_after: self.begins_after,
            before_takes: self.before_takes,
            looks_at_a_key: self.looks_at_a_key.clone(),
            undo: self.undo,
        }))
    }

    fn hears_of_a_turn(&self, what: OfATurn) {
        self.hears(format!("{what:?}"));
    }

    fn is_let_go(&self, call: &CallLetGo) {
        self.hears(format!("lets go {} {}", call.id, call.tool));
    }
}

impl ByName {
    fn hears(&self, what: String) {
        self.heard.lock().unwrap().push(what);
    }
}

struct Kept {
    did: Arc<Mutex<Vec<String>>>,
    begins_after: Duration,
    before_takes: Duration,
    looks_at_a_key: LooksAtAKey,
    undo: Undo,
}

impl Kept {
    fn did(&self, what: String) {
        self.did.lock().unwrap().push(what);
    }
}

impl KeepsTurns for Kept {
    fn begin(
        &mut self,
        still_running: &[String],
        left_running: RunsOn,
    ) -> Result<String, WhyNoUndo> {
        thread::sleep(self.begins_after);
        let begin = match left_running {
            RunsOn::Nothing => "begin",
            RunsOn::MayBe => "begin beside a program",
        };
        let begins = [&[begin.to_owned()], still_running].concat();
        self.did(begins.join(" "));
        match self.undo {
            Undo::IsKept => Ok("u1".into()),
            Undo::CannotBeKept => Err(WhyNoUndo::OtherConversation),
        }
    }

    fn before_a_write(&mut self, call: &str, _: &MayWrite) {
        thread::sleep(self.before_takes);
        self.did(format!("before {call}"));
    }

    fn went_meanwhile(&mut self, call: &str) {
        self.did(format!("went meanwhile {call}"));
    }

    fn may_have_written(&mut self, call: &str, _: &MayWrite) {
        self.did(format!("may have written {call}"));
    }

    fn asks(&mut self, call: Option<&str>) {
        self.did(format!("asks {}", call.unwrap_or("about one")));
    }

    fn goes_on(&mut self, call: &str) {
        self.did(format!("{call} waits and goes on"));
    }

    fn may_go_on(&mut self, calls: &[&str], _: AnswerKey) -> Parted {
        let LooksAtAKey::For(looks) = &self.looks_at_a_key else {
            return Parted::NotYet;
        };
        let took = looks.lock().unwrap().pop();
        thread::sleep(took.unwrap_or_default());
        self.did(format!("{} may go on", calls.concat()));
        Parted::InTime
    }

    fn may_have_gone_on(&mut self, calls: &[&str], _: AnswerKey) {
        self.did(format!("{} may have gone on", calls.concat()));
    }

    fn may_have_gone_unseen(&mut self, calls: &[&str]) {
        self.did(format!("{} may have gone unseen", calls.concat()));
    }

    fn never_ran(&mut self, call: &str) {
        self.did(format!("never ran {call}"));
    }

    fn ended(&mut self, call: &ToolCall, how: CallEnd) {
        let how = match how {
            CallEnd::Done => "ended",
            CallEnd::FailedOrStopped => "failed",
        };
        self.did(format!("{how} {}", call.id));
    }

    fn ended_unheard(&mut self) {
        self.did("ended unheard".into());
    }

    fn end(&mut self) {
        self.did("end".into());
    }
}

struct Scene {
    folder: TempDir,
    _hooks: HookDesk,
    door: Option<HookDoor>,
    talk: Arc<Mutex<Talk>>,
    kept: Arc<Mutex<Vec<String>>>,
}

struct One(Arc<Mutex<Talk>>);

impl HearsTalk for One {
    fn opened(&self, _: &str) {}

    fn hear(&self, _: &str, heard: Vec<Heard>, now: Instant) -> Option<Instant> {
        let mut talk = self.0.lock().unwrap();
        for one in heard {
            talk.hear(one, now);
        }
        talk.waits_until()
    }

    fn forgotten(&self, _: &str) {}
}

fn until(what: &str, mut is_so: impl FnMut() -> bool) {
    let limit = Instant::now() + PATIENCE;
    while !is_so() {
        assert!(Instant::now() < limit, "{what}");
        thread::sleep(Duration::from_millis(2));
    }
}

impl Scene {
    fn new(judge: ByName) -> Self {
        Self::held_to(TurnLimit::Follows, judge)
    }

    fn held_to(limit_of_talk: TurnLimit, judge: ByName) -> Self {
        Self::started_with(None, limit_of_talk, judge)
    }

    fn started_with(
        first: Option<(&str, WrittenBy)>,
        limit_of_talk: TurnLimit,
        judge: ByName,
    ) -> Self {
        let talk = Arc::new(Mutex::new(Talk::new(Can {
            answers: Answers::HereOrElsewhere,
        })));
        let (folder, hooks) = (tempfile::tempdir().unwrap(), HookDesk::new().unwrap());
        let kept = Arc::clone(&judge.kept);
        let of = OfWhat {
            program: &ClaudeCode,
            terminal: "one".into(),
            work: WorkFolder::of(Path::new("/work")),
            atlas_server: None,
            first_message: first.map(|(text, _)| text.to_owned()),
            first_written_by: first.map(|(_, by)| by),
            begins: Some(Begins::Anew),
            offers: Offers::ArePassedOn,
            limit_of_talk,
            called_with: None,
            judge: Some(Arc::new(judge)),
            before: crate::talk::HeardBefore::Nothing,
        };
        let one = Arc::new(One(Arc::clone(&talk)));
        let door = Some(
            hooks
                .open(folder.path(), &Reporter::here(), of, one)
                .unwrap(),
        );
        Self {
            folder,
            _hooks: hooks,
            door,
            talk,
            kept,
        }
    }

    fn door(&self) -> &HookDoor {
        self.door.as_ref().unwrap()
    }

    fn starts(&self, report: &Value) -> Child {
        starts(self.folder.path(), report)
    }

    fn tells(&self, report: &Value) -> Option<Value> {
        said(self.starts(report))
    }

    fn prompt(&self, text: &str) {
        let report = json!({ "hook_event_name": "UserPromptSubmit", "prompt": text });
        assert_eq!(self.tells(&report), None);
    }

    fn stops(&self) {
        let report = json!({ "hook_event_name": "Stop", "background_tasks": [] });
        assert_eq!(self.tells(&report), None);
    }

    /// What Claude Code would do by the hook alone: a word of `permissionDecision`, or nothing.
    fn call(&self, id: &str, tool: &str) -> Option<String> {
        decision(self.tells(&call(id, tool)).as_ref())
    }

    fn message(&self, text: &str, limit: TurnLimit) -> OwnMessage {
        let message = OwnMessage::new(Uuid::new_v4(), text)
            .unwrap()
            .held_to(limit);
        let mut door = locked(&self.door().door);
        door.limits.give(&message);
        door.mark_limits(self.folder.path()).unwrap();
        message
    }

    fn did(&self) -> Vec<String> {
        self.kept.lock().unwrap().clone()
    }

    fn step(&self, id: &str) -> Option<(StepState, Option<WhyHeldBack>, usize)> {
        let talk = self.talk.lock().unwrap();
        let line = talk
            .view()
            .lines
            .iter()
            .find(|line| line.id.as_str() == id)?;
        match &line.body {
            LineBody::Step {
                state,
                held_back,
                notes,
                ..
            } => Some((*state, held_back.clone(), notes.len())),
            _ => None,
        }
    }

    fn undo(&self) -> Option<TurnUndo> {
        let talk = self.talk.lock().unwrap();
        talk.view().turns.last()?.undo.clone()
    }
}

fn starts(folder: &Path, report: &Value) -> Child {
    let event = report["hook_event_name"].as_str().unwrap();
    starts_with(folder, event, report.to_string().as_bytes())
}

fn starts_with(folder: &Path, event: &str, report: &[u8]) -> Child {
    let hook =
        hooks(&ClaudeCode, &Reporter::here(), folder, IsJudged::Yes).unwrap()[event][0]["hooks"][0]
            .take();
    let arguments = hook["args"].as_array().unwrap().iter();
    let mut started = Command::new(hook["command"].as_str().unwrap())
        .args(arguments.map(|one| one.as_str().unwrap()))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = started.stdin.take().unwrap();
    input.write_all(report).unwrap();
    started
}

fn said(hook: Child) -> Option<Value> {
    let done = hook.wait_with_output().unwrap();
    assert!(done.status.success());
    (!done.stdout.is_empty()).then(|| serde_json::from_slice(&done.stdout).unwrap())
}

fn call(id: &str, tool: &str) -> Value {
    json!({
        "hook_event_name": BEFORE_A_CALL, "tool_use_id": id, "tool_name": tool,
        "tool_input": { "file_path": "/work/a" }, "permission_mode": "bypassPermissions",
    })
}

fn decision(said: Option<&Value>) -> Option<String> {
    let told = &said?["hookSpecificOutput"];
    assert_eq!(told["hookEventName"], BEFORE_A_CALL);
    Some(told["permissionDecision"].as_str()?.to_owned())
}

#[test]
fn a_call_of_a_message_nobody_limits_is_left_to_claude_code() {
    let scene = Scene::new(ByName::default());
    scene.prompt("write");
    assert_eq!(scene.call("a", "Write"), None);
    let mut of_atlas = call("b", "mcp__atlas__add");
    of_atlas["mcp_server"] = json!({ "name": "atlas", "source": "dynamic" });
    assert_eq!(
        decision(scene.tells(&of_atlas).as_ref()).as_deref(),
        Some("allow")
    );
    assert!(!scene.folder.path().join("limit").exists());
}

#[test]
fn a_message_that_only_reads_writes_nothing_and_the_person_is_told() {
    let scene = Scene::new(ByName::default());
    scene.message("look", TurnLimit::ReadsOnly);
    scene.prompt("look");
    assert_eq!(scene.call("a", "Write").as_deref(), Some("deny"));
    let held_back = Some((StepState::Refused, Some(WhyHeldBack::ReadsOnly), 0));
    until("held back", || scene.step("a") == held_back);
    assert_eq!(scene.call("b", "Read"), None);
    assert!(!scene.did().iter().any(|did| did == "before a"));
    scene.stops();
    scene.prompt("now write");
    assert_eq!(scene.call("c", "Write"), None);
}

#[test]
fn a_talk_that_is_held_in_the_middle_asks_from_the_next_call_on() {
    let scene = Scene::new(ByName::default());
    scene.prompt("write");
    assert_eq!(scene.call("a", "Write"), None);
    assert_eq!(
        scene.door().hold(TurnLimit::AsksEachWrite),
        Some(HeldFrom::Now)
    );
    assert_eq!(scene.call("b", "Write").as_deref(), Some("ask"));
    scene.stops();
    scene.prompt("write more");
    assert_eq!(scene.call("c", "Write").as_deref(), Some("ask"));
    assert_eq!(scene.door().hold(TurnLimit::Follows), Some(HeldFrom::Now));
    assert_eq!(scene.call("d", "Write"), None);
}

#[test]
fn a_limited_call_is_refused_where_nobody_judges_it_in_time() {
    let folder = tempfile::tempdir().unwrap();
    let _silent = UnixListener::bind(folder.path().join(SOCKET)).unwrap();
    let alone = |folder: &Path| decision(said(starts(folder, &call("a", "Write"))).as_ref());
    assert_eq!(alone(folder.path()), None);
    fs::write(folder.path().join("limit"), "").unwrap();
    assert_eq!(alone(folder.path()).as_deref(), Some("deny"));
    let no_socket = tempfile::tempdir().unwrap();
    assert_eq!(alone(no_socket.path()), None);
    fs::write(no_socket.path().join("limit"), "").unwrap();
    assert_eq!(alone(no_socket.path()).as_deref(), Some("deny"));
    // Nothing can be told of a folder that is gone.
    assert_eq!(alone(Path::new("/nowhere at all")).as_deref(), Some("deny"));
}

#[test]
fn a_call_that_codex_asks_nobody_about_goes_where_atlas_answers() {
    let scene = Scene::new(ByName::default());
    scene.prompt("write");
    let hooks = hooks(
        &Codex,
        &Reporter::here(),
        scene.folder.path(),
        IsJudged::Yes,
    )
    .unwrap();
    let command = hooks[BEFORE_A_CALL][0]["hooks"][0]["command"].as_str();
    let mut hook = Command::new("/bin/sh")
        .args(["-c", command.unwrap()])
        .env("ATLAS_RUN_FOLDER", scene.folder.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut long = call("a", "Write");
    long["tool_input"]["content"] = json!("x".repeat(200_000));
    let mut input = hook.stdin.take().unwrap();
    input.write_all(long.to_string().as_bytes()).unwrap();
    drop(input);
    assert_eq!(said(hook), None);
    until("heard", || scene.step("a").is_some());
}

#[test]
fn the_hook_of_a_call_blocks_where_it_fails_and_no_other_does() {
    for program in [&ClaudeCode as &dyn TalkProgram, &Codex] {
        let hooks = hooks(program, &Reporter::here(), Path::new("/run"), IsJudged::Yes).unwrap();
        for (event, entry) in &hooks {
            let blocks = entry[0]["hooks"][0]["onFailure"] == "block";
            assert_eq!(blocks, event == BEFORE_A_CALL, "{event}");
        }
    }
}

#[test]
fn a_judge_that_faults_holds_a_limited_call_back_and_no_other() {
    let scene = Scene::held_to(TurnLimit::ReadsOnly, ByName::default());
    scene.prompt("look");
    assert_eq!(scene.call("a", "Faults").as_deref(), Some("deny"));
    let not_judged = Some((StepState::Refused, Some(WhyHeldBack::NotJudged), 0));
    until("not judged", || scene.step("a") == not_judged);
    let follows = Scene::new(ByName::default());
    follows.prompt("write");
    assert_eq!(follows.call("a", "Faults"), None);
    assert_eq!(follows.call("b", "Write"), None, "the next one is judged");
}

#[test]
fn what_does_not_fit_is_told_and_goes_on() {
    let scene = Scene::new(ByName::default());
    scene.prompt("write");
    let mut odd = call("a", "Write");
    odd["tool_input"]["odd"] = json!(true);
    assert_eq!(decision(scene.tells(&odd).as_ref()), None);
    until("told", || {
        scene.step("a") == Some((StepState::Runs, None, 1))
    });
}

#[test]
fn a_copy_stands_before_the_first_write_and_the_turn_can_be_undone() {
    let judge = ByName {
        begins_after: Duration::from_millis(300),
        ..ByName::default()
    };
    let scene = Scene::new(judge);
    scene.prompt("write");
    assert_eq!(scene.call("a", "Write"), None);
    assert_eq!(scene.did(), ["begin", "before a"]);
    let turn = "u1".to_owned();
    until("told", || {
        scene.undo() == Some(TurnUndo::Ready { turn: turn.clone() })
    });
    let mut ended = call("a", "Write");
    ended["hook_event_name"] = json!("PostToolUse");
    scene.tells(&ended);
    scene.stops();
    until("ended", || {
        scene.did() == ["begin", "before a", "ended a", "end"]
    });
}

#[test]
fn an_end_is_told_of_as_unheard_unless_its_call_was_told_to_write_nothing() {
    let scene = Scene::new(ByName::default());
    scene.prompt("write");
    scene.call("a", "Write");
    scene.call("reads", "Read");
    for (id, tool) in [("reads", "Read"), ("a", "Write"), ("never told of", "Bash")] {
        let mut ended = call(id, tool);
        ended["hook_event_name"] = json!("PostToolUse");
        scene.tells(&ended);
    }
    until("ended", || {
        scene.did() == ["begin", "before a", "ended a", "ended unheard"]
    });
}

#[test]
fn a_copy_that_takes_too_long_is_no_undo_and_the_agent_goes_on() {
    let judge = ByName {
        begins_after: Duration::from_millis(3_500),
        ..ByName::default()
    };
    let scene = Scene::new(judge);
    scene.prompt("write");
    let since = Instant::now();
    assert_eq!(scene.call("a", "Write"), None);
    assert_eq!(scene.call("b", "Write"), None);
    assert!(
        since.elapsed() < Duration::from_millis(3_400),
        "each waits anew"
    );
    let why = WhyNoUndo::TooSlow;
    until("told", || scene.undo() == Some(TurnUndo::NotReady { why }));
    until("dropped", || scene.did() == ["begin", "end"]);
    assert_eq!(scene.undo(), Some(TurnUndo::NotReady { why }));
}

#[test]
fn a_folder_another_conversation_changes_says_so_and_writes_go_on() {
    let judge = ByName {
        undo: Undo::CannotBeKept,
        ..ByName::default()
    };
    let scene = Scene::new(judge);
    scene.prompt("write");
    assert_eq!(scene.call("a", "Write"), None);
    let why = WhyNoUndo::OtherConversation;
    until("told", || scene.undo() == Some(TurnUndo::NotReady { why }));
    assert_eq!(scene.did(), ["begin"]);
}

#[test]
fn what_a_helper_writes_after_its_turn_is_kept_and_nothing_stays_open() {
    let scene = Scene::new(ByName::default());
    scene.prompt("write");
    let of_a_helper = |id: &str, event: &str| {
        let mut report = call(id, "Write");
        report["hook_event_name"] = json!(event);
        report["agent_id"] = json!("h");
        scene.tells(&report);
    };
    of_a_helper("a", BEFORE_A_CALL);
    let stop = json!({ "hook_event_name": "Stop", "background_tasks": [{ "id": "h" }] });
    scene.tells(&stop);
    assert_eq!(scene.did(), ["begin", "before a"], "it writes still");
    of_a_helper("a", "PostToolUse");
    until("ended", || {
        scene.did().ends_with(&["ended a".into(), "end".into()])
    });
    of_a_helper("b", BEFORE_A_CALL);
    of_a_helper("b", "PostToolUse");
    let later = ["begin beside a program", "before b", "ended b", "end"].map(str::to_owned);
    until("a later one", || scene.did().ends_with(&later));
}

#[test]
fn what_is_open_is_ended_with_the_terminal() {
    let mut scene = Scene::new(ByName::default());
    scene.prompt("write");
    until("begun", || scene.did() == ["begin"]);
    scene.door = None;
    until("ended", || scene.did() == ["begin", "end"]);
}

#[test]
fn many_calls_at_once_are_each_judged_under_one_limit() {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let judge = ByName {
        judges_after: Duration::from_millis(50),
        ..ByName::default()
    };
    let scene = Scene::held_to(TurnLimit::ReadsOnly, judge);
    scene.prompt("look");
    let hooks: Vec<_> = (0..12)
        .map(|_| {
            let id = NEXT.fetch_add(1, Ordering::Relaxed).to_string();
            scene.starts(&call(&id, "Write"))
        })
        .collect();
    for hook in hooks {
        assert_eq!(decision(said(hook).as_ref()).as_deref(), Some("deny"));
    }
}

impl Scene {
    fn codes(&self, id: &str) -> Vec<String> {
        let talk = self.talk.lock().unwrap();
        let mut lines = talk.view().lines.iter();
        let step = lines.find(|line| line.id.as_str() == id);
        match step.map(|line| &line.body) {
            Some(LineBody::Step { notes, .. }) => {
                notes.iter().map(|one| one.code.clone()).collect()
            }
            _ => Vec::new(),
        }
    }
}

#[test]
fn a_call_that_claude_code_denied_by_itself_never_ran_and_says_why() {
    let scene = Scene::new(ByName::default());
    scene.prompt("write");
    scene.call("a", "Write");
    let mut denied = call("a", "Write");
    denied["hook_event_name"] = json!("PermissionDenied");
    denied["reason"] = json!("[Destructive or Unwanted Actions]");
    assert_eq!(scene.tells(&denied), None);
    until("told", || scene.did().last().unwrap() == "never ran a");
    until("drawn", || {
        scene.step("a") == Some((StepState::Failed, None, 0))
    });
}

/// What it was given holds half of a letter of two halves, which no text can.
fn unreadable(id: &str) -> Vec<u8> {
    let report = call(id, "Write").to_string();
    report.replace("/work/a", "/work/\\ud83d").into_bytes()
}

fn too_long(id: &str) -> Vec<u8> {
    let mut report = call(id, "Write");
    report["tool_input"]["content"] = json!("a".repeat(coming::LONGEST_REPORT));
    report.to_string().into_bytes()
}

#[test]
fn a_report_is_too_long_by_its_size_however_it_is_read() {
    for more in [0, 1] {
        for at_once in [2_048, 2 * coming::LONGEST_REPORT] {
            let (mut hook, connection) = UnixStream::pair().unwrap();
            connection.set_nonblocking(true).unwrap();
            let mut coming = coming::Coming::new(&ClaudeCode, connection);
            let writes = thread::spawn(move || {
                let report = "a".repeat(coming::LONGEST_REPORT - 1 + more);
                write!(hook, "judges 1.000000\n{report}\0").unwrap();
                hook
            });
            let mut reading = coming::Reading {
                room: vec![0; at_once],
                held: 0,
            };
            let what = loop {
                match coming.read_on(&mut reading) {
                    coming::Progress::More => thread::yield_now(),
                    coming::Progress::Whole(what) => break what,
                }
            };
            drop(writes.join().unwrap());
            let is_seen = matches!(what, coming::Come::Report(_));
            assert_eq!(is_seen, more == 0, "{more} over, {at_once} at once");
        }
    }
}

#[test]
fn a_call_whose_report_cannot_be_read_asks_and_says_that_nobody_looked() {
    for report in [unreadable, too_long] {
        let scene = Scene::new(ByName::default());
        scene.prompt("write");
        let asked = said(starts_with(
            scene.folder.path(),
            BEFORE_A_CALL,
            &report("a"),
        ));
        assert_eq!(decision(asked.as_ref()).as_deref(), Some("ask"));
        until("said", || scene.codes("a") == ["not-seen-by-the-guard"]);
        assert_eq!(scene.did(), ["begin", "before a"]);
        assert_eq!(scene.door().hold(TurnLimit::ReadsOnly), Some(HeldFrom::Now));
        let asked = said(starts_with(
            scene.folder.path(),
            BEFORE_A_CALL,
            &report("b"),
        ));
        assert_eq!(decision(asked.as_ref()).as_deref(), Some("deny"));
        let not_judged = Some(WhyHeldBack::NotJudged);
        until("held back", || {
            scene.step("b") == Some((StepState::Refused, not_judged.clone(), 1))
        });
        assert_eq!(scene.call("c", "Read"), None, "the next one is judged");
    }
}

#[test]
fn where_every_call_is_refused_one_that_cannot_be_read_is_too() {
    let scene = Scene::new(ByName {
        refuses_all: true,
        ..ByName::default()
    });
    scene.prompt("write");
    let asked = said(starts_with(
        scene.folder.path(),
        BEFORE_A_CALL,
        &unreadable("a"),
    ));
    assert_eq!(decision(asked.as_ref()).as_deref(), Some("deny"));
}

#[test]
fn where_the_judge_never_says_no_a_call_that_cannot_be_read_goes_unasked_and_is_kept() {
    let scene = Scene::new(ByName {
        never_says_no: true,
        ..ByName::default()
    });
    scene.prompt("write");
    let report = unreadable("a");
    assert_eq!(
        said(starts_with(scene.folder.path(), BEFORE_A_CALL, &report)),
        None
    );
    assert_eq!(scene.did(), ["begin", "before a"]);
    assert!(scene.codes("a").is_empty());
}

#[test]
fn a_call_that_went_before_its_files_were_looked_at_is_told_as_one() {
    let scene = Scene::new(ByName {
        never_says_no: true,
        before_takes: Duration::from_millis(3_500),
        ..ByName::default()
    });
    scene.prompt("write");
    assert_eq!(scene.call("a", "Write"), None);
    until("told", || {
        scene.did() == ["begin", "before a", "went meanwhile a"]
    });
}

#[test]
fn a_question_that_cannot_be_read_is_told_as_one_of_the_terminal() {
    for report in [unreadable, too_long] {
        let scene = Scene::new(ByName::default());
        scene.prompt("write");
        scene.call("a", "Write");
        let asks = String::from_utf8(report("a")).unwrap();
        let asks = asks.replace(BEFORE_A_CALL, "PermissionRequest");
        let hook = starts_with(scene.folder.path(), "PermissionRequest", asks.as_bytes());
        assert_eq!(said(hook), None);
        until("told", || {
            scene.talk.lock().unwrap().view().stands == TalkStanding::AsksElsewhere
        });
        let did = scene.did();
        assert_eq!(
            did,
            ["begin", "before a", "asks about one"],
            "it is no call to judge"
        );
    }
}

/// A hook that gives up on Atlas before it is answered, while the socket still holds what comes.
fn gives_up(folder: &Path, report: &Value) -> UnixStream {
    let mut hook = UnixStream::connect(folder.join(SOCKET)).unwrap();
    let now = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap();
    write!(
        hook,
        "judges {}.{:06}\n{report}\0",
        now.as_secs(),
        now.subsec_micros()
    )
    .unwrap();
    hook
}

#[test]
fn a_call_whose_hook_had_given_up_may_have_gone_without_it_and_nobody_says_more() {
    let judge = || ByName {
        judges_after: Duration::from_millis(50),
        ..ByName::default()
    };
    let scene = Scene::new(judge());
    scene.prompt("write");
    let mut guarded = call("a", "Write");
    guarded["tool_input"]["persons words"] = json!(true);
    let hook = gives_up(scene.folder.path(), &guarded);
    until("said", || {
        scene.codes("a") == ["answer-may-not-have-arrived"]
    });
    assert_eq!(scene.step("a"), Some((StepState::Runs, None, 1)));
    assert_eq!(
        scene.did().last().unwrap(),
        "may have written a",
        "what it writes is kept"
    );
    drop(hook);
    drop(gives_up(scene.folder.path(), &{
        guarded["tool_use_id"] = json!("b");
        guarded.clone()
    }));
    until("said", || {
        scene.codes("b") == ["answer-may-not-have-arrived"]
    });
    let mut cut_off = gives_up(scene.folder.path(), &{
        guarded["tool_use_id"] = json!("c");
        guarded
    });
    assert_ne!(cut_off.read(&mut [0; 4096]).unwrap(), 0, "it was answered");
    drop(cut_off);
    until("said", || {
        scene.codes("c") == ["answer-may-not-have-arrived"]
    });
    let limited = Scene::held_to(TurnLimit::ReadsOnly, judge());
    limited.prompt("look");
    drop(gives_up(limited.folder.path(), &call("a", "Read")));
    until("said", || {
        limited.codes("a") == ["answer-may-not-have-arrived"]
    });
    assert_eq!(limited.step("a"), Some((StepState::Runs, None, 1)));
}

#[test]
fn hooks_that_are_silent_keep_no_other_call_waiting() {
    let scene = Scene::held_to(TurnLimit::ReadsOnly, ByName::default());
    scene.prompt("look");
    let silent: Vec<_> = (0..4)
        .map(|id| gives_up(scene.folder.path(), &call(&format!("silent {id}"), "Write")))
        .collect();
    let since = Instant::now();
    assert_eq!(scene.call("a", "Write").as_deref(), Some("deny"));
    assert!(since.elapsed() < Duration::from_secs(2));
    until("held back", || {
        scene.step("a") == Some((StepState::Refused, Some(WhyHeldBack::ReadsOnly), 0))
    });
    drop(silent);
    until("said", || {
        scene.codes("silent 3") == ["answer-may-not-have-arrived"]
    });
}

#[test]
fn a_call_that_ended_was_not_held_back() {
    let scene = Scene::held_to(TurnLimit::ReadsOnly, ByName::default());
    scene.prompt("look");
    scene.call("a", "Write");
    let held_back = Some((StepState::Refused, Some(WhyHeldBack::ReadsOnly), 0));
    until("held back", || scene.step("a") == held_back);
    let mut ended = call("a", "Write");
    ended["hook_event_name"] = json!("PostToolUse");
    scene.tells(&ended);
    until("it ran", || {
        scene.step("a") == Some((StepState::Done, None, 0))
    });
    assert_eq!(
        scene.did()[1..],
        ["may have written a", "never ran a", "ended unheard"]
    );
}

#[test]
fn a_call_of_a_helper_goes_on_into_the_next_turn_unless_nothing_was_left_running() {
    for (tasks, begins) in [
        (json!([{ "id": "h" }]), "begin beside a program h"),
        (json!([]), "begin"),
    ] {
        let scene = Scene::new(ByName::default());
        scene.prompt("write");
        let mut of_a_helper = call("h", "Write");
        of_a_helper["agent_id"] = json!("h");
        scene.tells(&of_a_helper);
        scene.call("of the talk", "Write");
        scene.tells(&json!({ "hook_event_name": "Stop", "background_tasks": tasks }));
        scene.prompt("and more");
        until("the next turn", || {
            scene.did().ends_with(&["end".into(), begins.into()])
        });
    }
}

/// Of an agent that was started with `write`, which a person wrote.
fn heard_by(judge: ByName, limit: TurnLimit) -> (Scene, Arc<Mutex<Vec<String>>>) {
    let heard = Arc::clone(&judge.heard);
    let scene = Scene::started_with(Some(("write", WrittenBy::Person)), limit, judge);
    (scene, heard)
}

fn heard(all: &Mutex<Vec<String>>) -> Vec<String> {
    std::mem::take(&mut *all.lock().unwrap())
}

/// A hook that only reports ends before the desk has read what it said.
fn hears(told: &Mutex<Vec<String>>, what: &[&str]) {
    until("what is told of the turn", || {
        told.lock().unwrap().len() >= what.len()
    });
    assert_eq!(heard(told), what);
}

#[test]
fn a_turn_opens_with_its_message_and_before_its_first_call_and_is_over_as_the_agent_rests() {
    let (scene, told) = heard_by(ByName::default(), TurnLimit::Follows);
    scene.prompt("write");
    scene.call("a", "Read");
    scene.stops();
    let began = "Begins { by: Person, limit: Follows }";
    hears(&told, &[began, "judges a", "IsOver"]);
    scene.prompt("typed in the terminal");
    scene.call("b", "Read");
    scene.stops();
    assert_eq!(heard(&told), ["judges b"], "no turn of Atlas's");
    let message = |by, limit| {
        let message = OwnMessage::new(Uuid::new_v4(), "look").unwrap();
        let message = message.held_to(limit).written_by(by);
        let mut door = locked(&scene.door().door);
        door.limits.give(&message);
        door.mark_limits(scene.folder.path()).unwrap();
        drop(door);
        scene.prompt("look");
    };
    message(Some(WrittenBy::App), TurnLimit::ReadsOnly);
    let report = json!({ "hook_event_name": "Interrupt" });
    assert_eq!(scene.tells(&report), None);
    let began = "Begins { by: App, limit: ReadsOnly }";
    hears(&told, &[began, "IsOver"]);
    message(None, TurnLimit::Follows);
    scene.call("c", "Read");
    assert_eq!(heard(&told), ["judges c"], "it is kept from the judge");
}

#[test]
fn the_turn_of_an_agent_that_ends_is_over_and_none_begins_after() {
    let (mut scene, told) = heard_by(ByName::default(), TurnLimit::Follows);
    scene.prompt("write");
    hears(&told, &["Begins { by: Person, limit: Follows }"]);
    scene.door().agent_left(Some(0));
    scene.door = None;
    assert_eq!(heard(&told), ["TheRunEnded"]);
}

#[test]
fn an_open_turn_is_held_to_more_at_once_and_never_to_less() {
    let (scene, told) = heard_by(ByName::default(), TurnLimit::Follows);
    scene.prompt("write");
    hears(&told, &["Begins { by: Person, limit: Follows }"]);
    scene.door().hold(TurnLimit::AsksEachWrite);
    scene.door().hold(TurnLimit::Follows);
    scene.door().hold(TurnLimit::ReadsOnly);
    let more = ["IsHeldTo(AsksEachWrite)", "IsHeldTo(ReadsOnly)"];
    assert_eq!(heard(&told), more);
}

fn asks(of: &str) -> Value {
    let mut asks = press("a", of);
    asks["hook_event_name"] = json!("PermissionRequest");
    asks
}

fn press(id: &str, of: &str) -> Value {
    let mut press = call(id, "mcp__hand__press");
    press["mcp_server"] = json!({ "name": "hand", "source": "dynamic" });
    press["tool_input"] = json!({ "file_path": of });
    press
}

/// The question that stands, once it does.
fn asked(scene: &Scene) -> ItemKey {
    let ask = || {
        locked(&scene.door().door)
            .waiting
            .first()
            .map(|one| one.id.clone())
    };
    until("a question", || ask().is_some());
    ask().unwrap()
}

#[test]
fn the_judge_knows_of_a_call_that_the_person_lets_go_before_the_agent_does() {
    let (scene, told) = heard_by(ByName::default(), TurnLimit::Follows);
    scene.prompt("write");
    scene.tells(&press("a", "/work/a"));
    until("its step", || scene.step("a").is_some());
    heard(&told);

    let hook = scene.starts(&asks("/work/a"));
    let right = RightToAnswer::of(asked(&scene));
    let reason = String::new();
    scene.door().answer(Order::<()>::Refuse { right, reason });
    assert!(said(hook).is_some());
    assert!(heard(&told).is_empty(), "what is refused is not let go");

    scene.tells(&press("b", "/work/b"));
    until("its step", || scene.step("b").is_some());
    heard(&told);
    let hook = scene.starts(&asks("/work/b"));
    let right = RightToAnswer::of(asked(&scene));
    let leave = Leave::Once;
    let order = Order::LetGo {
        right,
        leave,
        noted: (),
    };
    assert_eq!(scene.door().answer(order), Arrived::Sent);
    assert_eq!(heard(&told), ["lets go b mcp__hand__press"]);
    assert!(said(hook).is_some());

    let hook = scene.starts(&asks("/work/of another call"));
    let right = RightToAnswer::of(asked(&scene));
    let order = Order::LetGo {
        right,
        leave: Leave::Once,
        noted: (),
    };
    assert_eq!(scene.door().answer(order), Arrived::Sent);
    assert!(heard(&told).is_empty(), "nobody knows of which call it is");
    said(hook);
}

/// The question about `call`, whose id only the call itself has.
fn asks_about(call: &Value) -> Value {
    let mut asks = call.clone();
    asks["hook_event_name"] = json!("PermissionRequest");
    asks.as_object_mut().unwrap().remove("tool_use_id");
    asks
}

/// `end` is what becomes of the question.
fn asked_about_a_write(end: impl FnOnce(&Scene, Child)) -> Vec<String> {
    asked_where_a_key(LooksAtAKey::default(), |scene, hook| {
        end(scene, hook);
        until("told", || scene.did().len() == 4);
    })
}

fn asked_where_a_key(looks_at_a_key: LooksAtAKey, end: impl FnOnce(&Scene, Child)) -> Vec<String> {
    let scene = Scene::new(ByName {
        never_says_no: true,
        looks_at_a_key,
        ..ByName::default()
    });
    scene.prompt("write");
    let write = call("a", "Write");
    scene.tells(&write);
    until("its step", || scene.step("a").is_some());
    let hook = scene.starts(&asks_about(&write));
    asked(&scene);
    until("asked", || scene.did().len() == 3);
    end(&scene, hook);
    let did = scene.did();
    assert_eq!(did[..3], ["begin", "before a", "asks a"]);
    did
}

#[test]
fn whoever_keeps_the_turn_hears_what_became_of_a_question_before_the_agent_does() {
    let did = asked_about_a_write(|scene, hook| {
        let right = RightToAnswer::of(asked(scene));
        let leave = Leave::Once;
        let order = Order::LetGo {
            right,
            leave,
            noted: (),
        };
        assert_eq!(scene.door().answer(order), Arrived::Sent);
        assert_eq!(scene.did().last().unwrap(), "a waits and goes on");
        assert!(said(hook).is_some());
    });
    assert_eq!(did[3], "a waits and goes on");

    let did = asked_about_a_write(|scene, hook| {
        let right = RightToAnswer::of(asked(scene));
        let reason = String::new();
        scene.door().answer(Order::<()>::Refuse { right, reason });
        assert!(said(hook).is_some());
    });
    assert_eq!(did[3], "never ran a");

    let did = asked_about_a_write(|scene, _| {
        // An arrow, words beside an answer and a way out of them answer nothing.
        for key in ["\x1b[B", "\t", "\x1b", "1"] {
            scene.door().passes(key, || ());
        }
    });
    assert_eq!(did[3], "a may go on");
}
