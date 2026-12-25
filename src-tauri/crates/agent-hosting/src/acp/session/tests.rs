#[test]
fn the_adapter_launches_from_app_data_not_the_vault() {
    use std::path::{Path, PathBuf};
    let app_data = PathBuf::from("/private/tmp/atlas-app-support");
    let vault = PathBuf::from("/private/tmp/atlas-vault");
    let command = super::start::adapter_command(Path::new("/bin/echo"), &[], &app_data, &vault);
    assert_eq!(command.get_current_dir(), Some(app_data.as_path()));
    assert!(!command.get_current_dir().unwrap().starts_with(&vault));
}

#[test]
fn an_agent_line_keeps_its_buffer_and_repairs_only_broken_utf8() {
    let bytes = b"{\"jsonrpc\":\"2.0\"}".to_vec();
    let buffer = bytes.as_ptr();
    let line = super::stream::acp_line_text(bytes);
    assert_eq!(line, "{\"jsonrpc\":\"2.0\"}");
    assert_eq!(line.as_ptr(), buffer, "a valid line must not be copied");
    assert_eq!(
        super::stream::acp_line_text(vec![b'a', 0xff, b'b']),
        "a\u{fffd}b"
    );
}

#[test]
fn an_agent_event_names_its_kind_for_the_screen() {
    let json = |event: &super::stream::AcpStreamEvent| serde_json::to_value(event).unwrap();
    assert_eq!(
        json(&super::stream::AcpStreamEvent::Message { line: "{}".into() }),
        serde_json::json!({ "kind": "message", "line": "{}" })
    );
    assert_eq!(
        json(&super::stream::AcpStreamEvent::Exit { code: Some(1) }),
        serde_json::json!({ "kind": "exit", "code": 1 })
    );
    assert_eq!(
        json(&super::stream::AcpStreamEvent::Notice {
            message: "npx-download-done".into()
        }),
        serde_json::json!({ "kind": "notice", "message": "npx-download-done" })
    );
}

#[test]
fn a_logged_line_is_trimmed_and_capped() {
    assert_eq!(
        super::stream::clip_for_log("  npx: command not found  "),
        "npx: command not found"
    );
    let long = "x".repeat(super::stream::DEAD_SESSION_LOG_CHARS + 50);
    let clipped = super::stream::clip_for_log(&long);
    assert_eq!(
        clipped.chars().count(),
        super::stream::DEAD_SESSION_LOG_CHARS + 1
    );
    assert!(clipped.ends_with('…'));
}

use super::ending::PageGone;
use super::kept_allows::KeptAllows;
#[cfg(unix)]
use super::placement::connected_code_folder;
use super::placement::place_in_session;
use super::registry::{NewSession, Registered, Takes, WindowPage};
use super::send::WRITE_TIMEOUT;
use super::*;
use crate::acp;
use machine_calls::process_key::ProcessKey;
use std::io::Write;
#[cfg(unix)]
use std::path::Path;
use std::path::PathBuf;
#[cfg(unix)]
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Instant;

impl AcpSessions {
    /// Takes a line of the agent, and ends whom it leaves to end.
    pub(super) fn hears(
        &self,
        session_id: &str,
        line: &str,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        let ending = self.agent_said(session_id, line)?;
        self.end_each(ending, terminate)
    }
}

pub(super) struct ControlledWriter {
    gate: Option<(
        std::sync::mpsc::SyncSender<()>,
        std::sync::mpsc::Receiver<()>,
    )>,
    pub(super) bytes: Arc<Mutex<Vec<u8>>>,
}

impl ControlledWriter {
    fn blocked(
        entered: std::sync::mpsc::SyncSender<()>,
        release: std::sync::mpsc::Receiver<()>,
    ) -> Self {
        Self {
            gate: Some((entered, release)),
            bytes: Arc::new(Mutex::new(Vec::new())),
        }
    }

    pub(super) fn recording() -> Self {
        Self {
            gate: None,
            bytes: Arc::new(Mutex::new(Vec::new())),
        }
    }
}

impl Write for ControlledWriter {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        if let Some((entered, release)) = self.gate.take() {
            entered
                .send(())
                .map_err(|_| std::io::Error::other("test-entered-channel-closed"))?;
            release
                .recv()
                .map_err(|_| std::io::Error::other("test-release-channel-closed"))?;
        }
        self.bytes
            .lock()
            .map_err(|_| std::io::Error::other("test-writer-poisoned"))?
            .extend_from_slice(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Past this a send is taken never to return; no send here waits that long.
pub(super) const HANG_DETECTOR: Duration = Duration::from_secs(30);

pub(super) fn send(
    sessions: &AcpSessions,
    session_id: &str,
    line: &str,
    deadline: Duration,
) -> Result<(), String> {
    tauri::async_runtime::block_on(sessions.send_line(session_id, line.to_string(), deadline))
}

fn while_one_session_write_is_blocked<T, F>(action: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(Arc<AcpSessions>) -> T + Send + 'static,
{
    let sessions = Arc::new(AcpSessions::default());
    let (entered_tx, entered_rx) = std::sync::mpsc::sync_channel(1);
    let (release_tx, release_rx) = std::sync::mpsc::sync_channel(1);
    sessions
        .insert(
            "blocked".to_string(),
            11,
            PathBuf::from("/vault-blocked"),
            ControlledWriter::blocked(entered_tx, release_rx),
        )
        .unwrap();
    sessions
        .insert(
            "other".to_string(),
            22,
            PathBuf::from("/vault-other"),
            ControlledWriter::recording(),
        )
        .unwrap();

    let blocked_sessions = Arc::clone(&sessions);
    let blocked =
        std::thread::spawn(move || send(&blocked_sessions, "blocked", "wait", HANG_DETECTOR));
    entered_rx
        .recv_timeout(HANG_DETECTOR)
        .map_err(|err| format!("blocked writer did not start: {err}"))?;

    let (started_tx, started_rx) = std::sync::mpsc::sync_channel(1);
    let (done_tx, done_rx) = std::sync::mpsc::sync_channel(1);
    let action_thread = std::thread::spawn(move || {
        let _ = started_tx.send(());
        let result = action(sessions);
        let _ = done_tx.send(result);
    });
    started_rx
        .recv_timeout(HANG_DETECTOR)
        .map_err(|err| format!("registry action did not start: {err}"))?;
    let outcome = done_rx
        .recv_timeout(Duration::from_millis(250))
        .map_err(|err| format!("registry action waited for blocked stdin: {err}"));

    let _ = release_tx.send(());
    blocked
        .join()
        .map_err(|_| "blocked send thread panicked".to_string())?
        .map_err(|err| format!("blocked send failed: {err}"))?;
    action_thread
        .join()
        .map_err(|_| "registry action thread panicked".to_string())?;
    outcome
}

/// Kills the stand-in agent however the test ends, so a send stuck on it cannot outlive it.
#[cfg(unix)]
struct StandInAgent(std::process::Child);

#[cfg(unix)]
impl Drop for StandInAgent {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// From a press on the lens to what the agent's program reads: `workarounds` writes the words, the page
/// hands them on as they are (`sendPrompt`), and the session carries the line.
#[cfg(unix)]
#[test]
fn the_words_of_a_press_reach_the_program_of_the_agent() {
    let folder = crate::test_folder::TestFolder::plain("acp-press-heard");
    let (repo, fixes) = (folder.join("shop"), folder.join("fixes"));
    let vault = repo.join("docs/ontology");
    for made in [&vault.join("capabilities"), &repo.join("src/cart"), &fixes] {
        std::fs::create_dir_all(made).unwrap();
    }
    test_git_settings::repository(&repo, &test_git_settings::TESTER);
    std::fs::write(
        vault.join("capabilities/cart.md"),
        "---\nslug: capabilities/cart\nkind: capability\ntitle: Run cart\npath: src/cart/open.ts\n---\n",
    )
    .unwrap();
    let late = "requestAnimationFrame(() => input.focus());\n".repeat(2);
    std::fs::write(repo.join("src/cart/open.ts"), late).unwrap();
    for args in [&["add", "."][..], &["commit", "-qm", "start"]] {
        let git = Command::new("git").args(args).current_dir(&repo).output();
        assert!(git.unwrap().status.success(), "git {args:?}");
    }
    let _granted = granted_vault::EnforcedScope::granting(std::slice::from_ref(&vault));
    let started = workarounds::pressed_in(
        &workarounds::fix_worktree::FixStarts::default(),
        fixes,
        vault.to_str().unwrap(),
        "concept:capabilities/cart",
        "focusLater",
    )
    .unwrap();

    let heard = folder.join("heard");
    let mut agent = Command::new("/bin/cat")
        .current_dir(&started.worktree)
        .stdin(Stdio::piped())
        .stdout(std::fs::File::create(&heard).unwrap())
        .spawn()
        .unwrap();
    let sessions = AcpSessions::default();
    let stdin = agent.stdin.take().unwrap();
    let worktree = PathBuf::from(&started.worktree);
    sessions
        .insert("fix".into(), agent.id(), worktree, stdin)
        .unwrap();
    let prompt = serde_json::json!({
        "method": "session/prompt",
        "params": { "prompt": [{ "type": "text", "text": started.brief }] },
    });
    send(&sessions, "fix", &prompt.to_string(), HANG_DETECTOR).unwrap();
    sessions.end_stand_in("fix").unwrap();
    assert!(agent.wait().unwrap().success());

    let heard: serde_json::Value = serde_json::from_slice(&std::fs::read(heard).unwrap()).unwrap();
    let heard = heard["params"]["prompt"][0]["text"].as_str().unwrap();
    assert_eq!(heard, started.brief);
    // A quotation mark, a line feed and a place counted in the commit, so an empty brief fails here.
    for said in [
        "workarounds in \"Run cart\".",
        "\n- `src/cart/open.ts:2` ",
        &started.worktree,
    ] {
        assert!(heard.contains(said), "{said}\n--\n{heard}");
    }
}

#[cfg(unix)]
#[test]
fn a_line_the_agent_never_reads_fails_at_its_deadline_instead_of_blocking() {
    let folder = crate::test_folder::TestFolder::new("acp-send-unread");
    let program = folder.join("agent");
    test_git_settings::write_stand_in(
        &program,
        &format!("while kill -0 {}; do sleep 0.2; done", std::process::id()),
    );
    let mut agent = StandInAgent(
        std::process::Command::new(&program)
            .stdin(Stdio::piped())
            .spawn()
            .expect("the stand-in agent starts"),
    );
    let stdin = agent.0.stdin.take().expect("the agent's stdin");
    let sessions = Arc::new(AcpSessions::default());
    sessions
        .insert(
            "unread".to_string(),
            agent.0.id(),
            PathBuf::from("/vault-unread"),
            stdin,
        )
        .unwrap();
    // Past any pipe buffer (64 KiB on macOS), so only an agent that reads lets it through.
    let line = "x".repeat(1 << 20);

    let (sent_tx, sent_rx) = std::sync::mpsc::channel();
    let sending = Arc::clone(&sessions);
    std::thread::spawn(move || {
        let _ = sent_tx.send(send(&sending, "unread", &line, Duration::from_millis(100)));
    });
    let sent = sent_rx
        .recv_timeout(HANG_DETECTOR)
        .expect("a send to an agent that reads nothing must return");
    assert_eq!(sent, Err(WRITE_TIMEOUT.to_string()));
}

#[cfg(unix)]
#[test]
fn a_program_that_never_reads_ends_while_a_line_waits_at_its_pipe() {
    let mut program = std::process::Command::new("/bin/sleep");
    program.arg("600").stdin(Stdio::piped());
    let (mut agent, key) = agent_setup::agent_process::start(&mut program).unwrap();
    let stdin = agent.stdin.take().expect("the agent's stdin");
    let sessions = Arc::new(AcpSessions::default());
    let vault = PathBuf::from("/vault-unread");
    sessions
        .insert("unread".to_string(), key.pid(), vault, stdin)
        .unwrap();
    // Past any pipe buffer.
    let line = "x".repeat(1 << 20);
    let sending = Arc::clone(&sessions);
    let sent = std::thread::spawn(move || send(&sending, "unread", &line, HANG_DETECTOR));
    std::thread::sleep(Duration::from_millis(100));
    assert!(!sent.is_finished(), "the line went through");

    let begun = Instant::now();
    // As the app does: whoever watches the program collects it.
    let watcher = std::thread::spawn(move || {
        tauri::async_runtime::block_on(agent_setup::agent_process::wait_tree(agent, key))
    });
    assert_eq!(agent_setup::agent_process::terminate_tree(key), Ok(()));
    let _ = watcher.join();
    sent.join().unwrap().unwrap_err();
    assert!(
        begun.elapsed() < Duration::from_secs(5),
        "[R-PROC-4] an end waited for a line at a full pipe: signal by process key"
    );
}

#[test]
fn lines_are_written_in_order_and_one_whose_send_gave_up_is_never_written() {
    let sessions = Arc::new(AcpSessions::default());
    let (entered_tx, entered_rx) = std::sync::mpsc::sync_channel(1);
    let (release_tx, release_rx) = std::sync::mpsc::sync_channel(1);
    let writer = ControlledWriter::blocked(entered_tx, release_rx);
    let written = Arc::clone(&writer.bytes);
    sessions
        .insert("held".to_string(), 33, PathBuf::from("/vault-held"), writer)
        .unwrap();

    let first_sessions = Arc::clone(&sessions);
    let first = std::thread::spawn(move || send(&first_sessions, "held", "first", HANG_DETECTOR));
    entered_rx
        .recv_timeout(HANG_DETECTOR)
        .expect("the writer took the first line");
    assert_eq!(
        send(&sessions, "held", "given-up", Duration::from_millis(1)),
        Err(WRITE_TIMEOUT.to_string()),
        "a line queued behind a held write waits no longer than its deadline"
    );
    let last_sessions = Arc::clone(&sessions);
    let last = std::thread::spawn(move || send(&last_sessions, "held", "last", HANG_DETECTOR));
    release_tx.send(()).unwrap();

    assert_eq!(first.join().unwrap(), Ok(()));
    assert_eq!(last.join().unwrap(), Ok(()));
    assert_eq!(
        String::from_utf8(written.lock().unwrap().clone()).unwrap(),
        "first\nlast\n"
    );
}

struct BrokenPipe;

impl Write for BrokenPipe {
    fn write(&mut self, _buf: &[u8]) -> std::io::Result<usize> {
        Err(std::io::ErrorKind::BrokenPipe.into())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[test]
fn a_failed_write_and_an_unknown_session_answer_with_their_codes() {
    let sessions = AcpSessions::default();
    sessions
        .insert(
            "ended".to_string(),
            44,
            PathBuf::from("/vault-ended"),
            BrokenPipe,
        )
        .unwrap();
    let failed = send(&sessions, "ended", "late", HANG_DETECTOR).unwrap_err();
    assert!(failed.starts_with("write-failed:"), "{failed}");
    assert_eq!(
        send(&sessions, "invented", "line", HANG_DETECTOR),
        Err("session-not-found".to_string())
    );
}

#[test]
fn blocked_send_in_one_session_does_not_block_another_session() {
    let result = while_one_session_write_is_blocked(|sessions| {
        send(&sessions, "other", "still-live", HANG_DETECTOR)
    })
    .expect("another session must not share the blocked stdin lock");
    assert_eq!(result, Ok(()));
}

#[test]
fn blocked_send_does_not_block_stop_take() {
    let result = while_one_session_write_is_blocked(|sessions| sessions.key("blocked"))
        .expect("stop must be able to read the process and break the blocked pipe");
    assert_eq!(result, Ok(Some(ProcessKey::fixture(11))));
}

/// A stop that fails leaves the agent running, so its handle stays: Stop pressed again tries
/// again instead of answering "stopped", and the quit drain still reaches it.
#[test]
fn a_failed_stop_keeps_the_running_agent_registered() {
    let sessions = AcpSessions::default();
    sessions
        .insert(
            "live".to_string(),
            61,
            PathBuf::from("/vault-live"),
            ControlledWriter::recording(),
        )
        .unwrap();
    let refused = |_: ProcessKey| Err("failed to signal process group 61".to_string());
    assert!(sessions.stop("live", refused).is_err());
    assert!(
        sessions.stop("live", refused).is_err(),
        "a second Stop said stopped"
    );
    assert!(sessions.contains("live"));
    assert_eq!(sessions.stop("live", |_| Ok(())), Ok(()));
    assert!(!sessions.contains("live"));
}

/// Discard or Commit stops every agent of the fix, one failure or not, and keeps each it could
/// not stop, so a retry finds it and the worktree is never removed under it.
#[test]
fn ending_a_fix_signals_every_agent_and_keeps_the_ones_that_did_not_stop() {
    use acp::session::fix_scope::fixture::FixFixture;
    let fix = FixFixture::new();
    let sessions = AcpSessions::default();
    for (id, pid) in [("fix-a", 71), ("fix-b", 72)] {
        sessions
            .insert_session(
                id.to_string(),
                NewSession {
                    runtime_id: "claude-acp".to_string(),
                    key: ProcessKey::fixture(pid),
                    page: sessions.page_of("main"),
                    held_by: super::registry::HeldBy::Page,
                    vault_root: fix.worktree.clone(),
                    fix: Some(fix.session()),
                    kept_allows: KeptAllows::None,
                },
                tokio::io::sink(),
            )
            .unwrap();
    }
    let fix_id = sessions.fix_session("fix-a").unwrap().unwrap().fix_id;
    let signalled = std::sync::Mutex::new(Vec::new());
    let one_refuses = |key: ProcessKey| {
        signalled.lock().unwrap().push(key.pid());
        if key.pid() == 71 {
            Err("failed to signal process group 71".to_string())
        } else {
            Ok(())
        }
    };
    assert!(sessions.end_fix_with(&fix_id, one_refuses).is_err());
    let mut signalled_pids = signalled.lock().unwrap().clone();
    signalled_pids.sort_unstable();
    assert_eq!(signalled_pids, vec![71, 72], "a failure skipped the others");
    assert!(sessions.contains("fix-a"), "the live agent was forgotten");
    assert!(!sessions.contains("fix-b"));
    assert_eq!(sessions.end_fix_with(&fix_id, |_| Ok(())), Ok(()));
    assert!(!sessions.contains("fix-a"));
}

/// Three sessions, each with a writer that records, registered under the given windows.
fn sessions_in_windows(rows: &[(&str, u32, &str)]) -> AcpSessions {
    let sessions = AcpSessions::default();
    for &(id, pid, window) in rows {
        sessions
            .insert_session(
                id.to_string(),
                NewSession {
                    runtime_id: "claude-acp".to_string(),
                    key: ProcessKey::fixture(pid),
                    page: sessions.page_of(window),
                    held_by: super::registry::HeldBy::Page,
                    vault_root: PathBuf::from("/vault"),
                    fix: None,
                    kept_allows: KeptAllows::None,
                },
                tokio::io::sink(),
            )
            .unwrap();
    }
    sessions
}

fn request(id: &str, method: &str) -> String {
    format!(r#"{{"jsonrpc":"2.0","id":{id},"method":"{method}","params":{{}}}}"#)
}

fn response(id: &str) -> String {
    format!(r#"{{"jsonrpc":"2.0","id":{id},"result":null}}"#)
}

fn ended_pids(ended: &Mutex<Vec<u32>>) -> Vec<u32> {
    let mut pids = ended.lock().unwrap().clone();
    pids.sort_unstable();
    pids
}

/// A reloaded page answers nothing more. Its agent that waits on an answer is ended at once;
/// the one still working on a prompt runs on until it next asks; another window's agent is
/// untouched.
#[test]
fn a_reload_ends_the_waiting_agent_and_the_working_one_when_it_next_asks() {
    let sessions = sessions_in_windows(&[
        ("waiting", 81, "main"),
        ("working", 82, "main"),
        ("elsewhere", 83, "second"),
    ]);
    let ended = Mutex::new(Vec::new());
    let record = |key: ProcessKey| {
        ended.lock().unwrap().push(key.pid());
        Ok(())
    };
    let ask = |session: &str, id: &str| {
        sessions.hears(session, &request(id, "session/request_permission"), record)
    };

    for session in ["waiting", "working"] {
        let prompt = request("1", "session/prompt");
        assert_eq!(send(&sessions, session, &prompt, HANG_DETECTOR), Ok(()));
    }
    ask("waiting", "0").unwrap();
    ask("working", r#""fs-1""#).unwrap();
    ask("elsewhere", "4").unwrap();
    assert_eq!(
        send(&sessions, "working", &response(r#""fs-1""#), HANG_DETECTOR),
        Ok(())
    );
    assert_eq!(
        send(&sessions, "waiting", &response(r#""0""#), HANG_DETECTOR),
        Ok(()),
        "a string id answers no numeric request"
    );
    sessions
        .hears(
            "working",
            r#"{"jsonrpc":"2.0","method":"session/update","params":{}}"#,
            record,
        )
        .unwrap();

    let ending = sessions.orphan_window("main", PageGone::Reloaded).unwrap();
    assert_eq!(sessions.end_each(ending, record), Ok(()));
    assert_eq!(ended_pids(&ended), vec![81]);
    assert!(!sessions.contains("waiting"));
    assert!(sessions.contains("working"), "a working agent was ended");
    assert!(sessions.contains("elsewhere"));

    ask("working", "2").unwrap();
    assert_eq!(ended_pids(&ended), vec![81, 82]);
    assert!(!sessions.contains("working"));
    assert!(
        sessions.contains("elsewhere"),
        "another window's agent ended"
    );
}

/// No page reattaches to a session, so one with no prompt in flight would idle until quit: a
/// reload ends it, whether it never had a turn or its last turn was answered. Only a session
/// mid-prompt is kept.
#[test]
fn a_reload_ends_an_idle_agent_and_keeps_the_one_mid_prompt() {
    let sessions = sessions_in_windows(&[
        ("never-prompted", 84, "main"),
        ("turn-answered", 85, "main"),
        ("mid-prompt", 86, "main"),
    ]);
    let ended = Mutex::new(Vec::new());
    let record = |key: ProcessKey| {
        ended.lock().unwrap().push(key.pid());
        Ok(())
    };
    for session in ["turn-answered", "mid-prompt"] {
        let prompt = request("7", "session/prompt");
        assert_eq!(send(&sessions, session, &prompt, HANG_DETECTOR), Ok(()));
    }
    sessions
        .hears("turn-answered", &response("7"), record)
        .unwrap();

    let ending = sessions.orphan_window("main", PageGone::Reloaded).unwrap();
    assert_eq!(sessions.end_each(ending, record), Ok(()));
    assert_eq!(ended_pids(&ended), vec![84, 85]);
    assert!(
        sessions.contains("mid-prompt"),
        "an agent mid-turn was ended"
    );
}

#[test]
fn an_agent_the_app_speaks_to_outlives_a_reload_of_its_page_and_not_its_window() {
    let sessions = AcpSessions::default();
    let of_the_app = NewSession {
        runtime_id: "claude-acp".to_string(),
        key: ProcessKey::fixture(87),
        page: sessions.page_of("main"),
        held_by: super::registry::HeldBy::App,
        vault_root: PathBuf::from("/vault"),
        fix: None,
        kept_allows: KeptAllows::None,
    };
    let held = sessions.insert_session("held".to_string(), of_the_app, tokio::io::sink());
    held.unwrap();
    assert_eq!(
        sessions.is_of_a_page("held"),
        Err("session-not-found".to_string()),
        "a page wrote to it, or ended it, past the acts"
    );
    for (gone, ends) in [(PageGone::Reloaded, false), (PageGone::Closed, true)] {
        let ending = sessions.orphan_window("main", gone).unwrap();
        assert_eq!(sessions.end_each(ending, |_| Ok(())), Ok(()));
        assert_eq!(sessions.contains("held"), !ends);
    }
}

/// A closed window has no page to come back, so each of its agents ends at once, waiting or
/// working; another window's agent is untouched. One whose end failed is orphaned, so its next
/// request tries again.
#[test]
fn closing_a_window_ends_its_waiting_and_working_agents_and_no_other() {
    let sessions = sessions_in_windows(&[
        ("waiting", 91, "second"),
        ("working", 92, "second"),
        ("elsewhere", 93, "main"),
    ]);
    let ended = Mutex::new(Vec::new());
    let record = |key: ProcessKey| {
        ended.lock().unwrap().push(key.pid());
        Ok(())
    };
    let prompt = request("1", "session/prompt");
    assert_eq!(send(&sessions, "working", &prompt, HANG_DETECTOR), Ok(()));
    sessions
        .hears("waiting", &request("0", "fs/read_text_file"), record)
        .unwrap();

    let ending = sessions.orphan_window("second", PageGone::Closed).unwrap();
    let refuse_one = |key: ProcessKey| {
        if key.pid() == 92 {
            Err("failed to signal process group 92".to_string())
        } else {
            record(key)
        }
    };
    assert!(sessions.end_each(ending, refuse_one).is_err());
    assert_eq!(ended_pids(&ended), vec![91]);
    assert!(!sessions.contains("waiting"));
    assert!(
        sessions.contains("working"),
        "a failed end forgot the agent"
    );
    assert!(
        sessions.contains("elsewhere"),
        "another window's agent ended"
    );

    sessions
        .hears(
            "working",
            &request("3", "session/request_permission"),
            record,
        )
        .unwrap();
    assert_eq!(
        ended_pids(&ended),
        vec![91, 92],
        "the failed end was not retried"
    );
    assert!(!sessions.contains("working"));
}

/// A page that loads anew holds no agent of the page before it, so it can neither ask for one nor stop it.
#[test]
fn an_orphan_that_works_is_ended_where_every_write_is_to_ask() {
    let sessions = sessions_in_windows(&[("left", 87, "main"), ("other", 88, "second")]);
    for session in ["left", "other"] {
        let prompt = request("1", "session/prompt");
        assert_eq!(send(&sessions, session, &prompt, HANG_DETECTOR), Ok(()));
    }
    assert!(sessions.orphans().unwrap().is_empty());
    let ending = sessions.orphan_window("main", PageGone::Reloaded).unwrap();
    assert!(ending.is_empty(), "it was to end its turn");

    let ended = Mutex::new(Vec::new());
    let record = |key: ProcessKey| {
        ended.lock().unwrap().push(key.pid());
        Ok(())
    };
    let orphans = sessions.orphans().unwrap();
    assert_eq!(sessions.end_each(orphans, record), Ok(()));
    assert_eq!(ended_pids(&ended), vec![87]);
    assert!(sessions.contains("other"));
}

/// An orphan kept for its turn is ended once the agent answers its last prompt: no page will
/// send it another. One with a second prompt still in flight runs on.
#[test]
fn an_orphan_is_ended_when_the_agent_answers_its_last_prompt() {
    let sessions = sessions_in_windows(&[("one-turn", 87, "main"), ("two-turns", 88, "main")]);
    let ended = Mutex::new(Vec::new());
    let record = |key: ProcessKey| {
        ended.lock().unwrap().push(key.pid());
        Ok(())
    };
    for (session, id) in [("one-turn", "1"), ("two-turns", "1"), ("two-turns", "2")] {
        let prompt = request(id, "session/prompt");
        assert_eq!(send(&sessions, session, &prompt, HANG_DETECTOR), Ok(()));
    }
    let ending = sessions.orphan_window("main", PageGone::Reloaded).unwrap();
    assert_eq!(sessions.end_each(ending, record), Ok(()));
    assert_eq!(ended_pids(&ended), Vec::<u32>::new());

    sessions.hears("one-turn", &response("1"), record).unwrap();
    sessions.hears("two-turns", &response("1"), record).unwrap();
    assert_eq!(ended_pids(&ended), vec![87]);
    assert!(
        sessions.contains("two-turns"),
        "an orphan still mid-turn was ended"
    );
    sessions.hears("two-turns", &response("2"), record).unwrap();
    assert_eq!(ended_pids(&ended), vec![87, 88]);
}

/// A start the old page asked for that registers after its window reloaded belongs to no page:
/// it is registered orphaned. A start the new page asks for is its own.
#[test]
fn a_start_that_raced_a_reload_is_registered_orphaned() {
    let sessions = AcpSessions::default();
    let old_page = sessions.page_of("main");
    let ending = sessions.orphan_window("main", PageGone::Reloaded).unwrap();
    assert_eq!(sessions.end_each(ending, |_| Ok(())), Ok(()));
    let register = |id: &str, pid: u32, page: WindowPage| {
        sessions
            .insert_session(
                id.to_string(),
                NewSession {
                    held_by: super::registry::HeldBy::Page,
                    runtime_id: "claude-acp".to_string(),
                    key: ProcessKey::fixture(pid),
                    page,
                    vault_root: PathBuf::from("/vault"),
                    fix: None,
                    kept_allows: KeptAllows::None,
                },
                tokio::io::sink(),
            )
            .unwrap()
    };
    assert_eq!(register("late", 89, old_page), Registered::Orphaned);
    assert_eq!(
        register("fresh", 90, sessions.page_of("main")),
        Registered::Held
    );

    let ended = Mutex::new(Vec::new());
    let record = |key: ProcessKey| {
        ended.lock().unwrap().push(key.pid());
        Ok(())
    };
    for session in ["late", "fresh"] {
        sessions
            .hears(session, &request("0", "session/request_permission"), record)
            .unwrap();
    }
    assert_eq!(
        ended_pids(&ended),
        vec![89],
        "the new page's agent was ended"
    );
}

/// The page reloads while its agent starts: the agent ends, the session goes with it, so Monitor
/// shows no agent that is not there, and the start says what happened, not that ending it failed.
#[cfg(unix)]
#[test]
fn a_start_whose_page_went_leaves_no_agent_and_no_session() {
    let sessions = AcpSessions::default();
    let page = sessions.page_of("main");
    drop(sessions.orphan_window("main", PageGone::Reloaded));
    let mut agent = Command::new("/bin/sleep");
    agent.arg("60");
    let (child, key) = agent_setup::agent_process::start(&mut agent).expect("the agent starts");
    let registered = sessions.insert_session(
        "started".to_string(),
        registry::NewSession {
            held_by: super::registry::HeldBy::Page,
            runtime_id: "claude-acp".to_string(),
            key,
            page,
            vault_root: PathBuf::from("/vault"),
            fix: None,
            kept_allows: KeptAllows::None,
        },
        tokio::io::sink(),
    );
    assert_eq!(registered, Ok(registry::Registered::Orphaned));

    assert_eq!(sessions.end_start("started", child, key), Ok(()));

    assert!(!key.is_running());
    assert!(!sessions.contains("started"));
}

#[test]
fn an_agent_that_starts_while_the_app_quits_is_refused_and_waited_for() {
    let sessions = AcpSessions::default();
    let page = sessions.page_of("main");
    let looks = sessions.begin_start("claude-acp", PathBuf::from("/vault"));
    let runs = sessions.begin_start("claude-acp", PathBuf::from("/vault"));
    assert_eq!(runs.may_run(), Ok(()));

    assert!(sessions.drain_keys().unwrap().is_empty());
    let session = NewSession {
        held_by: super::registry::HeldBy::App,
        runtime_id: "claude-acp".to_string(),
        key: ProcessKey::fixture(91),
        page,
        vault_root: PathBuf::from("/vault"),
        fix: None,
        kept_allows: KeptAllows::None,
    };
    let late = sessions.insert_session("late".to_string(), session, tokio::io::sink());
    assert_eq!(late, Err("app-quits".to_string()), "nothing would end it");
    assert!(!sessions.contains("late"));
    assert!(
        !sessions.starts_are_over(Duration::ZERO),
        "its own start still ends it"
    );

    drop(runs);
    assert!(
        sessions.starts_are_over(Duration::ZERO),
        "the other runs no program"
    );
    assert_eq!(looks.may_run(), Err("app-quits".to_string()));
}

#[test]
fn the_two_events_of_a_quit_wait_for_a_start_within_one_limit() {
    let sessions = AcpSessions::default();
    let stuck = sessions.begin_start("claude-acp", PathBuf::from("/vault"));
    assert_eq!(stuck.may_run(), Ok(()));
    assert!(sessions.drain_keys().unwrap().is_empty());

    let limit = Duration::from_secs(20);
    let first_event = Instant::now().checked_sub(limit).unwrap();
    sessions.map().unwrap().takes = Takes::NoneSince(first_event);
    let second_event = Instant::now();
    assert!(sessions.drain_keys().unwrap().is_empty());
    assert!(!sessions.starts_are_over(limit), "it runs still");
    assert!(
        second_event.elapsed() < limit,
        "it was given its time again"
    );
}

/// The real stdout reader records an agent's request before it hands the line to the page, so
/// an answer can never arrive ahead of its record.
#[test]
fn the_stdout_reader_records_a_request_before_the_page_sees_it() {
    let app = tauri::test::mock_app();
    app.manage(AcpSessions::default());
    app.state::<AcpSessions>()
        .insert(
            "pumped".to_string(),
            101,
            PathBuf::from("/vault"),
            ControlledWriter::recording(),
        )
        .unwrap();
    let observer = app.handle().clone();
    let (seen_tx, seen_rx) = std::sync::mpsc::channel();
    let page = tauri::ipc::Channel::new(move |_line| {
        let recorded = observer
            .state::<AcpSessions>()
            .handle("pumped")
            .ok()
            .flatten()
            .is_some_and(|handle| !handle.exchange().unanswered.is_empty());
        let _ = seen_tx.send(recorded);
        Ok(())
    });
    let stdout = std::io::Cursor::new(format!("{}\n", request("9", "session/request_permission")));
    let reading = super::stream::pass_lines(
        page,
        stdout,
        |line| super::stream::AcpStreamEvent::Message { line },
        super::stream::LineWatch::Requests {
            app: app.handle().clone(),
            session_id: "pumped".to_string(),
        },
    );
    tauri::async_runtime::block_on(reading);
    assert_eq!(
        seen_rx.recv_timeout(HANG_DETECTOR),
        Ok(true),
        "the page saw the request before it was recorded"
    );
}

#[test]
fn blocked_send_does_not_delay_child_exit_cleanup() {
    let result = while_one_session_write_is_blocked(|sessions| sessions.remove("blocked"))
        .expect("child exit cleanup must not wait for stdin");
    assert_eq!(result, Ok(()));
}

#[test]
fn blocked_send_does_not_delay_shutdown_drain() {
    let result = while_one_session_write_is_blocked(|sessions| sessions.drain_keys())
        .expect("shutdown must collect processes without waiting for stdin");
    let mut pids: Vec<u32> = result.unwrap().into_iter().map(ProcessKey::pid).collect();
    pids.sort_unstable();
    assert_eq!(pids, vec![11, 22]);
}

#[test]
fn a_path_is_placed_by_the_registered_session_root_and_nowhere_for_an_unknown_session() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-session-root");
    let vault = base.join("vault");
    let outside = base.join("outside.md");
    std::fs::create_dir_all(&vault).unwrap();
    std::fs::write(&outside, "outside").unwrap();

    let sessions = AcpSessions::default();
    sessions
        .insert(
            "bound-session".to_string(),
            33,
            confined_files::verbatim::canonicalize(&vault).unwrap(),
            ControlledWriter::recording(),
        )
        .unwrap();

    assert_eq!(
        place_in_session(
            &sessions,
            &workarounds::fix_worktree::FixStarts::default(),
            "bound-session",
            vault.join("inside.md").to_str()
        ),
        turn_judge::Placed::InVault
    );
    assert_eq!(
        place_in_session(
            &sessions,
            &workarounds::fix_worktree::FixStarts::default(),
            "bound-session",
            outside.to_str()
        ),
        turn_judge::Placed::Elsewhere
    );
    assert_eq!(
        place_in_session(
            &sessions,
            &workarounds::fix_worktree::FixStarts::default(),
            "caller-invented-session",
            outside.to_str()
        ),
        turn_judge::Placed::Elsewhere,
        "an unregistered session must not auto-allow any path"
    );
}

#[test]
fn a_fix_session_allows_its_own_folder_and_asks_for_everything_else() {
    use acp::session::fix_scope::fixture::FixFixture;
    use turn_judge::Placed;
    let fix = FixFixture::new();
    let sessions = AcpSessions::default();
    sessions
        .insert_session(
            "fix-session".to_string(),
            NewSession {
                runtime_id: "claude-acp".to_string(),
                key: ProcessKey::fixture(34),
                page: sessions.page_of("main"),
                held_by: super::registry::HeldBy::Page,
                vault_root: fix.worktree.clone(),
                fix: Some(fix.session()),
                kept_allows: KeptAllows::None,
            },
            tokio::io::sink(),
        )
        .unwrap();
    let verdict = |path: &std::path::Path| {
        place_in_session(&sessions, &fix.starts, "fix-session", path.to_str())
    };
    assert_eq!(verdict(&fix.worktree.join("app.ts")), Placed::FixWorktree);
    // The check's worktree is the checking conversation's, not this one's.
    assert_eq!(verdict(&fix.base.join("app.ts")), Placed::Elsewhere);
    assert_eq!(verdict(&fix.checkout.join("app.ts")), Placed::Elsewhere);
    assert_eq!(verdict(&fix.elsewhere.join("a.md")), Placed::Elsewhere);
    // Discarded, the fix allows nothing more.
    fix.remove_worktree_with_git();
    assert_eq!(verdict(&fix.worktree.join("app.ts")), Placed::Elsewhere);
}

#[test]
fn a_session_without_a_fix_never_gets_the_fix_verdict() {
    use acp::session::fix_scope::fixture::FixFixture;
    use turn_judge::Placed;
    let fix = FixFixture::new();
    let sessions = AcpSessions::default();
    sessions
        .insert(
            "vault-session".to_string(),
            35,
            fix.elsewhere.clone(),
            ControlledWriter::recording(),
        )
        .unwrap();
    assert!(matches!(sessions.fix_session("vault-session"), Ok(None)));
    assert_eq!(
        place_in_session(
            &sessions,
            &workarounds::fix_worktree::FixStarts::default(),
            "vault-session",
            fix.worktree.join("app.ts").to_str()
        ),
        Placed::Elsewhere
    );
    assert_eq!(
        place_in_session(
            &sessions,
            &workarounds::fix_worktree::FixStarts::default(),
            "vault-session",
            fix.elsewhere.join("inside.md").to_str()
        ),
        Placed::InVault
    );
}

// Binding resolution is Unix-only, as for Harness; elsewhere every file asks.
#[cfg(unix)]
#[test]
fn the_code_folder_is_the_one_granted_binding_and_nothing_else() {
    use granted_vault::{EnforcedScope, grant_source_root};
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-code-binding");
    std::fs::create_dir_all(base.join("vault/.ontology-atlas")).unwrap();
    std::fs::create_dir_all(base.join("repo")).unwrap();
    std::fs::create_dir_all(base.join("other")).unwrap();
    let base = confined_files::verbatim::canonicalize(&base).unwrap();
    let (vault, repo, other) = (base.join("vault"), base.join("repo"), base.join("other"));
    let bind = |rows: &[(&str, &Path)]| {
        let bindings: Vec<serde_json::Value> = rows
            .iter()
            .map(|(slug, root)| {
                let root_text = root.to_string_lossy();
                let id = ::project_source::source_digest(&[b"folder", root_text.as_bytes()]);
                serde_json::json!({"projectSlug": slug, "sourceId": id, "rootPath": root_text, "kind": "folder", "boundAt": "2026-11-24", "receipt": {"projectSlug": slug, "sourceId": id, "sourceKind": "folder"}})
            })
            .collect();
        std::fs::write(
            vault.join(".ontology-atlas/project-sources.json"),
            serde_json::json!({"contractVersion": 1, "bindings": bindings}).to_string(),
        )
        .unwrap();
    };
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));

    bind(&[("project", &repo)]);
    assert_eq!(
        connected_code_folder(&vault),
        None,
        "a folder without a source grant gives none"
    );

    grant_source_root(&repo);
    assert_eq!(
        connected_code_folder(&vault),
        Some(repo.clone()),
        "the one granted binding is the code folder"
    );

    grant_source_root(&other);
    bind(&[("project", &repo), ("second", &other)]);
    assert_eq!(
        connected_code_folder(&vault),
        None,
        "two projects give none"
    );

    bind(&[]);
    assert_eq!(connected_code_folder(&vault), None, "no binding gives none");
}

#[cfg(unix)]
#[test]
fn before_any_binding_the_granted_project_above_an_atlas_vault_is_the_code_folder() {
    use granted_vault::{EnforcedScope, grant_source_root};
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-code-project");
    std::fs::create_dir_all(base.join("product/atlas")).unwrap();
    std::fs::create_dir_all(base.join("plain/notes")).unwrap();
    let base = confined_files::verbatim::canonicalize(&base).unwrap();
    let (project, vault) = (base.join("product"), base.join("product/atlas"));
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));

    assert_eq!(
        connected_code_folder(&vault),
        None,
        "a project that is not a granted source gives none"
    );
    grant_source_root(&project);
    assert_eq!(
        connected_code_folder(&vault),
        Some(project),
        "the granted project the vault sits in is the code folder"
    );
    grant_source_root(&base.join("plain"));
    assert_eq!(
        connected_code_folder(&base.join("plain/notes")),
        None,
        "a vault not named atlas has no project above it"
    );
}

#[test]
fn an_ended_agent_is_told_as_long_as_a_table_of_processes_may_name_it() {
    let sessions = AcpSessions::default();
    let insert = |id: &str, pid| sessions.insert(id.into(), pid, "/work".into(), std::io::sink());
    insert("stopped", 77).unwrap();
    insert("exited", 88).unwrap();
    assert_eq!(sessions.ended_lately(), []);
    sessions.end_stand_in("stopped").unwrap();
    sessions.remove("exited").unwrap();
    let both = [ProcessKey::fixture(77), ProcessKey::fixture(88)];
    assert_eq!(sessions.ended_lately(), both);
    let later = Instant::now() + machine_facts::TABLE_KEPT_FOR;
    assert_eq!(sessions.map().unwrap().ended_lately(later), []);
}
