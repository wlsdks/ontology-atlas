//! The conversations of an app that a test asks and presses as the page does it. Each program is a
//! stand-in; the judge, the undo, the act log and the vault are the app's own.

#![expect(
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
    reason = "a test ends where what it asked for does not come"
)]

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};

use act_door::{Attachment, Caller, CatalogueBuilder, Dispatched, Door, Opens, Turns};
use agent_protocol::AgentLine;
use granted_vault::{EnforcedScope, initialize_undo_store, store_of};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use test_acts::Acts;
use test_folder::TestFolder;
use tokio::runtime::Builder;
use turn_engine::{Asking, FromProgram, ProgramEnd, Standing};
use workarounds::fix_worktree::FixStarts;

use super::facts::CheckDocument;
use super::held::locked;
use super::operations::AgentConversation;
use super::{Conversations, NeedsOfConversations, operations};
use crate::acp::session::AcpSessions;
use crate::acp::session::held_program::{End, HeldProgram, Listener, ProgramAsked, Programs, Sent};
use crate::acp::session::hosted_agents::{AgentsOfTheApp, HostedAgents};
use agent_setup::agent_process::Tree;

/// Long for what takes milliseconds, on a machine that builds at the same time.
pub const PATIENCE: Duration = Duration::from_secs(20);
/// Its own name for the conversation.
pub const SESSION: &str = "the-agents-own-name";
pub const PROMPT: &str = "session/prompt";

pub type Done = Result<Value, String>;

#[derive(Default)]
pub struct Agents {
    pub sessions: AcpSessions,
    pub starts: FixStarts,
}

/// The programs of an app where a test speaks for each.
#[derive(Clone)]
pub struct StandIn {
    pub agents: Arc<Agents>,
    pub started: Arc<AtomicU32>,
    pub refuses_to_start: Arc<AtomicBool>,
    /// A file keeps an allow that it was not told to ask about.
    pub keeps_an_allow: Arc<AtomicBool>,
    pub asking: Arc<Mutex<Vec<Asking>>>,
    pub orphans_ended: Arc<AtomicU32>,
    pub written: mpsc::Sender<Value>,
    pub listeners: mpsc::Sender<(String, Listener)>,
    pub ended: Arc<Mutex<Vec<String>>>,
    /// How each of `ended` was.
    pub ways: Arc<Mutex<Vec<End>>>,
    /// It goes on when it is only asked to end.
    pub does_not_listen: Arc<AtomicBool>,
    /// Nobody can tell what became of it when it is asked to end.
    pub asks_fail: Arc<AtomicBool>,
    /// Whoever ends it for good waits as long as this holds.
    pub takes_long_to_end: Arc<AtomicBool>,
    /// Nobody can end it, by force either.
    pub cannot_be_ended: Arc<AtomicBool>,
    /// It reads no line.
    pub reads_nothing: Arc<AtomicBool>,
    /// What happens while it is asked to end.
    pub meanwhile: Arc<Mutex<Option<Meanwhile>>>,
    pub leaves: Arc<Mutex<Option<Mark>>>,
}

pub type Meanwhile = Box<dyn FnOnce() + Send>;

/// What a program is reached by.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reach {
    Start,
    Line,
    End,
}

/// A file that is there once a program was reached.
pub struct Mark {
    pub by: Reach,
    pub file: PathBuf,
}

impl StandIn {
    pub fn reached(&self, by: Reach) {
        if let Some(mark) = &*locked(&self.leaves)
            && mark.by == by
        {
            std::fs::write(&mark.file, "").unwrap();
        }
    }
}

impl AgentsOfTheApp for StandIn {
    fn sessions(&self) -> &AcpSessions {
        &self.agents.sessions
    }

    fn starts(&self) -> &FixStarts {
        &self.agents.starts
    }
}

impl Programs for StandIn {
    fn start(&self, asked: ProgramAsked) -> Result<HeldProgram, String> {
        if self.refuses_to_start.load(Ordering::Relaxed) {
            return Err("acp-not-installed".to_string());
        }
        locked(&self.asking).push(asked.asking);
        let number = self.started.fetch_add(1, Ordering::Relaxed) + 1;
        let session = format!("program-{number}");
        let folder = Path::new(&asked.cwd);
        self.agents.sessions.run_in(&session, folder, None);
        self.reached(Reach::Start);
        let (listeners, named) = (self.listeners.clone(), session.clone());
        Ok(HeldProgram {
            session,
            pid: number,
            fix: None,
            listen: Box::new(move |listener| listeners.send((named, listener)).unwrap()),
        })
    }

    fn send(&self, _: &str, line: String) -> Sent {
        let written = self.written.send(serde_json::from_str(&line).unwrap());
        let itself = self.clone();
        Box::pin(async move {
            itself.reached(Reach::Line);
            if itself.reads_nothing.load(Ordering::Relaxed) {
                return Err("acp-send-timeout".to_string());
            }
            written.map_err(|_| "acp-gone".to_string())
        })
    }

    fn keeps_an_allow(&self, _: &str) -> bool {
        self.keeps_an_allow.load(Ordering::Relaxed)
    }

    fn end_orphans(&self) {
        self.orphans_ended.fetch_add(1, Ordering::Relaxed);
    }

    fn end(&self, session: &str, how: End) -> Result<Tree, String> {
        self.ended.lock().unwrap().push(session.to_string());
        self.ways.lock().unwrap().push(how);
        self.reached(Reach::End);
        let meanwhile = locked(&self.meanwhile).take();
        if let Some(happens) = meanwhile {
            happens();
        }
        if how == End::Asked && self.asks_fail.load(Ordering::Relaxed) {
            return Err("failed to signal process group 1: EPERM".to_string());
        }
        if self.cannot_be_ended.load(Ordering::Relaxed) {
            return Err("failed to signal process group 1: EPERM".to_string());
        }
        until("it is gone", || {
            how != End::ForGood || !self.takes_long_to_end.load(Ordering::Relaxed)
        });
        let goes_on = how == End::Asked && self.does_not_listen.load(Ordering::Relaxed);
        Ok(if goes_on { Tree::StillRuns } else { Tree::Gone })
    }
}

/// The app with one vault open, and the end a program speaks at.
pub struct App {
    pub acts: Acts,
    pub conversations: Conversations,
    pub programs: StandIn,
    pub written: mpsc::Receiver<Value>,
    pub listeners: mpsc::Receiver<(String, Listener)>,
    pub speaks: Option<(String, Listener)>,
    /// What the program calls the conversation.
    pub session: &'static str,
    pub vault: TestFolder,
    pub data: tempfile::TempDir,
    _granted: EnforcedScope,
}

impl App {
    /// `page` makes the caller of each ask: the process has one mint, and whoever tests holds it.
    pub fn asked_by(page: fn() -> Caller, name: &str, check: CheckDocument) -> Self {
        initialize_undo_store(std::env::temp_dir().join(format!("undo-{}", std::process::id())));
        let vault = TestFolder::canonical(&format!("conversations-{name}"));
        std::fs::write(vault.join("note.md"), "before\n").unwrap();
        let granted = EnforcedScope::granting(std::slice::from_ref(&*vault));
        let data = tempfile::tempdir().unwrap();
        let (says, written) = mpsc::channel();
        let (listens, listeners) = mpsc::channel();
        let programs = StandIn {
            agents: Arc::default(),
            started: Arc::default(),
            refuses_to_start: Arc::default(),
            keeps_an_allow: Arc::default(),
            asking: Arc::default(),
            orphans_ended: Arc::default(),
            written: says,
            listeners: listens,
            ended: Arc::default(),
            ways: Arc::default(),
            does_not_listen: Arc::default(),
            asks_fail: Arc::default(),
            takes_long_to_end: Arc::default(),
            cannot_be_ended: Arc::default(),
            reads_nothing: Arc::default(),
            meanwhile: Arc::default(),
            leaves: Arc::default(),
        };
        let door = Door::with_log_in(data.path().to_path_buf(), Turns::shared_with_nobody());
        let conversations = Conversations::begun_with(NeedsOfConversations {
            programs: Arc::new(programs.clone()),
            agents: HostedAgents::through(programs.clone()),
            door: door.clone(),
            check,
            data_folder: None,
        });
        let mut catalogue = CatalogueBuilder::with_door(door);
        operations::register(&mut catalogue, &conversations);
        let app = Self {
            acts: Acts::of(catalogue, Builder::new_multi_thread(), page),
            conversations,
            programs,
            written,
            listeners,
            speaks: None,
            session: SESSION,
            vault,
            data,
            _granted: granted,
        };
        app.cue("agents_asking", &json!({ "everyWrite": false }));
        app
    }

    pub fn cue(&self, name: &str, input: &Value) {
        let given = self.acts.ask(name, input);
        assert!(matches!(given, Dispatched::Answered(_)));
    }

    /// What the act showed before its press, and how its one change ended.
    pub fn told(&self, name: &str, input: &Value) -> Result<(Value, Value), String> {
        let offer = self.acts.offer(name, input)?;
        let offered = json!({ "act": name, "id": offer["id"] });
        let ends = self.acts.pressed(&offered)?;
        Ok((offer["shown"].clone(), ends[0].clone()))
    }

    /// The same, where a change that was not made is its refusal.
    pub fn act(&self, name: &str, input: &Value) -> Done {
        let (shown, end) = self.told(name, input)?;
        match end["failure"]["code"].as_str() {
            Some(code) => Err(code.to_string()),
            None => Ok(json!({ "shown": shown, "did": end["did"] })),
        }
    }

    pub fn start_asked(&self) -> Value {
        json!({
            "conversation": null,
            "window": "main",
            "runtime": "claude-acp",
            "vaultPath": self.vault.to_path_buf(),
            "fix": null,
            "hasAtlasServer": true,
            "atlasServer": "atlas",
            "servers": [{
                "kind": "stdio", "name": "atlas", "command": "/atlas", "args": ["mcp"],
                "env": [{ "kind": "held", "name": "TOKEN", "place": "connector:one" }],
            }],
            "instructions": "Be brief.",
            "meta": "{\"claudeCode\":{}}",
            "resume": { "kind": "new" },
            "hasLostItsMode": false,
            "keptModel": null,
            "remembered": [],
            "appVersion": "0.0.0",
        })
    }

    /// Starts one, and has its program open it. The name Atlas gives the conversation.
    pub fn opens(&mut self, asked: &Value) -> String {
        let started = self.act("agent_start", asked).unwrap();
        let named = started["shown"]["conversation"].as_str().unwrap();
        self.speaks = Some(self.listeners.recv_timeout(PATIENCE).unwrap());
        self.answers("initialize", &json!({ "protocolVersion": 1 }));
        let modes = json!({
            "sessionId": self.session,
            "modes": {
                "currentModeId": "default",
                "availableModes": [{ "id": "default", "name": "Default" }],
            },
        });
        self.answers("session/new", &modes);
        self.stands(named, Standing::Rests);
        named.to_string()
    }

    pub fn stands(&self, conversation: &str, standing: Standing) {
        until(&format!("it stands at {standing:?}"), || {
            let held = self.conversations.get(conversation).unwrap();
            let known = locked(&held.known).standing;
            known == standing
        });
    }

    /// The next line Atlas writes for which `is_it` holds.
    pub fn writes(&self, what: &str, is_it: impl Fn(&Value) -> bool) -> Value {
        let until = Instant::now() + PATIENCE;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            let Ok(line) = self.written.recv_timeout(left) else {
                panic!("Atlas never wrote {what}")
            };
            if is_it(&line) {
                return line;
            }
        }
    }

    pub fn says(&self, line: &Value) {
        let said = FromProgram::Said(AgentLine::read(line.to_string()));
        let (_, listener) = self.speaks.as_ref().unwrap();
        assert!(block_on(listener.lines.tell(said)).is_ok());
    }

    pub fn answers(&self, method: &str, result: &Value) -> Value {
        let asked = self.writes(method, |line| line["method"] == method);
        self.says(&json!({ "jsonrpc": "2.0", "id": asked["id"], "result": result }));
        asked["params"].clone()
    }

    pub fn ends_by_itself(&mut self) {
        let (_, listener) = self.speaks.take().unwrap();
        listener.has_ended.store(true, Ordering::Release);
        let ended = FromProgram::Ended(ProgramEnd::ByItself);
        assert!(block_on(listener.lines.tell(ended)).is_ok());
    }

    pub fn asks(&self, conversation: &str, text: &str) -> Done {
        self.act("agent_prompt", &asked_for(conversation, text))
    }

    pub fn updates(&self, update: &Value) {
        let params = json!({ "sessionId": self.session, "update": update });
        self.says(&json!({ "jsonrpc": "2.0", "method": "session/update", "params": params }));
    }

    /// The program asks before `tool` changes `file` of the vault.
    pub fn wants(&self, id: u64, tool: &str, file: &Path) {
        let call = json!({
            "toolCallId": format!("call-{id}"), "title": tool, "kind": "edit", "status": "pending",
            "rawInput": { "file_path": file, "content": "after\n" },
            "_meta": { "claudeCode": { "toolName": tool } },
        });
        let mut told = call.clone();
        told["sessionUpdate"] = json!("tool_call");
        self.updates(&told);
        self.says(&json!({
            "jsonrpc": "2.0", "id": id, "method": "session/request_permission",
            "params": {
                "sessionId": self.session,
                "toolCall": call,
                "options": [
                    { "optionId": "allow", "kind": "allow_once", "name": "Allow" },
                    { "optionId": "reject", "kind": "reject_once", "name": "Reject" },
                ],
            },
        }));
    }

    /// What Atlas answers the request `id`: the option it takes.
    pub fn answered(&self, id: u64) -> Value {
        let answer = self.writes("an answer", |line| {
            line["id"] == id && line["method"].is_null()
        });
        answer["result"]["outcome"]["optionId"].clone()
    }

    pub fn card(&self, conversation: &str) -> u32 {
        let mut open = None;
        until("a card is open", || {
            let held = self.conversations.get(conversation).unwrap();
            let known = locked(&held.known);
            let card = known.cards.first();
            open = card.map(|card| serde_json::to_value(card.id).unwrap());
            open.is_some()
        });
        u32::try_from(open.unwrap().as_u64().unwrap()).unwrap()
    }

    pub fn cards(&self, conversation: &str) -> usize {
        let held = self.conversations.get(conversation).unwrap();
        locked(&held.known).cards.len()
    }

    /// The person answers the card that is open.
    pub fn presses(&self, conversation: &str, card: u32, option: &str) -> Done {
        let asked = json!({
            "conversation": conversation, "card": card, "option": option,
            "allowsLaterRemovals": false,
        });
        self.act("request_answer", &asked)
    }

    /// The request of the turn that runs, as the program got it.
    pub fn prompted(&self) -> Value {
        self.writes(PROMPT, |line| line["method"] == PROMPT)
    }

    pub fn turn_ends(&self, conversation: &str, prompt: &Value) {
        let result = json!({ "stopReason": "end_turn" });
        self.says(&json!({ "jsonrpc": "2.0", "id": prompt["id"], "result": result }));
        self.stands(conversation, Standing::Rests);
    }

    pub fn undoable(&self, conversation: &str) -> Vec<String> {
        let (store, _) = store_of(&self.vault.to_string_lossy()).unwrap();
        let changes = store.changes(conversation).unwrap();
        let told = serde_json::to_value(changes).unwrap();
        let groups = told["groups"].as_array().unwrap();
        let files = groups
            .iter()
            .flat_map(|group| group["files"].as_array().unwrap());
        files
            .map(|file| file["path"].as_str().unwrap().to_string())
            .collect()
    }

    /// A file that is there once a program is reached by `by`.
    pub fn leaves_a_mark(&self, by: Reach) -> PathBuf {
        let file = self.data.path().join("reached");
        *locked(&self.programs.leaves) = Some(Mark {
            by,
            file: file.clone(),
        });
        file
    }

    /// What a page that was just loaded is told of those it could take back.
    pub fn held(&self) -> Vec<Value> {
        let Dispatched::Answered(told) = self.acts.ask("agent_conversations", &json!({})) else {
            panic!("it reads a map in memory")
        };
        serde_json::from_str(&told.into_string()).unwrap()
    }

    /// Their names.
    pub fn listed(&self) -> Vec<Value> {
        let held = self.held();
        held.iter().map(|one| one["conversation"].clone()).collect()
    }

    /// What a page that opens the conversation now is told.
    pub fn shown(&self, conversation: &str) -> Value {
        let asked = serde_json::from_value(json!({ "conversation": conversation })).unwrap();
        let opened = Opens::<AgentConversation>::open(&self.conversations, asked);
        let told = Attachment::from(opened.unwrap_or_else(|_| panic!("it is held")));
        let frame = block_on(told.next()).unwrap().unwrap();
        serde_json::from_str::<Value>(&frame).unwrap()["body"].take()
    }

    /// Every line of the act log.
    pub fn log(&self) -> String {
        let files = std::fs::read_dir(self.data.path()).unwrap();
        let text = |entry: std::io::Result<std::fs::DirEntry>| {
            std::fs::read_to_string(entry.unwrap().path()).unwrap_or_default()
        };
        files.map(text).collect()
    }
}

pub fn asked_for(conversation: &str, text: &str) -> Value {
    json!({
        "conversation": conversation, "text": text, "shown": null, "author": "person",
        "readsOnly": false, "isOnTheOrganization": false, "wantsLargeAnswers": false,
    })
}

pub fn until(what: &str, mut is_so: impl FnMut() -> bool) {
    let until = Instant::now() + PATIENCE;
    while !is_so() {
        assert!(Instant::now() < until, "never came about: {what}");
        std::thread::sleep(Duration::from_millis(5));
    }
}
