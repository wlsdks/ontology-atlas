//! What Work status and another area hold together, or Work status through what the root hands it.

#[cfg(unix)]
mod cleanup_cut_off;
#[cfg(unix)]
pub(crate) mod scenes;

use std::path::{Path, PathBuf};

use act_door::{CatalogueBuilder, Dispatched};
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::ProcessRecord;
use machine_calls::scripted::{Scripted, ScriptedProcesses};
use machine_facts::MachineFacts;
use serde_json::{Value, json};
use tauri::Manager;
use tauri::test::MockRuntime;

use crate::acp::session::AcpSessions;
use crate::transports::page::tests::MINT;
use crate::verbatim;
use crate::work_status::operations;
use crate::work_status::running::Running;

const PERSON: u32 = 501;

fn process(key: ProcessKey, parent: u32, name: &str, folder: &Path) -> Scripted {
    Scripted {
        record: ProcessRecord {
            key,
            parent,
            uid: PERSON,
            name: name.into(),
        },
        executable: Some(format!("/opt/{name}").into()),
        working_folder: Some(folder.to_path_buf()),
    }
}

/// The app with what the root hands Work status, and no conversation yet.
fn app() -> tauri::App<MockRuntime> {
    let app = tauri::test::mock_app();
    app.manage(AcpSessions::default());
    app.manage(crate::needs_of_running(app.handle()));
    app
}

/// The repository's real path.
fn repository_in(folder: &Path) -> PathBuf {
    let repository = verbatim::canonicalize(folder).unwrap();
    test_git_settings::repository(&repository, &test_git_settings::TESTER);
    let first = std::process::Command::new("git")
        .args(["commit", "-q", "--allow-empty", "-m", "first"])
        .current_dir(&repository)
        .status();
    assert!(first.unwrap().success());
    repository
}

/// Its table is still shared when the next ask comes, with the agent and what it ran in it.
#[test]
fn an_atlas_conversation_that_just_ended_is_no_agent_outside_atlas() {
    let folder = tempfile::tempdir().unwrap();
    let root = repository_in(folder.path());
    let tree = vec![
        process(ProcessKey::fixture(77), 30, "node", &root),
        process(ProcessKey::fixture(78), 77, "claude", &root),
    ];
    let computer = ScriptedProcesses::running(PERSON, tree);
    let app = app();
    let runtime = tauri::async_runtime::handle();
    app.manage(MachineFacts::of(
        runtime.inner(),
        computer.clone(),
        |_, _| None,
    ));
    let mut catalogue = CatalogueBuilder::default();
    operations::register(&mut catalogue, &Running::of(app.handle()));
    let catalogue = catalogue.build().unwrap();
    let sessions = app.state::<AcpSessions>();
    sessions
        .insert("acp-1".into(), 77, root, std::io::sink())
        .expect("registers");
    let row = || {
        let input = json!({ "repositoryPath": folder.path() });
        let asked = catalogue.dispatch(&MINT.caller(), "work_status_read", &input);
        let Ok(Dispatched::Pending(fetch)) = asked else {
            panic!("it is a fetch");
        };
        let answer = tauri::async_runtime::block_on(fetch.run()).unwrap();
        let board: Value = serde_json::from_str(&answer.into_string()).unwrap();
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
