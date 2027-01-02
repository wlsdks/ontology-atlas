#![expect(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use agent_talk::{Leave, Order, RightToAnswer};
use serde_json::{Value, json};
use terminal_host::Arrived;
use turn_door::{
    AnswersTurn, Cancelled, ConversationKey, Door, HandFor, HandOver, ToolAnswer, ToolCall,
    ToolSpec, Turn,
};
use turn_engine::{TalkStanding, TalkView};
use uuid::Uuid;

use super::super::operations::{TalkOpenFailure, TalkOpenInput};
use super::super::panel_run::{OfOpening, OfTheApp, PlaceOfRun, check, folders_of};
use super::super::tests::act;
use super::super::tests::panel::{PanelDesk, nothing_of_the_app};
use super::super::tests::until;
use super::{HandOfRun, PanelHand};
use crate::mac_hand::{HandTool, SERVER};
use crate::test_folder::TestFolder;
use crate::vault::ListMoment;

const DID: &str = "it was done";

/// What stands behind the doors writes down all it hears.
#[derive(Clone, Default)]
struct Behind(Arc<Mutex<Vec<String>>>);

impl AnswersTurn for Behind {
    fn tools(&self) -> Vec<ToolSpec> {
        Vec::new()
    }

    fn call(&self, turn: &Turn, call: ToolCall, _: &Cancelled) -> ToolAnswer {
        self.hears(format!("{} {:?}", call.name, turn.may));
        ToolAnswer {
            text: DID.to_owned(),
            is_error: false,
        }
    }

    fn turn_begins(&self, turn: &Turn) {
        self.hears(format!("{:?} {:?} {}", turn.by, turn.may, turn.of.id));
    }

    fn turn_over(&self, _: &Turn) {
        self.hears("over".to_owned());
    }

    fn run_ended(&self, _: &ConversationKey) {
        self.hears("the run ended".to_owned());
    }

    fn refused_another(&self, _: Option<&ConversationKey>) {
        self.hears("a stranger".to_owned());
    }
}

impl Behind {
    fn hears(&self, what: String) {
        self.0.lock().unwrap().push(what);
    }

    fn heard(&self) -> Vec<String> {
        std::mem::take(&mut *self.0.lock().unwrap())
    }

    fn hand(&self) -> HandFor {
        let (doors, behind) = (Door::default(), Arc::new(self.clone()));
        Arc::new(move || {
            let door = doors.open(Arc::clone(&behind) as _).unwrap();
            let entry = json!({
                "type": "stdio", "command": "/relay", "args": ["--relay", door.socket()], "env": {},
            });
            Some(HandOver {
                name: SERVER,
                entry,
                door,
            })
        })
    }
}

/// A conversation of a panel whose agent works on its first message.
struct Talk {
    desk: PanelDesk,
    behind: Behind,
    asked: Value,
    told: Value,
}

impl Talk {
    fn opened(change: impl FnOnce(&mut Value)) -> Self {
        let behind = Behind::default();
        let mut desk = PanelDesk::new();
        desk.reads.app = Arc::new(OfTheApp {
            hand: behind.hand(),
            ..nothing_of_the_app()
        });
        desk.has_agents_work_on();
        let mut asked = desk.new_talk();
        change(&mut asked);
        let told = desk.opens(&asked).unwrap();
        desk.told(0, "ready");
        Self {
            desk,
            behind,
            asked,
            told,
        }
    }

    fn begins(&self, by: &str, may: &str) -> String {
        format!("{by} {may} {}", self.asked["id"].as_str().unwrap())
    }

    fn is_held_to(&self, limit: &str) {
        let input = json!({
            "terminal": self.told["terminal"], "limitOfTalk": limit, "keepsAsking": false,
        });
        act(&self.desk.acts(), "talk_hold", &input).unwrap();
    }

    /// What Atlas says to the agent before its call goes.
    fn judged(&self, id: &str, tool: &str) -> String {
        self.judged_of("dynamic", "default", id, tool)
    }

    fn judged_of(&self, source: &str, mode: &str, id: &str, tool: &str) -> String {
        let mut call = report("PreToolUse", id, tool);
        call["mcp_server"]["source"] = json!(source);
        call["permission_mode"] = json!(mode);
        let answer = self.desk.answered(0, call).unwrap_or_default();
        let decided = &answer["hookSpecificOutput"]["permissionDecision"];
        decided.as_str().unwrap_or("nothing").to_owned()
    }

    fn calls(&self, id: &str, tool: &str) -> String {
        let meta = json!({ "claudecode/toolUseId": id });
        let params = json!({ "name": tool, "arguments": { "app": "Notes" }, "_meta": meta });
        self.desk.calls(0, SERVER, &params)
    }

    fn goes(&self, id: &str, tool: &str) -> bool {
        self.calls(id, tool).contains(DID)
    }

    /// The agent asks for this call, and the person lets it go.
    fn is_let_go(&self, id: &str, tool: &str) {
        self.desk
            .reports(0, &[report("PermissionRequest", id, tool)]);
        let terminal = &self.told["terminal"];
        self.desk
            .waits("a question", terminal, |view| !view.asks.is_empty());
        let ask = self.desk.view(terminal, |view| view.asks[0].id.clone());
        let order = Order::LetGo {
            right: RightToAnswer::of(ask),
            leave: Leave::Once,
            noted: (),
        };
        assert_eq!(self.desk.host.answer(order), Arrived::Sent);
    }
}

fn report(event: &str, id: &str, tool: &str) -> Value {
    json!({
        "hook_event_name": event, "tool_use_id": id, "tool_name": format!("mcp__{SERVER}__{tool}"),
        "tool_input": { "app": "Notes" }, "permission_mode": "default",
        "mcp_server": { "name": SERVER, "source": "dynamic" },
    })
}

#[test]
fn the_agent_of_a_talk_presses_in_the_turn_of_a_message_and_nobody_else_comes_in() {
    let talk = Talk::opened(|_| {});
    assert_eq!(talk.behind.heard(), [talk.begins("Person", "Act")]);
    assert_eq!(talk.judged("a", "press"), "allow", "the hand asks itself");
    assert!(talk.goes("a", "press"));
    let entry = talk.desk.seen(0)["servers"]["mcpServers"][SERVER].clone();
    let socket = PathBuf::from(entry["args"][1].as_str().unwrap());
    let stranger = UnixStream::connect(&socket).unwrap();
    until("a stranger", || {
        talk.behind.heard().iter().any(|one| one == "a stranger")
    });
    drop(stranger);

    let stops = json!({ "hook_event_name": "Stop", "background_tasks": [] });
    talk.desk.answered(0, stops);
    assert_eq!(talk.behind.heard(), ["over"]);
    talk.judged("b", "look");
    assert!(!talk.goes("b", "look"), "no turn is open");
    assert!(talk.behind.heard().is_empty());
}

#[test]
fn each_act_of_a_turn_that_asks_goes_once_and_only_by_the_allow_of_the_person() {
    let talk = Talk::opened(|asked| asked["handFor"] = json!("app"));
    assert_eq!(talk.behind.heard(), [talk.begins("App", "Act")]);
    talk.is_held_to("asks-each-write");
    assert_eq!(talk.judged("a", "look"), "allow");
    assert!(talk.goes("a", "look"));
    assert_eq!(talk.judged("b", "press"), "ask");
    assert!(
        !talk.goes("b", "press"),
        "a rule of the program let it go, and nobody was asked"
    );
    talk.is_let_go("b", "press");
    assert!(!talk.goes("c", "press"), "it is of another call");
    assert!(talk.goes("b", "press"));
    assert!(!talk.goes("b", "press"), "once");
    // Another mode of the program asks nobody, and the door stays shut.
    talk.judged_of("dynamic", "bypassPermissions", "d", "press");
    assert!(!talk.goes("d", "press"));
    talk.is_held_to("follows");
    assert_eq!(
        talk.judged("e", "press"),
        "ask",
        "the turn that runs stays as it was"
    );
}

#[test]
fn a_turn_that_only_reads_looks_and_presses_nothing() {
    let talk = Talk::opened(|_| {});
    talk.is_held_to("reads-only");
    assert_eq!(talk.judged("a", "look"), "allow");
    assert!(talk.goes("a", "look"));
    assert_eq!(talk.judged("b", "press"), "deny");
}

/// The person set that they are asked before every write, and an app is written in like a file.
#[test]
fn every_tool_that_acts_is_asked_about_and_no_other_name_goes() {
    let talk = Talk::opened(|_| {});
    talk.is_held_to("asks-each-write");
    for tool in HandTool::ALL {
        let expected = if tool.acts() { "ask" } else { "allow" };
        assert_eq!(talk.judged(tool.name(), tool.name()), expected, "{tool:?}");
    }
    assert_eq!(talk.judged("z", "drag"), "deny", "it was never offered");
}

/// One left from a turn the person stopped would act in the turn of their next message.
#[test]
fn an_agent_that_the_agent_began_has_no_hand() {
    let talk = Talk::opened(|_| {});
    for tool in HandTool::ALL {
        let mut call = report("PreToolUse", tool.name(), tool.name());
        call["agent_id"] = json!("h");
        let answer = talk.desk.answered(0, call).unwrap();
        let decided = &answer["hookSpecificOutput"]["permissionDecision"];
        assert_eq!(decided, "deny", "{tool:?}");
        // Its program may go on where Atlas did not answer in time.
        assert!(!talk.goes(tool.name(), tool.name()), "{tool:?}");
    }
    assert_eq!(talk.judged("own", "press"), "allow");
    assert!(talk.goes("own", "press"));
}

#[test]
fn a_plan_presses_nothing_unasked_and_a_server_that_took_the_name_is_not_used() {
    let talk = Talk::opened(|_| {});
    assert_eq!(talk.judged_of("dynamic", "plan", "a", "press"), "nothing");
    assert!(!talk.goes("a", "press"));
    talk.behind.heard();
    assert_eq!(talk.judged_of("dynamic", "plan", "c", "look"), "allow");
    assert!(talk.goes("c", "look"));
    // So it opens no app that is closed.
    assert_eq!(talk.behind.heard(), ["look Look"]);
    assert_eq!(talk.judged_of("project", "default", "b", "look"), "deny");
}

#[test]
fn a_message_that_is_kept_from_the_hand_opens_no_turn() {
    let talk = Talk::opened(|asked| asked["handFor"] = Value::Null);
    assert_eq!(talk.judged("a", "look"), "allow");
    assert!(!talk.goes("a", "look"));
    assert!(talk.behind.heard().is_empty());
}

#[test]
fn a_stop_ends_the_turn_of_the_hand_also_where_the_agent_cannot_be_stopped() {
    let talk = Talk::opened(|_| {});
    talk.judged("a", "press");
    let terminal = talk.told["terminal"].as_str().unwrap();
    assert!(talk.desk.host.stop(terminal).is_err(), "it draws no line");
    assert_eq!(
        talk.behind.heard(),
        [talk.begins("Person", "Act"), "over".into()]
    );
    assert!(!talk.goes("a", "press"));
}

#[test]
fn the_door_goes_with_the_agent() {
    let talk = Talk::opened(|_| {});
    let entry = talk.desk.seen(0)["servers"]["mcpServers"][SERVER].clone();
    let socket = PathBuf::from(entry["args"][1].as_str().unwrap());
    assert!(socket.exists());
    talk.desk.leaves(0);
    until("no door", || !socket.exists());
    assert_eq!(
        talk.behind.heard(),
        [
            talk.begins("Person", "Act"),
            "over".into(),
            "the run ended".into()
        ]
    );
}

/// Whether the run that `change` makes of a plain one gets the hand, in `folder`.
fn has_hand(app: &OfTheApp, folder: &Path, change: impl FnOnce(&mut Value)) -> bool {
    let mut asked = json!({
        "id": Uuid::nil().to_string(), "folder": folder, "program": "claude-code",
        "run": { "kind": "in-the-folder" }, "conversation": { "kind": "new" }, "message": "one",
        "instructions": null, "atlasServer": { "kind": "nobody" }, "connectors": [],
        "mode": "asks", "model": null, "limit": "follows", "limitOfTalk": "follows",
        "mayHaveHand": true, "handFor": "person",
        "panel": { "kind": "of-the-folder" }, "keepsAsking": false,
    });
    change(&mut asked);
    let asked: TalkOpenInput = serde_json::from_value(asked).unwrap();
    let place = PlaceOfRun::Folder(folder.to_owned());
    let of = OfOpening {
        id: Uuid::nil(),
        conversation: Uuid::nil(),
        account: None,
        in_use: &folders_of(&asked, ListMoment::now()),
    };
    matches!(PanelHand::of(app, &asked, &place, of), HandOfRun::Given(..))
}

#[test]
fn only_a_talk_of_claude_code_that_may_have_the_hand_gets_it() {
    let folder = TestFolder::canonical("panel-hand");
    let app = OfTheApp {
        hand: Behind::default().hand(),
        ..nothing_of_the_app()
    };
    let has = |change: &dyn Fn(&mut Value)| has_hand(&app, &folder, change);
    assert!(has(&|_| {}));
    assert!(!has(&|asked| asked["mayHaveHand"] = json!(false)));
    assert!(!has(&|asked| asked["program"] = json!("codex")));
    for run in [
        json!({ "kind": "on-a-fix", "fix": "f1" }),
        json!({ "kind": "without-tools" }),
        json!({ "kind": "of-a-round", "mayChange": "nothing" }),
    ] {
        assert!(!has(&|asked| asked["run"] = run.clone()), "{run}");
    }
    assert!(!has_hand(&nothing_of_the_app(), &folder, |_| {}));
    let taken = OfTheApp {
        file_naming: Box::new(|name, folder, _| (name == SERVER).then(|| folder.join(".mcp.json"))),
        ..app
    };
    assert!(
        !has_hand(&taken, &folder, |_| {}),
        "another server has the name"
    );
}

/// The page says why there is none, and an answer that was lost is told again.
#[test]
fn an_opening_tells_whether_its_agent_has_the_hand() {
    let told = |asked: &mut dyn FnMut(&mut Value)| Talk::opened(asked).told["hand"].clone();
    assert_eq!(told(&mut |_| {}), json!({ "kind": "given" }));
    let none = told(&mut |asked| asked["mayHaveHand"] = json!(false));
    assert_eq!(none, json!({ "kind": "none" }));
}

/// Only the conversation that goes on tells on which account it runs.
#[test]
fn another_server_of_the_name_is_looked_for_in_the_account_of_the_conversation_too() {
    let mut desk = PanelDesk::new();
    desk.reads.app = Arc::new(OfTheApp {
        hand: Behind::default().hand(),
        file_naming: Box::new(|_, _, account| Some(account?.join(".claude.json"))),
        ..nothing_of_the_app()
    });
    let first = desk.new_talk();
    let told = desk.opens(&first).unwrap();
    assert_eq!(told["hand"], json!({ "kind": "given" }));
    let terminal = &told["terminal"];
    let is_answered = |view: &TalkView| view.stands == TalkStanding::Answered;
    desk.waits("an answer", terminal, is_answered);
    let told = desk.opens(&desk.going_on(&first)).unwrap();
    let account = desk.vault().with_file_name("home").join(".claude");
    let file = account.join(".claude.json");
    assert_eq!(told["hand"], json!({ "kind": "name-taken", "file": file }));
}

#[test]
fn no_connector_takes_the_name_of_the_hand() {
    let desk = PanelDesk::new();
    let named = |name: &str| {
        let mut asked = desk.new_talk();
        asked["connectors"] = desk.has_connectors(&[json!({ "name": name })]);
        check(&serde_json::from_value(asked).unwrap())
    };
    assert!(named("atlas-handy").is_ok() && named("my-atlas-hand").is_ok());
    for taken in [
        "atlas-hand",
        "Atlas hand",
        "atlas-hand_",
        "atlas-hand__look",
        "atlas.hand-two",
    ] {
        let refused = matches!(named(taken), Err(TalkOpenFailure::ConnectorNameTaken));
        assert!(refused, "{taken}");
    }
}
