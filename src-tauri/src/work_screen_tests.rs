//! What Work status and another area hold together, or Work status through what the root hands it.

#[cfg(unix)]
mod cleanup_cut_off;
#[cfg(unix)]
mod exclusion;
#[cfg(unix)]
pub(crate) mod scenes;

use std::path::{Path, PathBuf};

use act_door::{Catalogue, CatalogueBuilder, Dispatched};
use serde_json::{Value, json};
use tauri::Manager;
use tauri::test::MockRuntime;

use crate::transports::page::tests::MINT;
use crate::verbatim;
use crate::work_status::{self, Owners};
use crate::{PageIndexes, changed_file_count};

/// The app with what the root hands Work status, and no conversation or task yet.
fn app() -> tauri::App<MockRuntime> {
    let app = tauri::test::mock_app();
    app.manage(started_work::StartedWork::new(
        crate::STARTED_WORK,
        terminal_host::Terminals::default(),
        agent_accounts::Accounts::default(),
        terminal_host::SignIns::default(),
    ));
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
    work_status::register(&mut catalogue, &Owners::of(app.handle()));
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
