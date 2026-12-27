use std::io::{BufRead as _, BufReader, Read as _, Write as _};
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{KernelProcesses, Processes as _};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::{
    AllowedCall, AnswersTurn, AskedBy, Cancelled, ConversationKey, Door, OpenDoor, Reach, Road,
    ToolAnswer, ToolCall, ToolSpec, Turn,
};

const LONG_ENOUGH: Duration = Duration::from_secs(20);

#[derive(Debug, PartialEq)]
enum Heard {
    Begins(Uuid),
    Over(Uuid),
    RunEnded(ConversationKey),
    Call(Uuid, Reach, String),
    CancelledInTheMiddle,
    Refused(Option<ConversationKey>),
}

/// Answers `quick` at once, and `held` once it is let go or cancelled.
struct Desk {
    heard: Mutex<Sender<Heard>>,
    let_go: Cancelled,
}

impl Desk {
    fn hears(&self, heard: Heard) {
        self.heard.lock().unwrap().send(heard).unwrap();
    }
}

impl AnswersTurn for Desk {
    fn tools(&self) -> Vec<ToolSpec> {
        vec![ToolSpec {
            name: "quick",
            description: "Answers",
            input_schema: json!({ "type": "object" }),
        }]
    }

    fn call(&self, turn: &Turn, call: ToolCall, cancelled: &Cancelled) -> ToolAnswer {
        self.hears(Heard::Call(turn.id, turn.may, call.name.clone()));
        assert_ne!(call.name, "broken", "a fault of the desk");
        while call.name == "held" && !self.let_go.is_cancelled() {
            if cancelled.is_cancelled() {
                self.hears(Heard::CancelledInTheMiddle);
                break;
            }
            thread::yield_now();
        }
        ToolAnswer {
            text: call.arguments.to_string(),
            is_error: false,
        }
    }

    fn turn_begins(&self, turn: &Turn) {
        self.hears(Heard::Begins(turn.id));
    }

    fn turn_over(&self, turn: &Turn) {
        self.hears(Heard::Over(turn.id));
    }

    fn run_ended(&self, of: &ConversationKey) {
        self.hears(Heard::RunEnded(*of));
    }

    fn refused_another(&self, of: Option<&ConversationKey>) {
        self.hears(Heard::Refused(of.copied()));
    }
}

struct Opened {
    door: OpenDoor,
    heard: Receiver<Heard>,
    let_go: Cancelled,
}

impl Opened {
    fn new() -> Self {
        let (sender, heard) = channel();
        let let_go = Cancelled::default();
        let desk = Desk {
            heard: Mutex::new(sender),
            let_go: let_go.clone(),
        };
        let door = Door::default().open(Arc::new(desk)).unwrap();
        Self {
            door,
            heard,
            let_go,
        }
    }

    /// A door whose agent is this test, which may then call by itself.
    fn of_this_test() -> Self {
        let opened = Self::new();
        opened.door.belongs_to(this_test());
        opened
    }

    fn hears(&self) -> Heard {
        self.heard.recv_timeout(LONG_ENOUGH).unwrap()
    }

    fn begins(&self, may: Reach) -> Turn {
        let turn = a_turn(may);
        self.door.turn_begins(turn);
        assert_eq!(self.hears(), Heard::Begins(turn.id));
        turn
    }

    /// Lets the next call of this number go.
    fn lets(&self, id: u64, tool: &str) {
        self.door.allow_once(AllowedCall {
            id: id.to_string(),
            call: ToolCall {
                name: tool.to_owned(),
                arguments: json!({ "of": id }),
            },
            may: Reach::Act,
        });
    }
}

static MADE: AtomicU64 = AtomicU64::new(0);

fn a_turn(may: Reach) -> Turn {
    let of = ConversationKey {
        road: Road::Chat,
        id: Uuid::from_u128(7),
    };
    Turn {
        of,
        id: Uuid::from_u128(MADE.fetch_add(1, Ordering::Relaxed).into()),
        by: AskedBy::Person,
        may,
    }
}

fn this_test() -> ProcessKey {
    let own = KernelProcesses.own().unwrap();
    let mut keys = own.iter().map(|process| process.key);
    keys.find(|key| key.pid() == std::process::id()).unwrap()
}

struct Agent {
    writes: UnixStream,
    reads: BufReader<UnixStream>,
}

impl Agent {
    /// Also right after another caller went, when the socket has to come back first.
    fn connect(socket: &Path) -> Self {
        let until = Instant::now() + LONG_ENOUGH;
        let writes = loop {
            match UnixStream::connect(socket) {
                Ok(stream) => break stream,
                Err(error) => assert!(Instant::now() < until, "no socket: {error}"),
            }
            thread::yield_now();
        };
        writes.set_read_timeout(Some(LONG_ENOUGH)).unwrap();
        let reads = BufReader::new(writes.try_clone().unwrap());
        Self { writes, reads }
    }

    fn says(&mut self, message: &Value) {
        writeln!(self.writes, "{message}").unwrap();
    }

    fn calls(&mut self, id: u64, tool: &str) {
        let meta = json!({ "claudecode/toolUseId": id.to_string() });
        let params = json!({ "name": tool, "arguments": { "of": id }, "_meta": meta });
        self.says(&json!({ "id": id, "method": "tools/call", "params": params }));
    }

    fn reads(&mut self) -> Value {
        let mut line = String::new();
        self.reads.read_line(&mut line).unwrap();
        serde_json::from_str(&line).unwrap()
    }

    fn is_answered(&mut self, id: u64, method: &str) {
        self.says(&json!({ "id": id, "method": method }));
        let answer = self.reads();
        assert_eq!(answer["id"], id);
        assert!(answer.get("result").is_some(), "{answer}");
    }

    fn is_let_go(&mut self) -> bool {
        matches!(self.reads.read(&mut [0]), Ok(0) | Err(_))
    }
}

/// A shell whose own child joins its input and output to the socket, as an agent's server does.
struct Below(Child);

impl Below {
    fn connecting(socket: &Path) -> Self {
        let mut shell = Command::new("/bin/sh");
        shell
            .args(["-c", "/usr/bin/nc -U \"$0\"; true"])
            .arg(socket)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        Self(shell.spawn().unwrap())
    }

    fn key(&self) -> ProcessKey {
        ProcessKey::of_child(&self.0).unwrap()
    }
}

impl Drop for Below {
    fn drop(&mut self) {
        drop(self.0.stdin.take());
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[test]
fn a_process_below_the_agent_is_answered() {
    let opened = Opened::new();
    let mut agent = Below::connecting(opened.door.socket());
    opened.door.belongs_to(agent.key());
    let listing = json!({ "id": 1, "method": "tools/list" });
    writeln!(agent.0.stdin.as_mut().unwrap(), "{listing}").unwrap();
    let mut line = String::new();
    let mut reads = BufReader::new(agent.0.stdout.take().unwrap());
    reads.read_line(&mut line).unwrap();
    let answer: Value = serde_json::from_str(&line).unwrap();
    assert_eq!(answer["result"]["tools"][0]["name"], "quick");
}

#[test]
fn a_process_beside_the_agent_is_refused_and_told_of() {
    let opened = Opened::new();
    let agent = Below::connecting(Path::new("/nowhere"));
    opened.door.belongs_to(agent.key());
    let mut beside = Agent::connect(opened.door.socket());
    assert!(beside.is_let_go());
    assert_eq!(opened.hears(), Heard::Refused(None));

    let turn = opened.begins(Reach::Act);
    let mut again = Agent::connect(opened.door.socket());
    assert!(again.is_let_go(), "the door goes on listening");
    assert_eq!(opened.hears(), Heard::Refused(Some(turn.of)));
}

#[test]
fn a_second_connection_is_refused_while_the_first_lives() {
    let opened = Opened::new();
    let socket = opened.door.socket();
    let mut first = Agent::connect(socket);
    let mut second = Agent::connect(socket);
    opened.door.belongs_to(this_test());
    first.is_answered(1, "ping");
    assert!(second.is_let_go());
    assert_eq!(opened.hears(), Heard::Refused(None));
    assert!(UnixStream::connect(socket).is_err());
    first.is_answered(2, "ping");
}

#[test]
fn the_socket_comes_back_when_the_agent_starts_its_servers_anew() {
    let opened = Opened::of_this_test();
    let turn = opened.begins(Reach::Act);
    let mut first = Agent::connect(opened.door.socket());
    first.is_answered(1, "initialize");
    opened.lets(2, "held");
    first.calls(2, "held");
    assert_eq!(
        opened.hears(),
        Heard::Call(turn.id, Reach::Act, "held".into())
    );
    drop(first);
    assert_eq!(opened.hears(), Heard::CancelledInTheMiddle);

    let mut second = Agent::connect(opened.door.socket());
    second.is_answered(1, "initialize");
    opened.lets(2, "quick");
    second.calls(2, "quick");
    assert_eq!(
        second.reads()["result"]["content"][0]["text"],
        r#"{"of":2}"#
    );
}

#[test]
fn a_call_outside_a_turn_never_reaches_the_desk() {
    let opened = Opened::of_this_test();
    let mut agent = Agent::connect(opened.door.socket());
    let is_refused = |agent: &mut Agent| {
        agent.calls(1, "quick");
        let answer = agent.reads();
        assert_eq!(answer["result"]["isError"], true);
        let text = answer["result"]["content"][0]["text"].as_str().unwrap();
        assert_eq!(text.lines().next(), Some(crate::NO_TURN));
    };
    is_refused(&mut agent);
    let turn = opened.begins(Reach::Act);
    opened.door.turn_over();
    assert_eq!(opened.hears(), Heard::Over(turn.id));
    is_refused(&mut agent);
    drop(opened.door);
    assert_eq!(opened.heard.recv(), Ok(Heard::RunEnded(turn.of)));
    assert!(opened.heard.recv().is_err(), "nothing more was heard");
}

#[test]
fn the_desk_hears_that_one_turn_is_over_before_the_next_begins_and_before_its_calls() {
    let opened = Opened::of_this_test();
    let mut agent = Agent::connect(opened.door.socket());
    let first = opened.begins(Reach::Act);
    let second = a_turn(Reach::Look);
    opened.door.turn_begins(second);
    opened.lets(1, "quick");
    agent.calls(1, "quick");
    let heard = [(); 3].map(|()| opened.hears());
    let call = Heard::Call(second.id, Reach::Look, "quick".into());
    assert_eq!(
        heard,
        [Heard::Over(first.id), Heard::Begins(second.id), call]
    );
    opened.door.turn_over();
    opened.door.turn_over();
    drop(opened.door);
    assert_eq!(opened.heard.recv(), Ok(Heard::Over(second.id)));
    assert_eq!(opened.heard.recv(), Ok(Heard::RunEnded(second.of)));
    assert!(opened.heard.recv().is_err(), "a turn is over once");
}

/// Whatever else runs below the agent comes in by its door as well, and nobody has judged its calls.
#[test]
fn a_call_nobody_let_go_is_refused_in_every_turn_and_an_allow_can_hold_a_call_to_less() {
    let opened = Opened::of_this_test();
    let mut agent = Agent::connect(opened.door.socket());
    for may in [Reach::Act, Reach::ActOnceAllowed, Reach::Look] {
        opened.door.turn_begins(a_turn(may));
        agent.calls(1, "quick");
        assert_eq!(agent.reads()["result"]["isError"], true, "{may:?}");
    }
    drop(opened);

    let opened = Opened::of_this_test();
    let mut agent = Agent::connect(opened.door.socket());
    let turn = opened.begins(Reach::Act);
    opened.door.allow_once(AllowedCall {
        id: "1".to_owned(),
        call: ToolCall {
            name: "quick".to_owned(),
            arguments: json!({ "of": 1 }),
        },
        may: Reach::Look,
    });
    agent.calls(1, "quick");
    let call = Heard::Call(turn.id, Reach::Look, "quick".into());
    assert_eq!(opened.hears(), call);
}

#[test]
fn a_call_that_waits_holds_nothing_else_up() {
    let opened = Opened::of_this_test();
    opened.begins(Reach::Act);
    let mut agent = Agent::connect(opened.door.socket());
    opened.lets(1, "held");
    agent.calls(1, "held");
    agent.is_answered(2, "initialize");
    agent.is_answered(3, "ping");
    opened.lets(4, "quick");
    agent.calls(4, "quick");
    assert_eq!(agent.reads()["id"], 4);
    opened.lets(1, "quick");
    agent.calls(1, "quick");
    assert!(agent.reads().get("error").is_some(), "its id still waits");
    opened.let_go.cancel();
    assert_eq!(agent.reads()["result"]["content"][0]["text"], r#"{"of":1}"#);
}

#[test]
fn a_call_taken_back_tells_the_desk_and_gets_no_answer() {
    let opened = Opened::of_this_test();
    let turn = opened.begins(Reach::Act);
    let mut agent = Agent::connect(opened.door.socket());
    opened.lets(1, "held");
    agent.calls(1, "held");
    assert_eq!(
        opened.hears(),
        Heard::Call(turn.id, Reach::Act, "held".into())
    );
    let given_up = json!({ "method": "notifications/cancelled", "params": { "requestId": 1 } });
    agent.says(&given_up);
    assert_eq!(opened.hears(), Heard::CancelledInTheMiddle);
    agent.is_answered(2, "ping");
}

#[test]
fn the_end_of_a_turn_ends_its_calls_and_answers_them() {
    let opened = Opened::of_this_test();
    let turn = opened.begins(Reach::Act);
    let mut agent = Agent::connect(opened.door.socket());
    opened.lets(1, "held");
    agent.calls(1, "held");
    assert_eq!(
        opened.hears(),
        Heard::Call(turn.id, Reach::Act, "held".into())
    );
    opened.door.turn_over();
    let mut heard = [opened.hears(), opened.hears()];
    // Two threads tell them, so either may come first.
    heard.sort_by_key(|heard| *heard == Heard::CancelledInTheMiddle);
    assert_eq!(heard, [Heard::Over(turn.id), Heard::CancelledInTheMiddle]);
    assert_eq!(agent.reads()["id"], 1);
}

#[test]
fn a_call_that_breaks_its_answerer_is_answered_all_the_same() {
    let opened = Opened::of_this_test();
    opened.begins(Reach::Act);
    let mut agent = Agent::connect(opened.door.socket());
    opened.lets(1, "broken");
    agent.calls(1, "broken");
    assert!(agent.reads().get("error").is_some());
    agent.is_answered(2, "ping");
}

#[test]
fn closing_the_door_lets_the_agent_go_ends_the_turn_and_leaves_no_folder() {
    let opened = Opened::of_this_test();
    let folder = opened.door.socket().parent().unwrap().to_path_buf();
    let turn = opened.begins(Reach::Act);
    let mut agent = Agent::connect(opened.door.socket());
    agent.is_answered(1, "ping");
    drop(opened.door);
    assert!(agent.is_let_go());
    assert!(!folder.exists());
    assert_eq!(opened.heard.recv(), Ok(Heard::Over(turn.id)));
    assert_eq!(opened.heard.recv(), Ok(Heard::RunEnded(turn.of)));
    assert!(opened.heard.recv().is_err());
}

#[test]
fn a_turn_is_narrowed_in_the_middle_of_a_call_that_goes_on_and_never_widened() {
    let opened = Opened::of_this_test();
    opened.door.narrows(Reach::Look);
    let turn = opened.begins(Reach::Act);
    let mut agent = Agent::connect(opened.door.socket());
    opened.lets(1, "held");
    agent.calls(1, "held");
    assert_eq!(
        opened.hears(),
        Heard::Call(turn.id, Reach::Act, "held".into())
    );
    opened.door.narrows(Reach::ActOnceAllowed);
    agent.calls(2, "quick");
    let refused = agent.reads();
    assert_eq!(
        (&refused["id"], &refused["result"]["isError"]),
        (&json!(2), &json!(true))
    );
    opened.door.narrows(Reach::Look);
    opened.door.narrows(Reach::Act);
    opened.lets(3, "quick");
    agent.calls(3, "quick");
    assert_eq!(
        opened.hears(),
        Heard::Call(turn.id, Reach::Look, "quick".into())
    );
    assert_eq!(agent.reads()["id"], 3);
    opened.let_go.cancel();
    assert_eq!(agent.reads()["id"], 1, "it was not given up");
}
