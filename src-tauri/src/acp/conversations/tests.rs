//! Conversations the app holds, asked and pressed as the page does it. The program is a stand-in; the
//! judge, the undo, the act log and the vault are the app's own.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};

use act_door::{CatalogueBuilder, Dispatched, Door, Turns};
use agent_protocol::AgentLine;
use confined_files::fault_points::{Fault, FaultRun};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tokio::runtime::Builder;
use turn_engine::{Asking, FromProgram, ProgramEnd, RefusedBecause, Standing};

use super::facts::CheckDocument;
use super::held::{MOST_AGENTS, locked};
use super::start::add_to;
use super::{Conversations, DocumentCheck, NeedsOfConversations, operations};
use crate::acp::session::AcpSessions;
use crate::acp::session::agent_process::Tree;
use crate::acp::session::held_program::{End, HeldProgram, Listener, ProgramAsked, Programs, Sent};
use crate::acp::session::hosted_agents::{AgentsOfTheApp, HostedAgents};
use crate::test_folder::TestFolder;
use crate::transports::page::tests::pressed::Acts;
use crate::vault::{EnforcedScope, begin_turn, initialize_undo_store, store_of};
use crate::workarounds::fix_worktree::FixStarts;

pub(crate) mod scenes;

/// Long for what takes milliseconds, on a machine that builds at the same time.
const PATIENCE: Duration = Duration::from_secs(20);
/// Its own name for the conversation.
const SESSION: &str = "the-agents-own-name";
const PROMPT: &str = "session/prompt";

type Done = Result<Value, String>;

#[derive(Default)]
struct Agents {
    sessions: AcpSessions,
    starts: FixStarts,
}

/// The programs of an app where a test speaks for each.
#[derive(Clone)]
struct StandIn {
    agents: Arc<Agents>,
    started: Arc<AtomicU32>,
    refuses_to_start: Arc<AtomicBool>,
    /// A file keeps an allow that it was not told to ask about.
    keeps_an_allow: Arc<AtomicBool>,
    asking: Arc<Mutex<Vec<Asking>>>,
    orphans_ended: Arc<AtomicU32>,
    written: mpsc::Sender<Value>,
    listeners: mpsc::Sender<(String, Listener)>,
    ended: Arc<Mutex<Vec<String>>>,
    /// How each of `ended` was.
    ways: Arc<Mutex<Vec<End>>>,
    /// It goes on when it is only asked to end.
    does_not_listen: Arc<AtomicBool>,
    /// Nobody can tell what became of it when it is asked to end.
    asks_fail: Arc<AtomicBool>,
    /// What happens while it is asked to end.
    meanwhile: Arc<Mutex<Option<Meanwhile>>>,
    leaves: Arc<Mutex<Option<Mark>>>,
}

type Meanwhile = Box<dyn FnOnce() + Send>;

/// What a program is reached by.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Reach {
    Start,
    Line,
    End,
}

/// A file that is there once a program was reached.
struct Mark {
    by: Reach,
    file: PathBuf,
}

impl StandIn {
    fn reached(&self, by: Reach) {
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
        let goes_on = how == End::Asked && self.does_not_listen.load(Ordering::Relaxed);
        Ok(if goes_on { Tree::StillRuns } else { Tree::Gone })
    }
}

/// The app with one vault open, and the end a program speaks at.
struct App {
    acts: Acts,
    conversations: Conversations,
    programs: StandIn,
    written: mpsc::Receiver<Value>,
    listeners: mpsc::Receiver<(String, Listener)>,
    speaks: Option<(String, Listener)>,
    /// What the program calls the conversation.
    session: &'static str,
    vault: TestFolder,
    data: tempfile::TempDir,
    _granted: EnforcedScope,
}

impl App {
    fn new(name: &str) -> Self {
        Self::checking(name, Arc::new(|_, _| DocumentCheck::NotOne))
    }

    fn checking(name: &str, check: CheckDocument) -> Self {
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
            acts: Acts::of(catalogue, Builder::new_multi_thread()),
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

    fn cue(&self, name: &str, input: &Value) {
        let given = self.acts.ask(name, input);
        assert!(matches!(given, Dispatched::Answered(_)));
    }

    /// What the act showed before its press, and how its one change ended.
    fn told(&self, name: &str, input: &Value) -> Result<(Value, Value), String> {
        let offer = self.acts.offer(name, input)?;
        let offered = json!({ "act": name, "id": offer["id"] });
        let ends = self.acts.pressed(&offered)?;
        Ok((offer["shown"].clone(), ends[0].clone()))
    }

    /// The same, where a change that was not made is its refusal.
    fn act(&self, name: &str, input: &Value) -> Done {
        let (shown, end) = self.told(name, input)?;
        match end["failure"]["code"].as_str() {
            Some(code) => Err(code.to_string()),
            None => Ok(json!({ "shown": shown, "did": end["did"] })),
        }
    }

    fn start_asked(&self) -> Value {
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
    fn opens(&mut self, asked: &Value) -> String {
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

    fn stands(&self, conversation: &str, standing: Standing) {
        until(&format!("it stands at {standing:?}"), || {
            let held = self.conversations.get(conversation).unwrap();
            let known = locked(&held.known).standing;
            known == standing
        });
    }

    /// The next line Atlas writes for which `is_it` holds.
    fn writes(&self, what: &str, is_it: impl Fn(&Value) -> bool) -> Value {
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

    fn says(&self, line: &Value) {
        let said = FromProgram::Said(AgentLine::read(line.to_string()));
        let (_, listener) = self.speaks.as_ref().unwrap();
        assert!(block_on(listener.lines.tell(said)).is_ok());
    }

    fn answers(&self, method: &str, result: &Value) -> Value {
        let asked = self.writes(method, |line| line["method"] == method);
        self.says(&json!({ "jsonrpc": "2.0", "id": asked["id"], "result": result }));
        asked["params"].clone()
    }

    fn ends_by_itself(&mut self) {
        let (_, listener) = self.speaks.take().unwrap();
        let ended = FromProgram::Ended(ProgramEnd::ByItself);
        assert!(block_on(listener.lines.tell(ended)).is_ok());
    }

    fn asks(&self, conversation: &str, text: &str) -> Done {
        self.act("agent_prompt", &asked_for(conversation, text))
    }

    fn updates(&self, update: &Value) {
        let params = json!({ "sessionId": self.session, "update": update });
        self.says(&json!({ "jsonrpc": "2.0", "method": "session/update", "params": params }));
    }

    /// The program asks before `tool` changes `file` of the vault.
    fn wants(&self, id: u64, tool: &str, file: &Path) {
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
    fn answered(&self, id: u64) -> Value {
        let answer = self.writes("an answer", |line| {
            line["id"] == id && line["method"].is_null()
        });
        answer["result"]["outcome"]["optionId"].clone()
    }

    fn card(&self, conversation: &str) -> u32 {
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

    fn cards(&self, conversation: &str) -> usize {
        let held = self.conversations.get(conversation).unwrap();
        locked(&held.known).cards.len()
    }

    /// The person answers the card that is open.
    fn presses(&self, conversation: &str, card: u32, option: &str) -> Done {
        let asked = json!({
            "conversation": conversation, "card": card, "option": option,
            "allowsLaterRemovals": false,
        });
        self.act("request_answer", &asked)
    }

    /// The request of the turn that runs, as the program got it.
    fn prompted(&self) -> Value {
        self.writes(PROMPT, |line| line["method"] == PROMPT)
    }

    fn turn_ends(&self, conversation: &str, prompt: &Value) {
        let result = json!({ "stopReason": "end_turn" });
        self.says(&json!({ "jsonrpc": "2.0", "id": prompt["id"], "result": result }));
        self.stands(conversation, Standing::Rests);
    }

    fn undoable(&self, conversation: &str) -> Vec<String> {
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

    /// The names of those a page that was just loaded could take back.
    fn listed(&self) -> Vec<Value> {
        let Dispatched::Answered(told) = self.acts.ask("agent_conversations", &json!({})) else {
            panic!("it reads a map in memory")
        };
        let told: Vec<Value> = serde_json::from_str(&told.into_string()).unwrap();
        told.iter().map(|one| one["conversation"].clone()).collect()
    }

    /// Every line of the act log.
    fn log(&self) -> String {
        let files = std::fs::read_dir(self.data.path()).unwrap();
        let text = |entry: std::io::Result<std::fs::DirEntry>| {
            std::fs::read_to_string(entry.unwrap().path()).unwrap_or_default()
        };
        files.map(text).collect()
    }
}

fn asked_for(conversation: &str, text: &str) -> Value {
    json!({
        "conversation": conversation, "text": text, "shown": null, "author": "person",
        "readsOnly": false, "isOnTheOrganization": false, "wantsLargeAnswers": false,
    })
}

fn until(what: &str, mut is_so: impl FnMut() -> bool) {
    let until = Instant::now() + PATIENCE;
    while !is_so() {
        assert!(Instant::now() < until, "never came about: {what}");
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn refused(code: &str) -> Done {
    Err(code.to_string())
}

#[test]
fn an_agent_is_opened_with_what_the_page_handed_over() {
    let mut app = App::new("opened");
    let started = app.act("agent_start", &app.start_asked()).unwrap();
    app.speaks = Some(app.listeners.recv_timeout(PATIENCE).unwrap());
    let info = app.answers("initialize", &json!({ "protocolVersion": 1 }));
    assert_eq!(info["clientInfo"]["title"], "Ontology Atlas");
    let opened = app.writes("the opening", |line| line["method"] == "session/new");
    let server = &opened["params"]["mcpServers"][0];
    assert_eq!(server["name"], "atlas");
    // The value goes in as the line leaves the app, never into the conversation.
    assert!(opened.to_string().contains("connector:one"), "{opened}");
    let vault = app.vault.to_string_lossy();
    assert_eq!(opened["params"]["cwd"], *vault);
    assert!(
        started["shown"]["conversation"]
            .as_str()
            .unwrap()
            .starts_with("talk-")
    );
    let log = app.log();
    assert!(log.contains("agent_start"), "{log}");
    assert!(
        !log.contains(&*vault),
        "a line of the log holds a path: {log}"
    );
}

#[test]
fn a_note_an_agent_writes_goes_unasked_leaves_its_line_and_can_be_undone() {
    let mut app = App::new("note");
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Improve the note.").unwrap();
    let prompt = app.prompted();
    let note = app.vault.join("note.md");
    app.wants(7, "Write", &note);
    assert_eq!(app.answered(7), "allow");
    assert_eq!(app.cards(&talk), 0);
    std::fs::write(&note, "after\n").unwrap();
    app.updates(&json!({
        "sessionUpdate": "tool_call_update", "toolCallId": "call-7", "status": "completed",
    }));
    assert!(
        app.conversations.hold(SESSION),
        "a reload would end its undo"
    );
    app.turn_ends(&talk, &prompt);
    until("the change is in the undo", || {
        app.undoable(SESSION) == ["note.md"]
    });
    let log = app.log();
    assert!(
        log.contains("request_answer") && log.contains("applies"),
        "{log}"
    );
    assert!(
        !log.contains("note.md") && !log.contains("Improve"),
        "{log}"
    );
}

#[test]
fn what_is_outside_the_vault_waits_for_the_person_and_one_press_answers_it() {
    let mut app = App::new("outside");
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.wants(7, "Write", Path::new("/elsewhere/a.md"));
    let card = app.card(&talk);
    assert_eq!(
        app.presses(&talk, card, "made-up"),
        refused("request-not-offered")
    );
    assert_eq!(
        app.presses(&talk, card + 1, "allow"),
        refused("request-not-open")
    );
    app.presses(&talk, card, "allow").unwrap();
    assert_eq!(app.answered(7), "allow");
    assert_eq!(
        app.presses(&talk, card, "reject"),
        refused("request-not-open")
    );
    let log = app.log();
    assert!(
        !log.contains("elsewhere"),
        "a line of the log holds a path: {log}"
    );
}

#[test]
fn every_write_asks_from_the_moment_the_person_says_so_in_what_begins_later_too() {
    let mut app = App::new("asking");
    app.cue("agents_asking", &json!({ "everyWrite": true }));
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.wants(7, "Write", &app.vault.join("note.md"));
    let card = app.card(&talk);
    app.presses(&talk, card, "reject").unwrap();
    assert_eq!(app.answered(7), "reject");
}

#[test]
fn the_setting_ends_the_agents_no_page_holds_as_it_goes_on() {
    let app = App::new("orphans");
    let ended = || app.programs.orphans_ended.load(Ordering::Relaxed);
    app.cue("agents_asking", &json!({ "everyWrite": false }));
    assert_eq!(ended(), 0, "one that works by the rule was ended");
    app.cue("agents_asking", &json!({ "everyWrite": true }));
    assert_eq!(ended(), 1);
}

#[test]
fn a_program_that_a_file_lets_write_is_ended_once_every_write_asks() {
    let mut app = App::new("kept-allow");
    app.programs.keeps_an_allow.store(true, Ordering::Relaxed);
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    assert!(locked(&app.programs.ended).is_empty());

    app.cue("agents_asking", &json!({ "everyWrite": true }));
    app.stands(&talk, Standing::NoProgram);
    until("[R-TURN-14] the program is ended", || {
        *locked(&app.programs.ended) == ["program-1"]
    });
    assert_eq!(app.asks(&talk, "Go on."), refused("prompt-not-open"));

    // The next one is told, so it asks about what the file keeps.
    app.programs.keeps_an_allow.store(false, Ordering::Relaxed);
    let mut again = app.start_asked();
    again["conversation"] = json!(talk);
    assert_eq!(app.opens(&again), talk);
    assert_eq!(
        *locked(&app.programs.asking),
        [Asking::ByTheRule, Asking::EveryWrite]
    );
    app.asks(&talk, "Go on.").unwrap();

    // Another program may add one to the file at any time.
    let prompt = app.prompted();
    app.turn_ends(&talk, &prompt);
    app.programs.keeps_an_allow.store(true, Ordering::Relaxed);
    assert_eq!(app.asks(&talk, "And on."), refused("prompt-not-open"));
    app.stands(&talk, Standing::NoProgram);
}

#[test]
fn asking_before_every_write_reaches_each_turn_that_is_open() {
    let mut app = App::new("asking-each");
    let note = app.vault.join("note.md");
    let one = app.opens(&app.start_asked());
    app.asks(&one, "Go.").unwrap();
    app.wants(5, "Write", &note);
    assert_eq!(app.answered(5), "allow");
    let first = app.speaks.take();
    app.session = "of-the-other";
    // Two open turns of one vault share no undo, so the second would ask anyway.
    let vault = app.vault.join("inner");
    std::fs::create_dir(&vault).unwrap();
    let mut elsewhere = app.start_asked();
    elsewhere["vaultPath"] = json!(vault);
    let another = app.opens(&elsewhere);
    app.asks(&another, "Go.").unwrap();
    let its_note = vault.join("note.md");
    app.wants(6, "Write", &its_note);
    assert_eq!(app.answered(6), "allow");

    app.cue("agents_asking", &json!({ "everyWrite": true }));
    app.wants(7, "Write", &its_note);
    app.card(&another);
    // Kept: a program nobody listens to has ended.
    let _second = std::mem::replace(&mut app.speaks, first);
    app.session = SESSION;
    app.wants(8, "Write", &note);
    app.card(&one);
    assert_eq!(
        [app.cards(&one), app.cards(&another)],
        [1, 1],
        "[R-TURN-14] an open turn still writes without asking: tell every live conversation"
    );
}

#[test]
fn a_conversation_whose_task_fails_is_let_go_and_its_program_ended() {
    let mut app = App::new("failed-task");
    let talk = app.opens(&app.start_asked());
    let fails = async { panic!("planted") };
    let failing = tauri::async_runtime::handle().inner().spawn(fails);
    app.conversations.watch(talk.clone(), failing);
    until("its program ended", || {
        let ended = app.programs.ended.lock().unwrap();
        ended.iter().any(|session| session == "program-1")
    });
    assert!(
        app.conversations.get(&talk).is_none(),
        "[R-TURN-2] a conversation outlived its task: let it go and end its agent"
    );
}

#[test]
fn a_document_atlas_refuses_goes_back_to_the_agent_without_a_card() {
    let problems = agent_protocol::Json::written(&json!([{ "code": "ruling-changed" }])).unwrap();
    let refused = RefusedBecause::Problems { problems };
    let check: CheckDocument = Arc::new(move |_, _| DocumentCheck::Refused(refused.clone()));
    let mut app = App::checking("document", check);
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.wants(7, "Write", &app.vault.join("organization/roles/lead.md"));
    assert_eq!(app.answered(7), "reject");
    assert_eq!(app.cards(&talk), 0);
}

#[test]
fn a_stop_needs_no_offer_and_stops_the_turn_that_was_seen_alone() {
    let mut app = App::new("stop");
    let talk = app.opens(&app.start_asked());
    let sent = app.asks(&talk, "Go.").unwrap();
    let turn = &sent["did"]["turn"];
    assert_eq!(app.asks(&talk, "And more."), refused("prompt-turn-open"));
    let stop = |turn: u64| json!({ "conversation": talk, "turn": turn });
    let running = turn.as_u64().expect("the turn");
    app.cue("agent_turn_stop", &stop(running + 1));
    app.wants(7, "Write", &app.vault.join("note.md"));
    assert_eq!(app.answered(7), "allow");
    app.cue("agent_turn_stop", &stop(running));
    app.writes("the stop", |line| line["method"] == "session/cancel");
}

#[test]
fn a_program_that_did_not_start_or_ended_leaves_the_conversation_to_be_started_again() {
    let mut app = App::new("again");
    app.programs.refuses_to_start.store(true, Ordering::Relaxed);
    let (shown, end) = app.told("agent_start", &app.start_asked()).unwrap();
    assert_eq!(end["failure"]["code"], "agent-program-failed", "{end}");
    let talk = shown["conversation"].clone();
    app.programs
        .refuses_to_start
        .store(false, Ordering::Relaxed);

    let mut again = app.start_asked();
    again["conversation"] = talk.clone();
    assert_eq!(app.opens(&again), talk);
    let talk = talk.as_str().unwrap();
    let twice = app.act("agent_start", &again);
    assert_eq!(twice, refused("agent-already-runs"));

    app.ends_by_itself();
    app.stands(talk, Standing::NoProgram);
    assert_eq!(app.asks(talk, "Go."), refused("prompt-not-open"));
    app.opens(&again);
    let program = app.conversations.get(talk).unwrap().program.get().unwrap();
    assert_eq!(program.session, "program-2");

    again["runtime"] = json!("codex-acp");
    let other = app.act("agent_start", &again);
    assert_eq!(other, refused("agent-another-conversation"));
}

#[test]
fn an_end_keeps_what_was_said_or_nothing_and_a_closed_window_keeps_nothing() {
    let mut app = App::new("end");
    let talk = app.opens(&app.start_asked());
    let end = |keeps: &str| json!({ "conversation": talk, "keeps": keeps, "how": "asked" });
    app.act("agent_end", &end("what-was-said")).unwrap();
    assert_eq!(*app.programs.ended.lock().unwrap(), ["program-1"]);
    assert!(app.conversations.get(&talk).is_some());
    app.act("agent_end", &end("nothing")).unwrap();
    assert!(app.conversations.get(&talk).is_none());
    assert_eq!(
        app.act("agent_end", &end("nothing")),
        refused("conversation-gone")
    );

    let another = app.opens(&app.start_asked());
    app.conversations.window_closed("another-window");
    assert!(app.conversations.get(&another).is_some());
    app.conversations.window_closed("main");
    assert!(app.conversations.get(&another).is_none());
    assert!(!app.conversations.hold(SESSION));
}

/// [Q16] Each agent is some hundred megabytes, so one past the limit is refused by name.
#[test]
fn no_more_agents_start_than_may_run_and_one_that_ended_makes_room() {
    let mut app = App::new("too-many");
    let talk = app.opens(&app.start_asked());
    let places: Vec<_> = (1..MOST_AGENTS)
        .map(|_| app.conversations.take_a_place().unwrap())
        .collect();
    let asked = app.start_asked();
    assert_eq!(app.act("agent_start", &asked), refused("agent-too-many"));
    assert_eq!(app.conversations.all().len(), 1, "it left a conversation");
    assert_eq!(app.programs.started.load(Ordering::SeqCst), 1);
    let end = json!({ "conversation": talk, "keeps": "nothing", "how": "asked" });
    app.act("agent_end", &end).unwrap();
    app.opens(&asked);
    drop(places);
}

/// [R-LIFE-8] The person's End asks. By force it ends only what was asked, still runs, and is ended again.
#[test]
fn an_agent_that_does_not_listen_is_told_to_run_still_and_ends_at_once_only_when_asked_again() {
    let mut app = App::new("does-not-listen");
    let talk = app.opens(&app.start_asked());
    let end = |how: &str| json!({ "conversation": talk, "keeps": "nothing", "how": how });
    assert_eq!(
        app.act("agent_end", &end("at-once")),
        refused("agent-not-asked-yet")
    );
    app.programs.does_not_listen.store(true, Ordering::Relaxed);
    let (_, told) = app.told("agent_end", &end("asked")).unwrap();
    assert_eq!(
        told["kind"], "unknown",
        "[R-LIFE-8] an agent that still runs was told as ended"
    );
    let held = app.conversations.get(&talk);
    assert!(held.is_some(), "nobody could end it again");
    assert_eq!(*locked(&app.programs.ways), [End::Asked]);

    let (_, told) = app.told("agent_end", &end("at-once")).unwrap();
    assert_eq!(told["kind"], "done");
    assert_eq!(locked(&app.programs.ways)[..2], [End::Asked, End::AtOnce]);
    assert!(app.conversations.get(&talk).is_none());
}

/// [R-LIFE-8] Between the two requests of an End, and while either of them runs.
#[test]
fn a_conversation_that_is_ending_is_held_and_nothing_goes_on_in_it_without_a_person() {
    let mut app = App::new("ending");
    let talk = app.opens(&app.start_asked());
    assert_eq!(app.listed(), [json!(talk)]);
    app.asks(&talk, "Improve the note.").unwrap();
    let prompt = app.prompted();
    app.programs.does_not_listen.store(true, Ordering::Relaxed);
    let was_held = Arc::new(AtomicBool::new(false));
    let (conversations, name, seen) = (
        app.conversations.clone(),
        talk.clone(),
        Arc::clone(&was_held),
    );
    *locked(&app.programs.meanwhile) = Some(Box::new(move || {
        let is_held = conversations.get(&name).is_some_and(|it| it.is_ending());
        seen.store(is_held, Ordering::Relaxed);
    }));
    let end = json!({ "conversation": talk, "keeps": "nothing", "how": "asked" });
    let (_, told) = app.told("agent_end", &end).unwrap();
    assert_eq!(told["kind"], "unknown");
    assert!(
        was_held.load(Ordering::Relaxed),
        "[R-LIFE-8] no setting and no reload reached it while it was asked to end"
    );

    assert!(app.listed().is_empty(), "a reload would take it back");
    app.wants(7, "Write", &app.vault.join("note.md"));
    let card = app.card(&talk);
    app.presses(&talk, card, "reject").unwrap();
    assert_eq!(app.answered(7), "reject");
    app.turn_ends(&talk, &prompt);
    assert_eq!(app.asks(&talk, "Go on."), refused("prompt-not-open"));
}

#[test]
fn what_a_page_was_ending_ends_for_good_when_that_page_goes_wherever_the_end_stood() {
    let mut app = App::new("page-gone");
    app.programs.does_not_listen.store(true, Ordering::Relaxed);
    let end = |talk: &str| json!({ "conversation": talk, "keeps": "nothing", "how": "asked" });
    let ended_for_good = |app: &App, ways: usize| {
        until("nobody is left to end it, so Atlas does", || {
            let told = locked(&app.programs.ways);
            told.len() == ways && told.last() == Some(&End::ForGood)
        });
    };
    let between = app.opens(&app.start_asked());
    app.told("agent_end", &end(&between)).unwrap();
    app.conversations.page_gone("another-window");
    assert!(app.conversations.get(&between).is_some());
    app.conversations.page_gone("main");
    assert!(app.conversations.get(&between).is_none());
    ended_for_good(&app, 2);

    let during = app.opens(&app.start_asked());
    let conversations = app.conversations.clone();
    let goes: Meanwhile = Box::new(move || conversations.page_gone("main"));
    *locked(&app.programs.meanwhile) = Some(goes);
    app.told("agent_end", &end(&during)).unwrap();
    assert!(app.conversations.get(&during).is_none());
    ended_for_good(&app, 4);

    let before = app.opens(&app.start_asked());
    let offered = app.acts.offer("agent_end", &end(&before)).unwrap();
    app.conversations.page_gone("main");
    let kept = app.conversations.get(&before).is_some();
    assert!(kept, "nobody had begun to end it");
    let press = json!({ "act": "agent_end", "id": offered["id"] });
    app.acts.pressed(&press).unwrap();
    assert!(app.conversations.get(&before).is_none());
    ended_for_good(&app, 6);
}

/// macOS answers `EPERM` for a group of which only exited programs are left, and Windows ends no other way.
#[test]
fn an_agent_whose_end_failed_can_be_ended_by_force() {
    let mut app = App::new("ask-fails");
    let talk = app.opens(&app.start_asked());
    app.programs.asks_fail.store(true, Ordering::Relaxed);
    let end = |how: &str| json!({ "conversation": talk, "keeps": "nothing", "how": how });
    let (_, told) = app.told("agent_end", &end("asked")).unwrap();
    assert_eq!(told["kind"], "unknown");
    let forced = app.act("agent_end", &end("at-once"));
    assert!(forced.is_ok(), "[R-LIFE-8] nobody could end it: {forced:?}");
    assert!(app.conversations.get(&talk).is_none());
}

/// [Q16] The one that starts is seen by a count that began before and ends after.
#[test]
fn an_agent_that_starts_to_run_while_the_places_are_counted_is_not_missed() {
    let mut app = App::new("counted");
    app.opens(&app.start_asked());
    // Without this end of it the first program is gone.
    let _first_runs = app.speaks.take();
    app.session = "the-name-of-the-second";
    app.opens(&app.start_asked());
    let mut places: Vec<_> = (2..MOST_AGENTS)
        .map(|_| app.conversations.take_a_place().unwrap())
        .collect();
    let [counted_first, counted_last]: [_; 2] = app.conversations.all().try_into().ok().unwrap();
    // It has its place still, and no program yet.
    locked(&counted_first.known).standing = Standing::NoProgram;
    places.push(app.conversations.take_a_place().unwrap());
    let is_at_the_last = locked(&counted_last.known);
    let conversations = app.conversations.clone();
    let asks = std::thread::spawn(move || conversations.take_a_place().is_some());
    std::thread::sleep(Duration::from_millis(300));
    locked(&counted_first.known).standing = Standing::Starting;
    drop(places.pop());
    drop(is_at_the_last);
    assert!(!asks.join().unwrap(), "[Q16] one more than may run started");
}

#[test]
fn a_change_of_a_document_nobody_could_check_waits_for_the_person() {
    let mut app = App::checking("unread", Arc::new(|_, _| DocumentCheck::Unread));
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.wants(7, "MultiEdit", &app.vault.join("note.md"));
    let card = app.card(&talk);
    app.presses(&talk, card, "reject").unwrap();
    assert_eq!(app.answered(7), "reject");
}

#[test]
fn a_write_whose_undo_was_closed_by_another_waits_for_the_person() {
    let mut app = App::new("undo-taken");
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.prompted();
    // As a second program on the same conversation does.
    begin_turn(&app.vault.to_string_lossy(), SESSION, false).unwrap();
    let note = app.vault.join("note.md");
    app.wants(7, "Write", &note);
    let card = app.card(&talk);
    app.presses(&talk, card, "allow").unwrap();
    assert_eq!(app.answered(7), "allow");
}

#[test]
fn no_word_a_program_chose_reaches_the_log() {
    let mut app = App::new("words");
    let talk = app.opens(&app.start_asked());
    app.asks(&talk, "Go.").unwrap();
    app.wants(7, "Write", Path::new("/elsewhere/a.md"));
    let card = app.card(&talk);
    let of_the_program = "/Users/someone/salary.md";
    let pressed = app.presses(&talk, card, of_the_program);
    assert_eq!(pressed, refused("request-not-offered"));
    let model = json!({ "kind": "model", "model": of_the_program });
    let chosen = json!({ "conversation": talk, "of": model });
    drop(app.act("agent_choice", &chosen));
    let log = app.log();
    assert!(
        log.contains("agent_choice") && !log.contains("salary"),
        "{log}"
    );
}

#[test]
fn a_press_offered_to_a_window_that_was_closed_starts_nothing() {
    let app = App::new("closed-window");
    let offer = app.acts.offer("agent_start", &app.start_asked()).unwrap();
    app.conversations.window_closed("main");
    let pressed = app
        .acts
        .pressed(&json!({ "act": "agent_start", "id": offer["id"] }));
    assert!(app.conversations.all().is_empty(), "{pressed:?}");
    assert_eq!(app.programs.started.load(Ordering::SeqCst), 0);
}

#[test]
fn an_agent_can_be_ended_on_a_disk_without_room_for_the_line() {
    let mut app = App::new("full-disk");
    let talk = app.opens(&app.start_asked());
    let _full = FaultRun::under(app.data.path(), 0, Fault::DiskFull);
    app.act("agent_prompt", &json!({ "conversation": talk, "text": "Go.", "shown": null, "author": "person", "readsOnly": false, "isOnTheOrganization": false, "wantsLargeAnswers": false }))
        .unwrap_err();
    app.act(
        "agent_end",
        &json!({ "conversation": talk, "keeps": "what-was-said", "how": "asked" }),
    )
    .unwrap();
    assert_eq!(*app.programs.ended.lock().unwrap(), ["program-1"]);
}

#[test]
fn what_starts_the_agent_of_a_fix_keeps_what_the_page_asked_it_to_tell() {
    let object = |value: Value| value.as_object().unwrap().clone();
    let mut told = object(json!({ "claudeCode": { "emitRawSDKMessages": [] }, "other": 1 }));
    let of_the_fix = json!({ "claudeCode": { "options": { "sandbox": true } } });
    add_to(&mut told, object(of_the_fix));
    let both = json!({
        "claudeCode": { "emitRawSDKMessages": [], "options": { "sandbox": true } }, "other": 1,
    });
    assert_eq!(Value::from(told), both);
}
