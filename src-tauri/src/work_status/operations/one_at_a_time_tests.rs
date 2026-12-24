//! What the catalogue answers to each of Running's reads, as the JSON the page receives.
//!
//! They ask this computer's real process list, and one of them starts a stand-in agent the others see.

use std::path::Path;
use std::process::Command;
#[cfg(target_os = "macos")]
use std::process::Stdio;
use std::time::{Duration, Instant};

use act_door::{Catalogue, CatalogueBuilder, Dispatched, Failure};
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{ProcessRecord, Unlisted};
use machine_calls::scripted::{Scripted, ScriptedProcesses};
#[cfg(target_os = "macos")]
use machine_calls::{resources::Usage, scripted::ScriptedUse};
use machine_facts::MachineFacts;
use serde_json::{Value, json};
use tauri::Manager;
use tauri::test::MockRuntime;
use tokio::runtime::{Builder, Runtime};

use super::register;
use crate::acp::session::AcpSessions;
use crate::transports::page::tests::MINT;
use crate::vault::EnforcedScope;
use crate::work_status::running::Running;
use crate::work_status::running::offers_of;
use crate::work_status::start_no_program;
use crate::work_status::{
    agents_for_git, work_status_set_agent_sessions_read, work_status_set_file_pulse,
    work_status_set_load, work_status_set_session_names, work_status_set_steps_read,
};

/// The person's privacy switches, as the page sends them; load's needs the app and waits.
const SWITCHES: [fn(bool); 4] = [
    work_status_set_agent_sessions_read,
    work_status_set_session_names,
    work_status_set_steps_read,
    work_status_set_file_pulse,
];

fn app_on(computer: ScriptedProcesses) -> tauri::App<MockRuntime> {
    let app = tauri::test::mock_app();
    let runtime = tauri::async_runtime::handle();
    app.manage(MachineFacts::of(runtime.inner(), computer, |_, _| None));
    app
}

struct Reads {
    app: tauri::App<MockRuntime>,
    catalogue: Catalogue,
    pool: Runtime,
}

impl Reads {
    fn open() -> Self {
        Self::reading_on(Builder::new_multi_thread(), tauri::test::mock_app())
    }

    /// The processes are those `computer` tells of, not those of the computer the test runs on.
    fn open_on(computer: ScriptedProcesses) -> Self {
        Self::reading_on(Builder::new_multi_thread(), app_on(computer))
    }

    /// No folder is granted on any thread a fetch reads on.
    fn open_with_nothing_granted() -> Self {
        let mut pool = Builder::new_multi_thread();
        pool.on_thread_start(|| std::mem::forget(EnforcedScope::granting(&[])));
        Self::reading_on(pool, tauri::test::mock_app())
    }

    fn reading_on(pool: Builder, app: tauri::App<MockRuntime>) -> Self {
        for send in SWITCHES {
            send(true);
        }
        let reads = Self::with_no_switch_sent(pool, app);
        reads.switch_load(true);
        reads
    }

    fn switch_load(&self, on: bool) {
        let app = self.app.handle().clone();
        self.pool.block_on(work_status_set_load(app, on));
    }

    fn with_no_switch_sent(mut pool: Builder, app: tauri::App<MockRuntime>) -> Self {
        app.manage(AcpSessions::default());
        let mut catalogue = CatalogueBuilder::default();
        register(&mut catalogue, &Running::of(app.handle()));
        let catalogue = catalogue.build().expect("no name twice");
        let pool = pool.enable_time().build().expect("a pool");
        Self {
            app,
            catalogue,
            pool,
        }
    }

    fn sent(&self, name: &str, input: &Value) -> Result<Value, Failure> {
        let Dispatched::Pending(fetch) = self.catalogue.dispatch(&MINT.caller(), name, input)?
        else {
            panic!("{name} runs on the caller's thread, where a read may not wait");
        };
        let answer = self.pool.block_on(fetch.run())?;
        Ok(serde_json::from_str(&answer.into_string()).expect("JSON"))
    }

    fn answer(&self, name: &str, input: &Value) -> Value {
        self.sent(name, input)
            .unwrap_or_else(|failure| panic!("{name} {input}: {failure}"))
    }

    fn about(&self, root: &Path, name: &str, more: &Value) -> Value {
        self.answer(name, &about(root, more))
    }
}

/// `more` with the repository the page asks about.
fn about(root: &Path, more: &Value) -> Value {
    let mut input = json!({ "repositoryPath": root });
    for (name, value) in more.as_object().expect("an object") {
        input[name] = value.clone();
    }
    input
}

/// A repository with one commit of one file.
fn repository() -> tempfile::TempDir {
    let folder = tempfile::tempdir().expect("a folder");
    std::fs::write(folder.path().join("notes.md"), "one\n").expect("a file");
    let author = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
    for arguments in [
        &["init", "-q", "-b", "main"][..],
        &["add", "notes.md"],
        &[&author[..], &["commit", "-q", "-m", "first"]].concat(),
    ] {
        let ended = Command::new("git")
            .current_dir(folder.path())
            .args(arguments)
            .status()
            .expect("Git starts");
        assert!(ended.success(), "{arguments:?}");
    }
    folder
}

fn known_on(is_read: bool) -> Value {
    if is_read {
        json!({ "kind": "known" })
    } else {
        json!({ "kind": "unknown", "why": "no-source" })
    }
}

/// The snapshot of a repository nothing was read of.
fn unread(status: &str) -> Value {
    json!({
        "status": status,
        "root": "",
        "repository": "",
        "host": null,
        "baseBranch": null,
        "agentProcessesRead": known_on(cfg!(any(target_os = "macos", target_os = "linux"))),
        "loadRead": known_on(cfg!(target_os = "macos")),
        "worktrees": [],
        "whole": true,
    })
}

#[test]
fn a_snapshot_names_the_worktree_and_an_agent_started_after_the_catalogue() {
    let folder = repository();
    let reads = Reads::open();
    let ask = |root: &Path| reads.about(root, "work_status_read", &json!({}));
    let read = ask(folder.path());
    assert_eq!(read["status"], "ready");
    assert_eq!(read["baseBranch"], "main");
    assert_eq!(read["whole"], true);
    assert_eq!(read["worktrees"][0]["branch"], "main");
    assert_eq!(read["worktrees"][0]["acpAgents"], json!([]));

    let root = crate::verbatim::canonicalize(folder.path()).expect("the folder's real path");
    reads
        .app
        .state::<AcpSessions>()
        .insert("acp-1".into(), 4242, root, std::io::sink())
        .expect("registers");
    assert_eq!(
        ask(folder.path())["worktrees"][0]["acpAgents"],
        json!([{ "pid": 4242, "tool": "claudeCode" }])
    );

    assert_eq!(ask(&folder.path().join("gone")), unread("unreadable"));
    let plain = tempfile::tempdir().expect("a folder");
    assert_eq!(ask(plain.path()), unread("not-repository"));
}

/// Atlas and one Codex that works in `folder`.
fn computer_with_codex_in(folder: &Path) -> ScriptedProcesses {
    ScriptedProcesses::running(PERSON, vec![process(40, 20, "codex", folder)])
}

const PERSON: u32 = 501;

fn process(pid: u32, parent: u32, name: &str, folder: &Path) -> Scripted {
    Scripted {
        record: ProcessRecord {
            key: ProcessKey::fixture(pid),
            parent,
            uid: PERSON,
            name: name.into(),
        },
        executable: Some(format!("/opt/{name}").into()),
        working_folder: Some(folder.to_path_buf()),
    }
}

/// Its table is still shared when the next ask comes, with the agent and what it ran in it.
#[test]
fn an_atlas_conversation_that_just_ended_is_no_agent_outside_atlas() {
    let folder = repository();
    let root = crate::verbatim::canonicalize(folder.path()).expect("the folder's real path");
    let tree = vec![
        process(77, 30, "node", &root),
        process(78, 77, "claude", &root),
    ];
    let computer = ScriptedProcesses::running(PERSON, tree);
    let reads = Reads::open_on(computer.clone());
    let sessions = reads.app.state::<AcpSessions>();
    sessions
        .insert("acp-1".into(), 77, root, std::io::sink())
        .expect("registers");
    let row = || {
        let board = reads.about(folder.path(), "work_status_read", &json!({}));
        let row = &board["worktrees"][0];
        (row["acpAgents"].clone(), row["agentProcesses"].clone())
    };
    assert_eq!(
        row(),
        (json!([{ "pid": 77, "tool": "claudeCode" }]), json!([]))
    );
    sessions.end_stand_in("acp-1").expect("ends");
    assert_eq!(row(), (json!([]), json!([])));
    assert_eq!(computer.listings(), 1, "the second ask shared the table");
}

/// The trees Claude Code and Codex make under Atlas, as `ps` shows them: a command leads a session
/// of its own right under the agent program, and an MCP server's own helper does so under that server.
#[test]
fn an_agent_left_something_running_only_while_a_command_it_started_runs() {
    let work = Path::new("/work");
    let claude = |command: bool| {
        let mut tree = vec![
            process(77, 30, "node", work),
            process(78, 77, "claude", work),
            process(81, 78, "node", work),
            process(82, 81, "node", work),
            process(83, 78, "caffeinate", work),
        ];
        if command {
            tree.extend([process(79, 78, "zsh", work), process(80, 79, "node", work)]);
        }
        let computer = ScriptedProcesses::running(PERSON, tree);
        for leader in [79, 82] {
            computer.starts_a_session(leader);
        }
        computer
    };
    let codex = {
        let tree = vec![
            process(77, 30, "node", work),
            process(78, 77, "codex", work),
            process(79, 78, "python3", work),
        ];
        let computer = ScriptedProcesses::running(PERSON, tree);
        computer.starts_a_session(79);
        computer
    };
    let left = |computer: ScriptedProcesses, agent_pid: u32| {
        let reads = Reads::open_on(computer);
        let sessions = reads.app.state::<AcpSessions>();
        sessions
            .insert("acp-1".into(), 77, work.to_path_buf(), std::io::sink())
            .expect("registers");
        let input = json!({ "agentPid": agent_pid });
        reads.answer("work_status_left_running", &input)
    };
    assert_eq!(left(claude(true), 77), json!(true));
    assert_eq!(left(codex, 77), json!(true));
    assert_eq!(
        left(claude(false), 77),
        json!(false),
        "its MCP servers are no command"
    );
    assert_eq!(
        left(claude(true), 78),
        json!(false),
        "no conversation here has this pid"
    );
    let refusing = ScriptedProcesses::unlisted(Unlisted::Refused);
    assert_eq!(left(refusing, 77), Value::Null);
}

/// The page holds the agent's end for this answer, while the next agent may already work in the folder.
#[test]
fn a_computer_that_hangs_holds_the_end_of_an_agent_for_about_a_second() {
    let work = Path::new("/work");
    let computer = ScriptedProcesses::running(PERSON, vec![process(77, 30, "node", work)]);
    let (ends, held) = std::sync::mpsc::channel::<()>();
    computer.before_each_listing(move |_, _| {
        let _ended = held.recv();
    });
    let reads = Reads::open_on(computer);
    let sessions = reads.app.state::<AcpSessions>();
    sessions
        .insert("acp-1".into(), 77, work.to_path_buf(), std::io::sink())
        .expect("registers");
    let asked_at = Instant::now();
    let asked = reads.catalogue.dispatch(
        &MINT.caller(),
        "work_status_left_running",
        &json!({ "agentPid": 77 }),
    );
    let Ok(Dispatched::Pending(fetch)) = asked else {
        panic!("it is a fetch");
    };
    let answer = reads.pool.block_on(fetch.run());
    let waited = asked_at.elapsed();
    drop(ends);
    assert!(answer.is_err(), "nothing was read, so nothing is told");
    assert!(
        waited < Duration::from_millis(1_800),
        "it waited {waited:?}"
    );
}

/// The three operations of one beat, one after another: asks that overlap would share one listing
/// with nothing kept between them. The two before the last read a few small files, far under the
/// second a table is shared for.
#[test]
fn a_beat_of_the_board_lists_the_processes_once_and_a_refusal_is_told_as_one() {
    let folder = repository();
    let root = crate::verbatim::canonicalize(folder.path()).expect("the folder's real path");
    let computer = computer_with_codex_in(&root);
    let reads = Reads::open_on(computer.clone());
    start_no_program();
    let ask = |name: &str, more: Value| reads.about(folder.path(), name, &more);
    let fingerprint = ask("work_status_fingerprint", json!({}));
    let sessions = ask("work_status_agent_sessions", json!({ "steps": false }));
    let board = ask("work_status_read", json!({}));
    assert_eq!(
        computer.listings(),
        1,
        "[R-FACT-1] one board ask listed the processes more than once: ask `MachineFacts`, which \
         hands one table to every reader"
    );
    let codex = &board["worktrees"][0]["agentProcesses"][0];
    assert_eq!(
        (&codex["pid"], &codex["tool"]),
        (&json!(40), &json!("codex"))
    );
    assert!(sessions.is_object() && fingerprint.is_string());

    let refusing = Reads::open_on(ScriptedProcesses::unlisted(Unlisted::Refused));
    let ask = |name: &str, more: Value| refusing.about(folder.path(), name, &more);
    let board = ask("work_status_read", json!({}));
    assert_eq!(
        board["agentProcessesRead"],
        json!({ "kind": "unknown", "why": "refused" })
    );
    // Where the list is never run, a refusal changes nothing about that.
    let said = if cfg!(target_os = "macos") {
        "refused"
    } else {
        "unsupported"
    };
    assert_eq!(
        ask("work_status_agent_sessions", json!({ "steps": false }))["status"],
        said
    );
    assert_eq!(ask("work_status_fingerprint", json!({})), Value::Null);
}

/// Git's command reads the same list from outside the catalogue, under the same switch.
#[test]
fn git_lists_no_process_until_the_list_is_switched_on_and_shares_the_table_then() {
    let folder = repository();
    let computer = computer_with_codex_in(folder.path());
    let reads = Reads::with_no_switch_sent(Builder::new_multi_thread(), app_on(computer.clone()));
    let running = Running::of(reads.app.handle());
    let path = folder.path().to_string_lossy();
    let ask = || agents_for_git(&running, &path, None).map(|answer| json!(answer));
    assert_eq!(ask(), None, "the switch is unread");
    work_status_set_agent_sessions_read(false);
    assert_eq!(ask(), None, "the switch is off");
    assert_eq!(
        computer.listings(),
        0,
        "[R-FACT-7] processes were listed for Git with the list switched off"
    );

    start_no_program();
    work_status_set_agent_sessions_read(true);
    assert_eq!(ask().expect("an answer")["sessions"], json!([]));
    reads.about(
        folder.path(),
        "work_status_agent_sessions",
        &json!({ "steps": false }),
    );
    assert_eq!(computer.listings(), 1, "[R-FACT-1] Git listed them again");
}

/// Processes that are unknown say nothing of the sessions, and an empty list would.
#[test]
fn git_is_told_nothing_while_the_running_processes_are_unknown() {
    let folder = repository();
    let refusing = Reads::open_on(ScriptedProcesses::unlisted(Unlisted::Refused));
    let running = Running::of(refusing.app.handle());
    let path = folder.path().to_string_lossy();
    assert_eq!(agents_for_git(&running, &path, None), None);
}

/// An answer of `null` alone would not show it: the list looks for its sessions before it reads.
#[test]
fn until_a_switch_is_sent_and_while_it_is_off_nothing_it_covers_is_read() {
    let folder = repository();
    let computer = computer_with_codex_in(folder.path());
    let app = app_on(computer.clone());
    let reads = Reads::with_no_switch_sent(Builder::new_multi_thread(), app);
    let ask = |name: &str, more: Value| reads.about(folder.path(), name, &more);
    let nothing_is_read = |choice: &str| {
        for (name, more) in [
            ("work_status_agent_sessions", json!({ "steps": true })),
            ("work_status_step_trail", json!({})),
            ("work_status_file_pulse", json!({ "worktreeIds": ["main"] })),
        ] {
            assert_eq!(ask(name, more), Value::Null, "{name}, switch {choice}");
        }
        if cfg!(target_os = "macos") {
            let load = ask("work_status_load", json!({}));
            assert!(load.is_null(), "load, switch {choice}");
            assert!(
                offers_of(reads.app.handle()).lock().is_empty(),
                "[R-FACT-7] a folder is held for a read whose switch is {choice}"
            );
        }
        assert_eq!(
            computer.listings(),
            0,
            "[R-FACT-7] processes were listed for a read whose switch is {choice}"
        );
    };
    nothing_is_read("unread");
    for send in SWITCHES {
        send(false);
    }
    reads.switch_load(false);
    nothing_is_read("off");

    start_no_program();
    work_status_set_agent_sessions_read(true);
    let read = ask("work_status_agent_sessions", json!({ "steps": true }));
    assert!(read.is_object());
    assert_eq!(computer.listings(), 1);
    assert_eq!(
        ask("work_status_step_trail", json!({})),
        Value::Null,
        "[R-FACT-7] steps were read with their switch off"
    );
}

#[test]
fn a_fingerprint_and_the_activity_stamps_change_with_a_commit() {
    let folder = repository();
    let reads = Reads::open();
    let ask = |name: &str| reads.about(folder.path(), name, &json!({}));
    let fingerprint = ask("work_status_fingerprint");
    let stamps = ask("work_status_activity_stamps");
    assert!(fingerprint.is_string(), "{fingerprint}");
    let ids: Vec<_> = stamps.as_object().expect("a stamp by id").keys().collect();
    assert_eq!(ids, ["main"]);

    let author = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
    let ended = Command::new("git")
        .current_dir(folder.path())
        .args(author)
        .args(["commit", "-q", "--allow-empty", "-m", "second"])
        .status()
        .expect("Git starts");
    assert!(ended.success());
    assert_ne!(ask("work_status_fingerprint"), fingerprint);
    assert_ne!(ask("work_status_activity_stamps"), stamps);
}

#[test]
fn a_worktree_s_activity_is_measured_against_the_base_it_is_sent() {
    let folder = repository();
    let reads = Reads::open();
    let ask = |more: Value| reads.about(folder.path(), "work_status_activity", &more);
    for no_base in [
        json!({ "worktreeId": "main" }),
        json!({ "worktreeId": "main", "baseBranch": null }),
    ] {
        let read = ask(no_base);
        assert_eq!(
            (&read["commits"], &read["onBase"]),
            (&Value::Null, &json!(false))
        );
        assert_eq!(read["uncommitted"], 0);
    }
    let read = ask(json!({ "worktreeId": "main", "baseBranch": "main" }));
    assert_eq!(read["commits"][0]["subject"], "first");
    assert_eq!(read["onBase"], true);
    assert_eq!(ask(json!({ "worktreeId": "nowhere" })), Value::Null);
}

#[test]
fn the_session_list_comes_without_rows_when_the_page_holds_its_serial() {
    let folder = repository();
    let reads = Reads::open();
    let ask = |more: Value| reads.about(folder.path(), "work_status_agent_sessions", &more);
    start_no_program();
    let read = ask(json!({ "steps": false }));
    assert!(read["readSerial"].is_u64(), "{read}");
    assert_eq!(read["rows"], json!([]));
    assert_eq!(ask(json!({ "steps": false, "readSerial": null })), read);
    let held = json!({ "steps": false, "readSerial": read["readSerial"] });
    assert_eq!(ask(held).get("rows"), None);
}

/// Steps are read on macOS alone; an ask that says `steps` is what starts them.
#[test]
fn the_step_trail_starts_with_an_ask_for_steps_and_then_says_only_what_is_new() {
    let folder = repository();
    let reads = Reads::open();
    let trail = |more: Value| reads.about(folder.path(), "work_status_step_trail", &more);
    let sessions = |steps: bool| {
        let more = json!({ "steps": steps });
        reads.about(folder.path(), "work_status_agent_sessions", &more);
    };
    start_no_program();
    sessions(false);
    assert_eq!(trail(json!({})), Value::Null);
    sessions(true);
    if cfg!(not(target_os = "macos")) {
        assert_eq!(trail(json!({})), Value::Null);
        return;
    }
    let first = trail(json!({}));
    assert_eq!(
        (&first["whole"], &first["hands"]),
        (&json!(true), &json!([]))
    );
    assert_eq!(trail(json!({ "since": null }))["whole"], true);
    assert_eq!(trail(json!({ "since": first["serial"] }))["whole"], false);
}

#[test]
fn a_command_line_names_its_kind_and_where_a_push_goes() {
    let reads = Reads::open();
    let ask = |command| reads.answer("work_status_command_line", &json!({ "command": command }));
    let push = ask("cd app && git push origin main");
    assert_eq!(
        push["push"],
        json!({ "remote": "origin", "refspecs": ["main"] })
    );
    assert_eq!(ask("pnpm vitest run")["line"]["kind"], "test");
    assert_eq!(ask("")["push"], Value::Null);
}

/// Running asks for the command line of every waiting command at once; two are read at a time.
#[test]
fn forty_command_lines_asked_for_at_once_are_all_answered_in_time() {
    let reads = Reads::open();
    let script = "a line of a long script\n".repeat(16 * 1024 / 24);
    let command = format!("cat > notes.md <<'EOF'\n{script}EOF");
    let asks: Vec<_> = (0..40)
        .map(|_| {
            let input = json!({ "command": command });
            let asked =
                reads
                    .catalogue
                    .dispatch(&MINT.caller(), "work_status_command_line", &input);
            let Ok(Dispatched::Pending(fetch)) = asked else {
                panic!("a command line is a fetch");
            };
            reads.pool.spawn(fetch.run())
        })
        .collect();
    for ask in asks {
        let answer = reads.pool.block_on(ask).expect("the ask ran");
        assert!(answer.is_ok(), "{answer:?}");
    }
}

#[test]
fn the_file_pulse_watches_the_worktrees_it_is_sent() {
    let folder = repository();
    let reads = Reads::open();
    let ask = |ids: Value| {
        let more = json!({ "worktreeIds": ids });
        reads.about(folder.path(), "work_status_file_pulse", &more)
    };
    if cfg!(not(target_os = "macos")) {
        assert_eq!(ask(json!(["main"])), Value::Null);
        return;
    }
    let read = ask(json!(["main"]));
    let main = &read["worktrees"]["main"];
    assert!(main["watchedSinceMs"].is_i64(), "{read}");
    assert_eq!(
        (&main["lastChangeAtMs"], &main["steps"]),
        (&Value::Null, &json!([]))
    );
    assert_eq!(ask(json!(["nowhere"])), json!({ "worktrees": {} }));
}

#[test]
fn the_git_screen_learns_what_moved_in_the_open_folders_worktree_alone() {
    let folder = repository();
    let vault = folder.path().join("docs");
    std::fs::create_dir(&vault).expect("a folder");
    let reads = Reads::open();
    let ask = || reads.answer("work_status_open_worktree", &json!({ "vaultPath": vault }));
    let first = ask();
    assert_eq!(
        first["watchedSinceAt"].is_string(),
        cfg!(target_os = "macos")
    );
    assert_eq!(ask()["stamp"], first["stamp"]);
    std::fs::write(folder.path().join(".git/index.lock"), "").expect("a lock");
    assert_ne!(
        ask()["stamp"],
        first["stamp"],
        "another Git holds the index"
    );

    let input = json!({ "vaultPath": vault });
    let refused = Reads::open_with_nothing_granted().answer("work_status_open_worktree", &input);
    assert_eq!(refused, Value::Null, "a folder nobody granted");
}

#[cfg(not(target_os = "macos"))]
#[test]
fn load_says_this_system_has_no_source() {
    let folder = repository();
    let load = Reads::open().about(folder.path(), "work_status_load", &json!({}));
    assert_eq!(load, known_on(false));
}

/// `computer` where codex is process 40, using seven bytes.
#[cfg(target_os = "macos")]
fn measured_computer_with_codex_in(folder: &Path) -> ScriptedProcesses {
    let computer = computer_with_codex_in(folder);
    let what = ScriptedUse {
        usage: Some(Usage {
            memory_bytes: 7,
            cpu_ns: 1,
            children_cpu_ns: 0,
        }),
        ..ScriptedUse::default()
    };
    computer.uses(40, what);
    computer
}

#[cfg(target_os = "macos")]
#[test]
fn a_board_ask_with_load_lists_the_processes_once() {
    let folder = repository();
    let computer = measured_computer_with_codex_in(folder.path());
    let reads = Reads::open_on(computer.clone());
    reads.about(folder.path(), "work_status_read", &json!({}));
    let shown = json!({ "sessionPids": [40] });
    let load = reads.about(folder.path(), "work_status_load", &shown);
    assert_eq!(load["sessions"]["40"]["memoryBytes"], 7);
    assert_eq!(
        computer.listings(),
        1,
        "[R-FACT-1] load listed the processes itself: it takes the owner's table"
    );
}

/// Two boards on two repositories ask at once, each for its own session.
#[cfg(target_os = "macos")]
#[test]
fn two_asks_for_load_at_once_are_both_answered_from_one_reading() {
    let folders = [repository(), repository()];
    let computer = measured_computer_with_codex_in(folders[0].path());
    let reads = Reads::open_on(computer.clone());
    let held = computer.hold_the_computer();
    let shown = json!({ "sessionPids": [40] });
    let asks = folders.each_ref().map(|folder| {
        let input = about(folder.path(), &shown);
        let asked = reads
            .catalogue
            .dispatch(&MINT.caller(), "work_status_load", &input);
        let Ok(Dispatched::Pending(fetch)) = asked else {
            panic!("load is a fetch");
        };
        reads.pool.spawn(fetch.run())
    });
    while computer.reads().usages == 0 {
        std::thread::yield_now();
    }
    drop(held);
    for ask in asks {
        let answer = reads.pool.block_on(ask).expect("the ask ran");
        let answer = answer.expect("an ask was left without an answer");
        let answer: Value = serde_json::from_str(&answer.into_string()).expect("JSON");
        assert_eq!(answer["status"], "read", "an ask was left without figures");
        assert_eq!(answer["sessions"]["40"]["memoryBytes"], 7);
    }
    assert_eq!(computer.reads().computers, 1);
}

/// Off drops every offer: a stop pressed after it names nothing.
#[cfg(target_os = "macos")]
#[test]
fn switching_load_off_drops_the_stops_it_offered() {
    let folder = repository();
    let root = crate::verbatim::canonicalize(folder.path()).expect("the folder's real path");
    let computer = ScriptedProcesses::running(
        501,
        vec![
            process(40, 1, "codex", &root),
            process(41, 40, "zsh", &root),
            process(42, 41, "node", &root),
        ],
    );
    let what = ScriptedUse {
        ports: Some(vec![5173]),
        ..ScriptedUse::default()
    };
    computer.uses(42, what);
    let reads = Reads::open_on(computer);
    let shown = json!({ "sessionPids": [40] });
    let ask = || reads.about(folder.path(), "work_status_load", &shown);
    let offered = ask()["ports"][0]["stop"]["id"].as_u64().expect("a stop");
    let offers = offers_of(reads.app.handle());
    let is_held = || offers.lock().find(&root, offered, Instant::now()).is_some();
    assert!(is_held());
    reads.switch_load(true);
    assert!(is_held(), "on again dropped a stop the page still shows");
    reads.switch_load(false);
    assert!(!is_held(), "[R-FACT-7] a stop outlived the switch");
    reads.switch_load(true);
    assert!(ask()["ports"][0]["stop"]["id"].as_u64() > Some(offered));
}

/// A stand-in session: this test binary copied under the name `claude`, so the kernel names it as
/// Claude Code. It has a `stepCpuCores` only when the page sent step starts, and none is known from
/// one sample. No message prints an answer: it lists the programs of the computer it ran on.
#[cfg(target_os = "macos")]
#[test]
fn load_is_measured_for_the_sessions_and_steps_it_is_sent() {
    const PLAYS_THE_SESSION: &str = "ATLAS_TEST_PLAYS_THE_SESSION";
    if std::env::var_os(PLAYS_THE_SESSION).is_some() {
        std::thread::sleep(Duration::from_secs(60));
        return;
    }
    let folder = repository();
    let program = folder.path().join("claude");
    std::fs::copy(std::env::current_exe().expect("this program"), &program).expect("a copy");
    let (_, module) = module_path!()
        .split_once("::")
        .expect("the crate's name first");
    let this_test = "load_is_measured_for_the_sessions_and_steps_it_is_sent";
    let session = Session(
        Command::new(&program)
            .args(["--exact", &format!("{module}::{this_test}")])
            .env(PLAYS_THE_SESSION, "1")
            .current_dir(folder.path())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("the stand-in starts"),
    );
    let pid = session.0.id();

    let reads = Reads::open();
    let ask = |more: Value| reads.about(folder.path(), "work_status_load", &more);
    let none = ask(json!({ "sessionPids": null, "stepStartsMs": null }));
    assert_eq!(none["status"], "read");
    assert_eq!(none["sessions"], json!({}));

    let read = ask(json!({ "sessionPids": [pid] }));
    let measured = &read["sessions"][pid.to_string()];
    assert!(measured["memoryBytes"].as_u64() > Some(0));
    assert!(measured.get("stepCpuCores").is_none());

    reads.switch_load(false);
    assert_eq!(ask(json!({})), Value::Null);
    reads.switch_load(true);
    let read = ask(json!({ "sessionPids": [pid], "stepStartsMs": { pid.to_string(): 1 } }));
    let measured = &read["sessions"][pid.to_string()];
    assert_eq!(measured.get("stepCpuCores"), Some(&Value::Null));
}

#[cfg(target_os = "macos")]
struct Session(std::process::Child);

#[cfg(target_os = "macos")]
impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[test]
fn the_field_fits_the_size_it_is_sent_and_its_dots_have_names_and_lights() {
    let folder = repository();
    std::fs::write(folder.path().join("notes.md"), "two\n").expect("a change");
    let reads = Reads::open();
    let ask = |name: &str, more: Value| reads.about(folder.path(), name, &more);
    let size = json!({ "worktreeIds": ["main"], "width": 640, "height": 200 });
    let field = ask("work_status_field", size);
    if cfg!(windows) {
        assert_eq!(field, Value::Null);
        return;
    }
    assert_eq!(field["files"], 1, "{field}");
    let plate = &field["folders"][0];
    assert_eq!((&plate["w"], &plate["h"]), (&json!(636.0), &json!(196.0)));
    let generation = &field["generation"];

    let names = |generation: Value, dot: u32| {
        let more = json!({ "generation": generation, "dot": dot });
        ask("work_status_field_names", more)
    };
    assert_eq!(names(generation.clone(), 0), json!(["notes.md"]));
    assert_eq!(names(json!(999), 0), Value::Null);

    let lights = |since: Value| {
        let more = json!({ "generation": generation, "since": since });
        ask("work_status_field_lights", more)
    };
    let first = lights(Value::Null);
    assert_eq!(
        (&first["generation"], &first["whole"]),
        (generation, &json!(true))
    );
    assert_eq!(lights(first["serial"].clone())["whole"], false);
}

/// Every read of a folder outside the grants, each while its own source is on and would answer.
#[test]
fn no_read_answers_for_a_folder_nobody_granted() {
    let folder = repository();
    let reads = Reads::open();
    let nothing_granted = Reads::open_with_nothing_granted();
    let ask = |name: &str, more: &Value| reads.about(folder.path(), name, more);
    start_no_program();
    let size = json!({ "worktreeIds": ["main"], "width": 640, "height": 200 });
    let field = ask("work_status_field", &size);
    let generation = field["generation"].as_u64().unwrap_or_default();
    let null = || Value::Null;
    let on_mac = |answers: bool| answers || cfg!(target_os = "macos");
    let off_windows = cfg!(not(windows));
    for (name, more, refused, is_answered_here) in [
        ("work_status_read", json!({}), unread("ungranted"), true),
        ("work_status_fingerprint", json!({}), null(), true),
        ("work_status_activity_stamps", json!({}), null(), true),
        (
            "work_status_activity",
            json!({ "worktreeId": "main" }),
            null(),
            true,
        ),
        (
            "work_status_agent_sessions",
            json!({ "steps": true }),
            null(),
            true,
        ),
        ("work_status_step_trail", json!({}), null(), on_mac(false)),
        (
            "work_status_file_pulse",
            json!({ "worktreeIds": ["main"] }),
            null(),
            on_mac(false),
        ),
        ("work_status_load", json!({}), null(), true),
        ("work_status_field", size, null(), off_windows),
        (
            "work_status_field_names",
            json!({ "generation": generation, "dot": 0 }),
            null(),
            off_windows,
        ),
        (
            "work_status_field_lights",
            json!({ "generation": generation }),
            null(),
            off_windows,
        ),
    ] {
        assert_eq!(
            ask(name, &more) != refused,
            is_answered_here,
            "{name}, granted"
        );
        let answer = nothing_granted.about(folder.path(), name, &more);
        // Without the answer: load lists the programs of the computer it ran on.
        assert!(answer == refused, "{name} answered");
    }
}

#[test]
fn an_optional_argument_may_be_left_out_and_an_unknown_one_is_refused() {
    let folder = repository();
    let reads = Reads::open();
    start_no_program();
    let taken = |name: &str, more: &Value| match reads.sent(name, &about(folder.path(), more)) {
        Ok(_) => true,
        Err(Failure::InvalidInput(_)) => false,
        Err(failure) => panic!("{name} {more}: {failure}"),
    };
    for (name, needed, argument, good, wrong) in [
        (
            "work_status_agent_sessions",
            json!({ "steps": false }),
            "readSerial",
            json!(3),
            json!(1.5),
        ),
        (
            "work_status_step_trail",
            json!({}),
            "since",
            json!(0),
            json!(-1),
        ),
        (
            "work_status_field_lights",
            json!({ "generation": 0 }),
            "since",
            json!(0),
            json!(-1),
        ),
        (
            "work_status_activity",
            json!({ "worktreeId": "main" }),
            "baseBranch",
            json!("main"),
            json!(1),
        ),
        (
            "work_status_load",
            json!({}),
            "sessionPids",
            json!([7, 8]),
            json!([-1]),
        ),
        (
            "work_status_load",
            json!({}),
            "stepStartsMs",
            json!({ "7": 1_766_400_000_000_i64, "8": -1 }),
            json!({ "seven": 1 }),
        ),
    ] {
        assert!(taken(name, &needed), "{name} without {argument}");
        for (sent_as, value, is_taken) in [
            (argument, Value::Null, true),
            (argument, good, true),
            (argument, wrong, false),
            ("unknownArgument", json!(1), false),
        ] {
            let mut more = needed.clone();
            more[sent_as] = value;
            assert_eq!(taken(name, &more), is_taken, "{name} {more}");
        }
    }
}

/// A list the lights cut short leaves the names before it, and nothing tells the page to ask the
/// field for it.
#[test]
fn the_lights_give_git_as_long_for_a_list_as_the_field() {
    use atlas_contract::Fetch;
    assert_eq!(
        super::work_status_field_lights::WorkStatusFieldLights::DEADLINE,
        super::work_status_field::WorkStatusField::DEADLINE
    );
}
