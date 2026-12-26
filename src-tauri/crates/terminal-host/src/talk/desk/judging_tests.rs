//! Calls that wait until they are judged, by the hook as Claude Code runs it.

use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};

use agent_talk::{Answers, Can, Heard, StepState, TurnLimit, WhyHeldBack, WhyNoUndo};
use serde_json::json;
use tempfile::TempDir;
use turn_engine::{LineBody, Talk};

use super::*;
use crate::judging::{CallToJudge, Goes, Judged, JudgesCalls, KeepsTurns};
use crate::sending::OwnMessage;
use crate::talk::steps::{Begins, Offers};
use crate::work_folder::WorkFolder;

const PATIENCE: Duration = Duration::from_secs(20);
const BEFORE_A_CALL: &str = "PreToolUse";

/// Holds back what the limit says, by the name of the tool alone.
#[derive(Default)]
struct ByName {
    kept: Arc<Mutex<Vec<String>>>,
    begins_after: Duration,
    judges_after: Duration,
    undo: Undo,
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
                _ if call.server_from == Some("dynamic") => Goes::Unasked,
                _ => Goes::AsClaudeCodeFinds,
            },
            notes: if call.input.contains_key("odd") {
                vec![note]
            } else {
                vec![]
            },
            may_write: writes,
        }
    }

    fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>> {
        Some(Box::new(Kept {
            did: Arc::clone(&self.kept),
            begins_after: self.begins_after,
            undo: self.undo,
        }))
    }
}

struct Kept {
    did: Arc<Mutex<Vec<String>>>,
    begins_after: Duration,
    undo: Undo,
}

impl Kept {
    fn did(&self, what: String) {
        self.did.lock().unwrap().push(what);
    }
}

impl KeepsTurns for Kept {
    fn begin(&mut self) -> Result<String, WhyNoUndo> {
        thread::sleep(self.begins_after);
        self.did("begin".into());
        match self.undo {
            Undo::IsKept => Ok("u1".into()),
            Undo::CannotBeKept => Err(WhyNoUndo::OtherConversation),
        }
    }

    fn before_a_write(&mut self, call: &str) {
        self.did(format!("before {call}"));
    }

    fn writes_since(&mut self, call: &str, _: SystemTime) {
        self.did(format!("since {call}"));
    }

    fn before_it_is_let_go(&mut self) {
        self.did("let go".into());
    }

    fn ended(&mut self, call: &str) {
        self.did(format!("ended {call}"));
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
        let talk = Arc::new(Mutex::new(Talk::new(Can {
            answers: Answers::HereOrElsewhere,
        })));
        let (folder, hooks) = (tempfile::tempdir().unwrap(), HookDesk::new().unwrap());
        let kept = Arc::clone(&judge.kept);
        let of = OfWhat {
            terminal: "one".into(),
            work: WorkFolder::of(Path::new("/work")),
            atlas_server: None,
            first_message: None,
            begins: Some(Begins::Anew),
            offers: Offers::ArePassedOn,
            limit_of_talk,
            judge: Some(Arc::new(judge)),
        };
        let one = Arc::new(One(Arc::clone(&talk)));
        let door = Some(hooks.open(folder.path(), of, one).unwrap());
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
    let hook = hooks(folder, IsJudged::Yes).unwrap()[event][0]["hooks"][0].take();
    let arguments = hook["args"].as_array().unwrap().iter();
    let mut started = Command::new(hook["command"].as_str().unwrap())
        .args(arguments.map(|one| one.as_str().unwrap()))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = started.stdin.take().unwrap();
    input.write_all(report.to_string().as_bytes()).unwrap();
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
    assert!(scene.door().hold(TurnLimit::AsksEachWrite));
    assert_eq!(scene.call("b", "Write").as_deref(), Some("ask"));
    scene.stops();
    scene.prompt("write more");
    assert_eq!(scene.call("c", "Write").as_deref(), Some("ask"));
    assert!(scene.door().hold(TurnLimit::Follows));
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
fn the_hook_of_a_call_blocks_where_it_fails_and_no_other_does() {
    let hooks = hooks(Path::new("/run"), IsJudged::Yes).unwrap();
    for (event, entry) in &hooks {
        let blocks = entry[0]["hooks"][0]["onFailure"] == "block";
        assert_eq!(blocks, event == BEFORE_A_CALL, "{event}");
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
    let later = ["begin", "before b", "ended b", "end"].map(str::to_owned);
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
