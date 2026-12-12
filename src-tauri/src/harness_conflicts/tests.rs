use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime};

use serde_json::json;
use tauri::Manager;
use worktree_conflicts::{ConflictFileKind, Conflicts};

use super::agents::agents_in;
use super::trial_folder::TrialFolder;
use super::{holds_secrets, Opened, Remembered};
use crate::acp::session::AcpSessions;
use crate::test_folder::TestFolder;
use crate::vault::grants::{grant_source_root, EnforcedScope};

const SECRET: &str = "TOKEN=planted";

struct Fixture {
    folder: TestFolder,
    repository: PathBuf,
}

impl Fixture {
    /// `main`, and worktrees of `a` and `b` that collide on `f.txt` and `.env.local`.
    fn new() -> Self {
        let folder = TestFolder::canonical("harness-conflicts");
        let repository = folder.join("repo");
        std::fs::create_dir(&repository).expect("folder");
        let fixture = Self { folder, repository };
        fixture.git("repo", &["init", "-q", "-b", "main"]);
        fixture.commit("repo", "base");
        for branch in ["a", "b"] {
            let path = fixture.folder.join(branch);
            let path = path.to_str().expect("path");
            fixture.git("repo", &["worktree", "add", "-q", "-b", branch, path]);
            fixture.commit(branch, branch);
        }
        fixture
    }

    fn git(&self, folder: &str, args: &[&str]) {
        let identity = ["-c", "user.name=F", "-c", "user.email=f@example.invalid"];
        let status = Command::new("git")
            .args(identity)
            .args(["-c", "commit.gpgsign=false", "-c", "core.excludesFile=none"])
            .args(args)
            .current_dir(self.folder.join(folder))
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .status()
            .expect("git runs");
        assert!(status.success(), "git {args:?}");
    }

    fn commit(&self, folder: &str, word: &str) {
        let at = self.folder.join(folder);
        std::fs::write(at.join("f.txt"), format!("{word}\n")).expect("file");
        std::fs::write(at.join(".env.local"), format!("{SECRET} {word}\n")).expect("file");
        self.git(folder, &["add", "--all"]);
        self.git(folder, &["commit", "-q", "-m", word]);
    }

    fn opened(&self) -> Option<Opened> {
        Opened::granted(self.repository.to_str().expect("path"))
    }

    fn app_folder(&self) -> PathBuf {
        self.folder.join("app")
    }
}

fn is_empty(folder: &Path) -> bool {
    std::fs::read_dir(folder).expect("folder").next().is_none()
}

#[test]
fn a_repository_nobody_granted_is_not_read() {
    let fixture = Fixture::new();
    // A registry that enforces, holding another folder.
    let _scope = EnforcedScope::granting(&[fixture.app_folder()]);
    assert!(fixture.opened().is_none());
    grant_source_root(&fixture.repository);
    assert!(fixture.opened().is_some());
    assert!(Opened::granted("/nowhere/at/all").is_none());
}

#[test]
fn a_read_names_the_secret_file_without_its_text_and_leaves_no_trial_folder() {
    let fixture = Fixture::new();
    grant_source_root(&fixture.repository);
    let opened = fixture.opened().expect("granted");
    let mut remembered = Remembered::new(opened.root.clone());
    let read = opened.read(&mut remembered, &fixture.app_folder());
    let read = read.expect("a trial folder");
    let shown = serde_json::to_string(&read).expect("json");
    assert!(!shown.contains("planted"), "{shown}");
    let Conflicts::Read { pairs, base, .. } = read else {
        panic!("no read: {read:?}");
    };
    assert_eq!((base.as_str(), pairs.len()), ("main", 1));
    let files: Vec<(&str, ConflictFileKind)> = pairs[0]
        .files
        .iter()
        .map(|file| (file.path.as_str(), file.kind))
        .collect();
    assert_eq!(
        files,
        [
            (".env.local", ConflictFileKind::Hidden),
            ("f.txt", ConflictFileKind::Text),
        ]
    );
    assert_eq!(remembered.kept.verdicts(), 1);
    assert!(is_empty(&fixture.app_folder().join("harness-conflicts")));
}

#[test]
fn a_trial_folder_goes_with_its_read_and_takes_an_old_one_along() {
    let folder = TestFolder::canonical("trial-folder");
    let all = folder.join("harness-conflicts");
    let (old, recent) = (all.join("1-0"), all.join("2-0"));
    for left in [&old, &recent] {
        std::fs::create_dir_all(left.join("objects")).expect("folder");
    }
    let hour_ago = SystemTime::now() - Duration::from_secs(3600);
    std::fs::File::open(&old)
        .and_then(|old| old.set_modified(hour_ago))
        .expect("an old folder");

    let path = {
        let trial = TrialFolder::new(&folder).expect("trial folder");
        std::fs::write(trial.path().join("object"), "x").expect("object");
        assert!(!old.exists() && recent.exists());
        trial.path().to_path_buf()
    };
    assert!(!path.exists());

    let stopped = std::panic::catch_unwind(|| {
        let _trial = TrialFolder::new(&folder).expect("trial folder");
        panic!("the read stopped");
    });
    assert!(stopped.is_err());
    std::fs::remove_dir_all(&recent).expect("removed");
    assert!(is_empty(&all), "nothing is left after a read that stopped");
}

#[test]
fn names_of_secrets_are_hidden_and_the_agent_folders_are_not() {
    for hidden in [
        ".env",
        "app/.env.production",
        "app/.envrc",
        "deploy/server.pem",
        "secrets/notes.md",
        "config/Credentials.json",
        "id_ed25519",
    ] {
        assert!(holds_secrets(hidden), "{hidden}");
    }
    for shown in [
        ".claude/rules/design.md",
        ".github/workflows/ci.yml",
        "src/environment.ts",
        "문서/비밀.md",
    ] {
        assert!(!holds_secrets(shown), "{shown}");
    }
}

#[test]
fn the_agent_of_a_worktree_is_the_one_workshop_credits() {
    let row = |path: &str, tools: &[&str]| {
        let processes: Vec<_> = tools.iter().map(|tool| json!({ "tool": tool })).collect();
        json!({ "path": path, "agentProcesses": processes })
    };
    let snapshot = json!({ "worktrees": [
        row("/r", &[]), row("/a", &["codex", "claudeCode"]), row("/b", &["claudeCode"]),
    ]});
    let found: Vec<(String, String)> = agents_in(&snapshot)
        .into_iter()
        .map(|agent| (agent.worktree, agent.tool))
        .collect();
    let expected = [("/a", "codex"), ("/b", "claudeCode")];
    assert_eq!(found, expected.map(|(a, b)| (a.to_string(), b.to_string())));
}

/// [`agents_in`] reads Workshop's answer as the page does, so its names must be in it.
#[test]
fn workshops_snapshot_still_names_the_worktree_and_its_agents() {
    let fixture = Fixture::new();
    grant_source_root(&fixture.repository);
    let app = tauri::test::mock_app();
    app.manage(AcpSessions::default());
    let root = fixture.repository.to_string_lossy().into_owned();
    let read = crate::work_status::work_status_read(app.state(), root);
    let snapshot = serde_json::to_value(read).expect("json");
    let rows = snapshot["worktrees"].as_array().expect("rows");
    assert_eq!(rows.len(), 3);
    for row in rows {
        assert!(row["path"].is_string() && row["agentProcesses"].is_array());
    }
}
