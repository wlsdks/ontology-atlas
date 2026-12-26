use std::path::Path;

use serde_json::json;

use super::file_naming;

const NAME: &str = "atlas-hand";

#[test]
fn a_server_of_the_same_name_is_found_in_the_folder_and_above_it() {
    let repository = tempfile::tempdir().unwrap();
    let below = repository.path().join("a/b");
    std::fs::create_dir_all(&below).unwrap();
    let file = repository.path().join(".mcp.json");
    let names = |servers: &str| {
        std::fs::write(&file, servers).unwrap();
        file_naming(NAME, &below)
    };
    assert_eq!(file_naming(NAME, &below), None);
    assert_eq!(names(r#"{"mcpServers":{"other":{}}}"#), None);
    assert_eq!(names(&servers_named(NAME)), Some(file.clone()));
    assert_eq!(names("{"), Some(file.clone()), "it may name one");
}

fn servers_named(name: &str) -> String {
    json!({ "mcpServers": { name: { "command": "x" } } }).to_string()
}

#[cfg(target_os = "macos")]
pub(in crate::acp) use with_a_door::{Chat, turn};

#[cfg(target_os = "macos")]
mod with_a_door {
    use std::sync::mpsc::{Receiver, Sender, channel};
    use std::sync::{Arc, Mutex};

    use machine_calls::process_key::ProcessKey;
    use serde_json::{Value, json};
    use turn_door::{
        AnswersTurn, Cancelled, ConversationKey, Door, HandFor, HandOver, Reach, Road, ToolAnswer,
        ToolCall, ToolSpec, Turn,
    };
    use uuid::Uuid;

    use super::super::{HandServer, HandTurn};
    use super::{NAME, Path, servers_named};
    use crate::acp::session::AcpSessions;
    use crate::acp::session::ending::PageGone;
    use crate::acp::session::kept_allows::KeptAllows;
    use crate::acp::session::registry::NewSession;
    use crate::acp::session::test_support::AtOnce;
    use crate::acp::session::tests::{ControlledWriter, HANG_DETECTOR};

    const CONVERSATION: Uuid = Uuid::from_u128(5);

    #[derive(Debug, PartialEq)]
    enum Heard {
        Begins(Turn),
        Over(Turn),
    }

    struct Desk(Mutex<Sender<Heard>>);

    impl AnswersTurn for Desk {
        fn tools(&self) -> Vec<ToolSpec> {
            Vec::new()
        }

        fn call(&self, _: &Turn, _: ToolCall, _: &Cancelled) -> ToolAnswer {
            unreachable!("no agent calls here")
        }

        fn turn_begins(&self, turn: &Turn) {
            self.0.lock().unwrap().send(Heard::Begins(*turn)).unwrap();
        }

        fn turn_over(&self, turn: &Turn) {
            // A test may end before its door does.
            let _ = self.0.lock().unwrap().send(Heard::Over(*turn));
        }

        fn refused_another(&self, _: Option<&ConversationKey>) {}
    }

    /// One chat whose agent was handed a door, and what the desk behind that hears.
    pub(in crate::acp) struct Chat {
        pub(in crate::acp) sessions: AcpSessions,
        heard: Receiver<Heard>,
        written: Arc<Mutex<Vec<u8>>>,
    }

    fn hand_for() -> (HandFor, Receiver<Heard>) {
        let (sender, heard) = channel();
        let desk: Arc<dyn AnswersTurn> = Arc::new(Desk(Mutex::new(sender)));
        let doors = Door::default();
        let hand_for: HandFor = Arc::new(move || {
            let door = doors.open(Arc::clone(&desk)).ok()?;
            let entry = json!({ "name": NAME, "command": "/relay", "args": [], "env": [] });
            Some(HandOver {
                name: NAME,
                entry,
                door,
            })
        });
        (hand_for, heard)
    }

    impl Chat {
        pub(in crate::acp) const ID: &'static str = "talk";

        pub(in crate::acp) fn in_folder(folder: &Path) -> Self {
            let (hand_for, heard) = hand_for();
            let sessions = AcpSessions::default();
            let program = ControlledWriter::recording();
            let written = Arc::clone(&program.bytes);
            let session = NewSession {
                runtime_id: "claude-acp".to_string(),
                key: ProcessKey::fixture(36),
                page: sessions.page_of("main"),
                vault_root: folder.to_path_buf(),
                fix: None,
                kept_allows: KeptAllows::None,
                hand: HandServer::for_agent("claude-acp", folder, Some(&hand_for)),
            };
            sessions
                .insert_session(Self::ID.to_string(), session, AtOnce(program))
                .unwrap();
            Self {
                sessions,
                heard,
                written,
            }
        }

        fn says(&self, message: &Value, turn: Option<HandTurn>) {
            let line = message.to_string();
            let sent = self.sessions.send_line(Self::ID, line, turn, HANG_DETECTOR);
            tauri::async_runtime::block_on(sent).unwrap();
        }

        pub(in crate::acp) fn prompts(&self, id: u64, turn: impl Into<Option<HandTurn>>) {
            let params = json!({ "sessionId": CONVERSATION, "prompt": [] });
            let prompt = json!({ "id": id, "method": "session/prompt", "params": params });
            self.says(&prompt, turn.into());
        }

        fn is_answered(&self, id: u64) {
            let answer = json!({ "id": id, "result": {} }).to_string();
            let _ = self.sessions.agent_said(Self::ID, &answer).unwrap();
        }

        fn begins(&self) -> Turn {
            match self.heard.try_recv().unwrap() {
                Heard::Begins(turn) => turn,
                other @ Heard::Over(_) => panic!("{other:?}"),
            }
        }

        fn hears_nothing(&self) -> bool {
            self.heard.try_recv().is_err()
        }

        fn hears_the_end_of(&self, turn: Turn) -> bool {
            self.heard.try_recv() == Ok(Heard::Over(turn)) && self.hears_nothing()
        }
    }

    pub(in crate::acp) fn turn(limit: &str) -> HandTurn {
        serde_json::from_value(json!({ "limit": limit, "by": "person" })).unwrap()
    }

    #[test]
    fn each_opening_line_names_the_one_door_of_its_process() {
        let chat = Chat::in_folder(Path::new("/"));
        let theirs = json!({ "name": "lamps", "command": "/lamps", "args": [], "env": [] });
        let taken = json!({ "name": NAME, "command": "/other", "args": [], "env": [] });
        for method in ["session/load", "session/new"] {
            let params = json!({ "cwd": "/", "mcpServers": [theirs, taken] });
            chat.says(
                &json!({ "id": 1, "method": method, "params": params }),
                None,
            );
        }
        chat.says(
            &json!({ "id": 2, "method": "session/list", "params": {} }),
            None,
        );
        let written = String::from_utf8(chat.written.lock().unwrap().clone()).unwrap();
        let mut lines = written.lines();
        for _ in 0..2 {
            let line: Value = serde_json::from_str(lines.next().unwrap()).unwrap();
            let ours = json!({ "name": NAME, "command": "/relay", "args": [], "env": [] });
            assert_eq!(line["params"]["mcpServers"], json!([theirs, ours]));
        }
        assert!(!lines.next().unwrap().contains(NAME));
    }

    #[test]
    fn only_claude_takes_it_and_not_beside_a_server_of_the_same_name() {
        let (hand_for, _heard) = hand_for();
        let folder = tempfile::tempdir().unwrap();
        let is_handed =
            |runtime, hand_for| HandServer::for_agent(runtime, folder.path(), hand_for).is_some();
        assert!(is_handed("claude-acp", Some(&hand_for)));
        assert!(!is_handed("codex-acp", Some(&hand_for)));
        assert!(!is_handed("claude-acp", None));
        std::fs::write(folder.path().join(".mcp.json"), servers_named(NAME)).unwrap();
        assert!(!is_handed("claude-acp", Some(&hand_for)));
    }

    #[test]
    fn a_turn_lasts_from_its_prompt_to_the_answer() {
        let chat = Chat::in_folder(Path::new("/"));
        chat.prompts(1, turn("reads-only"));
        let first = chat.begins();
        let of = ConversationKey {
            road: Road::Chat,
            id: CONVERSATION,
        };
        assert_eq!((first.of, first.may), (of, Reach::Look));
        chat.is_answered(7);
        assert!(chat.hears_nothing(), "an answer to something else");
        chat.is_answered(1);
        assert!(chat.hears_the_end_of(first));

        chat.prompts(2, turn("follows"));
        let second = chat.begins();
        assert_eq!(second.may, Reach::Act);
        assert_ne!(second.id, first.id);
        chat.prompts(3, turn("asks-each-write"));
        assert_eq!(chat.heard.try_recv(), Ok(Heard::Over(second)));
        let third = chat.begins();
        chat.is_answered(2);
        assert!(chat.hears_nothing(), "the late answer to an earlier prompt");

        chat.prompts(4, None);
        assert!(chat.hears_the_end_of(third), "a prompt without a turn");
    }

    #[test]
    fn stop_a_page_that_went_and_the_end_of_the_agent_end_the_turn() {
        let chat = Chat::in_folder(Path::new("/"));
        let begins = |id| {
            chat.prompts(id, turn("follows"));
            chat.begins()
        };
        let stopped = begins(1);
        let params = json!({ "sessionId": CONVERSATION });
        chat.says(
            &json!({ "method": "session/cancel", "params": params }),
            None,
        );
        assert!(chat.hears_the_end_of(stopped));
        chat.is_answered(1);
        assert!(chat.hears_nothing());

        let alone = begins(2);
        let ending = chat.sessions.orphan_window("main", PageGone::Reloaded);
        assert!(ending.unwrap().is_empty(), "the agent still works");
        assert!(chat.hears_the_end_of(alone));

        let ended = begins(3);
        chat.sessions.remove(Chat::ID).unwrap();
        assert!(chat.hears_the_end_of(ended));
    }

    #[test]
    fn a_prompt_that_was_not_written_leaves_no_turn_open() {
        let (hand_for, heard) = hand_for();
        let hand = HandServer::for_agent("claude-acp", Path::new("/"), Some(&hand_for)).unwrap();
        drop(hand_for);
        let sessions = AcpSessions::default();
        let session = NewSession {
            runtime_id: "claude-acp".to_string(),
            key: ProcessKey::fixture(36),
            page: sessions.page_of("main"),
            vault_root: "/".into(),
            fix: None,
            kept_allows: KeptAllows::None,
            hand: Some(hand),
        };
        let (closed, _) = tokio::io::duplex(1);
        sessions
            .insert_session(Chat::ID.to_string(), session, closed)
            .unwrap();
        let params = json!({ "sessionId": CONVERSATION, "prompt": [] });
        let prompt = json!({ "id": 1, "method": "session/prompt", "params": params }).to_string();
        let sent = sessions.send_line(Chat::ID, prompt, Some(turn("follows")), HANG_DETECTOR);
        assert!(tauri::async_runtime::block_on(sent).is_err());
        let Ok(Heard::Begins(begun)) = heard.try_recv() else {
            panic!("the desk hears of a turn before its prompt is written");
        };
        assert_eq!(heard.try_recv(), Ok(Heard::Over(begun)));
    }
}
