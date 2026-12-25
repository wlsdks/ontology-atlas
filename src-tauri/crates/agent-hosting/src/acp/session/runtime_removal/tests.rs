use super::*;
use crate::acp::session::kept_allows::KeptAllows;
use crate::acp::session::registry::NewSession;
use crate::acp::session::requests::Message;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

const CLAUDE: &str = "claude-acp";

fn register(sessions: &AcpSessions, id: &str, runtime_id: &str, pid: u32) {
    let session = NewSession {
        runtime_id: runtime_id.to_string(),
        key: ProcessKey::fixture(pid),
        page: sessions.page_of("main"),
        held_by: super::super::registry::HeldBy::Page,
        vault_root: PathBuf::from("/work").join(id),
        fix: None,
        kept_allows: KeptAllows::None,
    };
    sessions
        .insert_session(id.to_string(), session, tokio::io::sink())
        .expect("a registered session");
}

fn page_asks(sessions: &AcpSessions, id: &str, method: &str) {
    let line = format!(r#"{{"jsonrpc":"2.0","id":1,"method":"{method}","params":{{}}}}"#);
    sessions
        .page_sending(id, &Message::read(&line))
        .expect("a page line");
}

fn agent_says(sessions: &AcpSessions, id: &str, line: &str) {
    sessions.hears(id, line, |_| Ok(())).expect("an agent line");
}

fn agent_answers(sessions: &AcpSessions, id: &str) {
    agent_says(sessions, id, r#"{"jsonrpc":"2.0","id":1,"result":null}"#);
}

fn busy_in(sessions: &AcpSessions, id: &str) -> bool {
    match sessions.hold_for_removal(CLAUDE) {
        Ok(_) => false,
        Err(busy) => {
            assert_eq!(busy.folder, PathBuf::from("/work").join(id));
            true
        }
    }
}

/// A conversation counts from its start until the agent opened it, while it works, and while it
/// waits for the person. Another agent's never counts.
#[test]
fn a_chat_that_starts_works_or_waits_refuses_the_removal() {
    let sessions = AcpSessions::default();
    register(&sessions, "other", "codex-acp", 1);
    assert!(!busy_in(&sessions, "other"));

    let start = sessions.begin_start(CLAUDE, PathBuf::from("/work/a"));
    assert!(busy_in(&sessions, "a"), "asked for, no process yet");
    register(&sessions, "a", CLAUDE, 2);
    drop(start);
    assert!(busy_in(&sessions, "a"), "the agent has not opened it");
    for opens in ["session/new", "session/load"] {
        page_asks(&sessions, "a", opens);
        assert!(busy_in(&sessions, "a"), "{opens} is not answered");
        agent_answers(&sessions, "a");
        assert!(!busy_in(&sessions, "a"));
    }

    page_asks(&sessions, "a", "session/prompt");
    assert!(busy_in(&sessions, "a"), "it works");
    agent_answers(&sessions, "a");
    assert!(!busy_in(&sessions, "a"));

    agent_says(
        &sessions,
        "a",
        r#"{"jsonrpc":"2.0","id":7,"method":"session/request_permission","params":{}}"#,
    );
    assert!(busy_in(&sessions, "a"), "it waits for the person");
}

/// A start that failed before it had a process no longer stands in the way.
#[test]
fn a_start_that_failed_is_over() {
    let sessions = AcpSessions::default();
    drop(sessions.begin_start(CLAUDE, PathBuf::from("/work/a")));
    assert!(!busy_in(&sessions, "a"));
}

#[test]
fn idle_chats_of_the_runtime_are_ended_and_no_others() {
    let sessions = AcpSessions::default();
    for (id, runtime_id, pid) in [("a", CLAUDE, 1), ("b", CLAUDE, 2), ("c", "codex-acp", 3)] {
        register(&sessions, id, runtime_id, pid);
        page_asks(&sessions, id, "session/new");
        agent_answers(&sessions, id);
    }
    let ended = Mutex::new(Vec::new());
    let mut hold = sessions.hold_for_removal(CLAUDE).expect("all are idle");
    hold.end_idle_chats_with(|key| {
        ended.lock().expect("the list").push(key.pid());
        Ok(())
    })
    .expect("both ended");
    let mut ended = ended.into_inner().expect("the list");
    ended.sort_unstable();
    assert_eq!(ended, [1, 2]);
}

/// Started halfway through, a conversation would run on a program and a sign-in being deleted.
#[test]
fn a_start_asked_for_during_the_removal_waits_until_it_is_over() {
    let sessions = AcpSessions::default();
    let hold = sessions.hold_for_removal(CLAUDE).expect("nothing runs");
    let over = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let start = scope.spawn(|| {
            let _start = sessions.begin_start(CLAUDE, PathBuf::from("/work/a"));
            over.load(Ordering::SeqCst)
        });
        drop(sessions.begin_start("codex-acp", PathBuf::from("/work/b")));
        std::thread::sleep(std::time::Duration::from_millis(50));
        over.store(true, Ordering::SeqCst);
        drop(hold);
        assert!(
            start.join().expect("the start"),
            "it did not wait for the removal"
        );
    });
}
