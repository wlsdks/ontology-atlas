//! What Work status and another area hold together, or Work status through what the root hands it.

#[cfg(unix)]
mod cleanup_cut_off;
#[cfg(unix)]
pub(crate) mod scenes;

use std::path::{Path, PathBuf};

use act_door::{Catalogue, CatalogueBuilder, Dispatched};
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::ProcessRecord;
use machine_calls::scripted::{Scripted, ScriptedProcesses};
use machine_facts::MachineFacts;
use serde_json::{Value, json};
use tauri::Manager;
use tauri::test::MockRuntime;

use crate::acp::session::AcpSessions;
use crate::git::{PageIndexes, changed_file_count};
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
    git(
        &repository,
        &["commit", "-q", "--allow-empty", "-m", "first"],
    );
    repository
}

fn git(folder: &Path, args: &[&str]) {
    let ran = std::process::Command::new("git")
        .args(args)
        .current_dir(folder)
        .output();
    let ran = ran.unwrap();
    let said = String::from_utf8_lossy(&ran.stderr);
    assert!(ran.status.success(), "git {args:?}: {said}");
}

fn fetched(catalogue: &Catalogue, name: &str, input: &Value) -> Value {
    let Ok(Dispatched::Pending(fetch)) = catalogue.dispatch(&MINT.caller(), name, input) else {
        panic!("{name} is a fetch");
    };
    let answer = tauri::async_runtime::block_on(fetch.run()).unwrap();
    serde_json::from_str(&answer.into_string()).unwrap()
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
        let board = fetched(&catalogue, "work_status_read", &input);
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

/// The badge on Git's tile and Monitor stand in one menu, so they tell one number.
#[test]
fn a_worktree_counts_the_files_that_gits_own_badge_counts() {
    let folder = tempfile::tempdir().unwrap();
    let main = repository_in(folder.path());
    let library = main.join("library");
    std::fs::create_dir(&library).unwrap();
    repository_in(&library);
    let before = "one line that Git knows again\n";
    for (file, text) in [
        ("kept.md", "kept"),
        ("edited.md", "edited"),
        ("before.md", before),
    ] {
        std::fs::write(main.join(file), text).unwrap();
    }
    git(&main, &["add", "."]);
    git(&main, &["commit", "-qm", "files"]);

    let app = app();
    let mut catalogue = CatalogueBuilder::default();
    operations::register(&mut catalogue, &Running::of(app.handle()));
    let catalogue = catalogue.build().unwrap();
    let named = main.to_string_lossy().into_owned();
    let named = named.strip_prefix(r"\\?\").unwrap_or(&named);
    let input = json!({ "repositoryPath": named, "worktreeId": "main", "baseBranch": "main" });
    let told = || {
        let read = fetched(&catalogue, "work_status_activity", &input);
        let badge = changed_file_count(named, &PageIndexes::default());
        (read["uncommitted"].clone(), json!(badge))
    };
    assert_eq!(told(), (json!(0), json!(0)));

    std::fs::write(main.join("edited.md"), "another text").unwrap();
    std::fs::create_dir_all(main.join("new/deep")).unwrap();
    for name in ["a.md", "b.md", "deep/c.md"] {
        std::fs::write(main.join("new").join(name), "x").unwrap();
    }
    git(&main, &["mv", "before.md", "after.md"]);
    git(&main, &["rm", "-q", "--cached", "kept.md"]);
    git(&library, &["commit", "-q", "--allow-empty", "-m", "more"]);
    assert_eq!(told(), (json!(7), json!(7)));
}
