use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, mpsc};
use std::time::{Duration, Instant, SystemTime};

use atlas_contract::{Budget, Fetch, Fetches};
use serde_json::json;
use tauri::Manager;
use worktree_conflicts::{ConflictFileKind, Conflicts};

use super::agents::{AgentsAtWork, Seen, WorktreeAtWork, agents_of, worktrees_in};
use super::answer::Answer;
use super::trial_folder::TrialFolder;
use super::{Opened, Remembered, holds_secrets, locked};
use crate::acp::session::AcpSessions;
use crate::test_folder::TestFolder;
use crate::vault::grants::{EnforcedScope, grant_source_root};
use crate::work_status::operations::{WorkStatusRead, WorkStatusReadInput};
use crate::work_status::running::Running;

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
            // Git for Windows makes no folder at a path spelled this way.
            let path = path.strip_prefix(r"\\?\").unwrap_or(path);
            fixture.git("repo", &["worktree", "add", "-q", "-b", branch, path]);
            fixture.commit(branch, branch);
        }
        fixture
    }

    fn git(&self, folder: &str, args: &[&str]) {
        let identity = ["-c", "user.name=F", "-c", "user.email=f@example.invalid"];
        let status = Command::new("git")
            .args(identity)
            .args(args)
            .current_dir(self.folder.join(folder))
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

/// A `core.worktree` of the repository moves its top to a folder that is no repository.
#[test]
fn a_repository_that_names_another_top_is_not_read() {
    let fixture = Fixture::new();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&*fixture.folder));
    assert!(fixture.opened().is_some());
    let parent = fixture.folder.to_str().expect("path");
    fixture.git("repo", &["config", "core.worktree", parent]);
    assert_eq!(fixture.opened().map(|opened| opened.root), None);
}

#[test]
fn a_read_names_the_secret_file_without_its_text_and_leaves_no_trial_folder() {
    let fixture = Fixture::new();
    grant_source_root(&fixture.repository);
    let opened = fixture.opened().expect("granted");
    let mut remembered = Remembered::new(opened.root.clone());
    let read = opened.read(&mut remembered, &[], &fixture.app_folder());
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
    // `a` and `b` with each other; both already have every commit of `main`.
    assert_eq!(remembered.kept.verdicts(), 1);
    assert!(is_empty(&fixture.app_folder().join("harness-conflicts")));
}

/// `folder` opened so that its time can be set, which Windows grants only when asked for.
fn open_to_date(folder: &Path) -> std::io::Result<std::fs::File> {
    let mut options = std::fs::OpenOptions::new();
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_WRITE_ATTRIBUTES: u32 = 0x100;
        const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
        options
            .access_mode(FILE_WRITE_ATTRIBUTES)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS);
    }
    #[cfg(not(windows))]
    options.read(true);
    options.open(folder)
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
    open_to_date(&old)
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
    let found: Vec<(String, String)> = agents_of(&worktrees_in(&snapshot))
        .into_iter()
        .map(|agent| (agent.worktree, agent.tool))
        .collect();
    let expected = [("/a", "codex"), ("/b", "claudeCode")];
    assert_eq!(found, expected.map(|(a, b)| (a.to_string(), b.to_string())));
}

fn worktree(
    path: &str,
    branch: Option<&str>,
    ahead: Option<u32>,
    tool: Option<&str>,
) -> WorktreeAtWork {
    WorktreeAtWork {
        path: path.into(),
        branch: branch.map(str::to_string),
        ahead,
        tool: tool.map(str::to_string),
    }
}

#[test]
fn a_worktree_row_keeps_its_branch_and_commits_past_the_base() {
    let snapshot = json!({ "worktrees": [
        { "path": "/r", "branch": "main", "ahead": 0, "agentProcesses": [] },
        { "path": "/a", "branch": "a", "ahead": 3, "agentProcesses": [{ "tool": "codex" }] },
        { "path": "/d", "branch": null, "ahead": null, "agentProcesses": [] },
        { "branch": "no-path", "ahead": 1 },
    ]});
    let expected = [
        worktree("/r", Some("main"), Some(0), None),
        worktree("/a", Some("a"), Some(3), Some("codex")),
        worktree("/d", None, None, None),
    ];
    assert_eq!(worktrees_in(&snapshot), expected);
}

fn read_naming(compared: &[&str]) -> Conflicts {
    Conflicts::Read {
        read_at_ms: 7,
        base: "main".into(),
        branches: 2,
        compared: compared.iter().map(ToString::to_string).collect(),
        pairs: vec![],
        clean: vec![],
        untried: vec![],
    }
}

/// The tab lists who works where when nothing collides, so each compared branch carries its folder,
/// agent and commits; one Workshop has no row for keeps its name and nothing it would have to guess.
#[test]
fn a_read_names_each_compared_branch_by_its_worktree() {
    let worktrees = [
        worktree("/r", Some("main"), Some(0), Some("claudeCode")),
        worktree("/a", Some("a"), Some(3), Some("codex")),
        worktree("/b", Some("b"), Some(1), None),
    ];
    let answer = Answer::new(read_naming(&["a", "b", "gone", "main"]), &worktrees);
    let shown = serde_json::to_value(answer).expect("json");
    let row = |branch: &str, path: Option<&str>, agent: Option<&str>, ahead: Option<u32>| json!({ "branch": branch, "path": path, "agent": agent, "ahead": ahead });
    assert_eq!(
        shown,
        json!({
            "state": "read",
            "readAtMs": 7,
            "base": "main",
            "branches": 2,
            "compared": [
                row("a", Some("/a"), Some("codex"), Some(3)),
                row("b", Some("/b"), None, Some(1)),
                row("gone", None, None, None),
            ],
            "pairs": [],
            "clean": [],
            "untried": [],
        })
    );
}

#[test]
fn an_answer_without_a_read_is_the_comparison_as_it_was() {
    for conflicts in [
        Conflicts::OneWorktree,
        Conflicts::Failed {
            repository: "r".into(),
        },
    ] {
        let expected = serde_json::to_value(&conflicts).expect("json");
        let answer = Answer::new(conflicts, &[worktree("/a", Some("a"), Some(1), None)]);
        assert_eq!(serde_json::to_value(answer).expect("json"), expected);
    }
}

fn seen(fingerprint: &str) -> Seen {
    Seen {
        fingerprint: Some(fingerprint.to_string()),
        worktrees: vec![worktree(fingerprint, Some("a"), Some(1), Some("codex"))],
    }
}

/// A `git` that never ends inside Workshop's snapshot costs a read its wait and no more, and the
/// next reads start no second one behind it.
#[test]
fn a_snapshot_that_hangs_leaves_the_agents_last_known() {
    let agents = AgentsAtWork::default();
    let (root, long) = (Path::new("/r"), Duration::from_secs(60));
    assert_eq!(
        agents.list(root, long, |_| seen("one")),
        seen("one").worktrees
    );
    let (end, ended) = mpsc::channel::<()>();
    let hangs = move |_| {
        let _ = ended.recv();
        seen("two")
    };
    let started = Instant::now();
    let short = Duration::from_millis(50);
    assert_eq!(agents.list(root, short, hangs), seen("one").worktrees);
    let not_asked = |_: Seen| -> Seen { panic!("asked behind one that hangs") };
    assert_eq!(agents.list(root, short, not_asked), seen("one").worktrees);
    assert_eq!(agents.list(Path::new("/other"), short, not_asked), vec![]);
    assert!(started.elapsed() < Duration::from_secs(30));

    end.send(()).expect("it waits");
    let hands_back = |last: Seen| last;
    assert_eq!(agents.list(root, long, hands_back), seen("two").worktrees);
    // One that panics is over as well.
    assert_eq!(
        agents.list(root, long, |_| panic!("the snapshot stopped")),
        seen("two").worktrees
    );
    let other = agents.list(Path::new("/other"), long, |last| {
        assert!(last.worktrees.is_empty(), "another repository's worktrees");
        seen("three")
    });
    assert_eq!(other, seen("three").worktrees);
}

#[test]
fn a_read_behind_one_that_does_not_end_gives_up() {
    let remembered = Mutex::new(Some(1));
    let held = locked(&remembered, Duration::ZERO).expect("free");
    assert!(locked(&remembered, Duration::from_millis(50)).is_none());
    drop(held);
    assert_eq!(*locked(&remembered, Duration::ZERO).expect("free"), Some(1));

    let panicked = std::thread::scope(|scope| {
        let read = scope.spawn(|| {
            let _held = locked(&remembered, Duration::ZERO);
            panic!("the read stopped");
        });
        read.join().is_err()
    });
    assert!(panicked);
    let after = locked(&remembered, Duration::ZERO).expect("later reads go on");
    assert_eq!(*after, None, "with nothing a stopped read left");
}

/// [`worktrees_in`] reads Workshop's answer as the page does, so its names must be in it.
#[test]
fn workshops_snapshot_still_names_the_worktree_and_its_agents() {
    let fixture = Fixture::new();
    grant_source_root(&fixture.repository);
    let app = tauri::test::mock_app();
    app.manage(AcpSessions::default());
    let input = WorkStatusReadInput {
        repository_path: fixture.repository.to_string_lossy().into_owned().into(),
    };
    let budget = Budget::of(WorkStatusRead::DEADLINE);
    let running = Running::of(app.handle());
    let read = Fetches::<WorkStatusRead>::fetch(&running, input, &budget).expect("in time");
    let snapshot = serde_json::to_value(read).expect("json");
    let rows = snapshot["worktrees"].as_array().expect("rows");
    assert_eq!(rows.len(), 3);
    for row in rows {
        assert!(row["path"].is_string() && row["agentProcesses"].is_array());
    }
    let kept = Seen::of(Some("one".into()), &snapshot).fingerprint;
    assert_eq!(kept.as_deref(), Some("one"));
    let mut partial = snapshot.clone();
    partial["whole"] = false.into();
    let asked_again = Seen::of(Some("one".into()), &partial);
    assert_eq!(
        asked_again.fingerprint, None,
        "a late part would stay unknown"
    );
    assert_eq!(asked_again.worktrees.len(), 3);
    let branches: Vec<_> = worktrees_in(&snapshot)
        .into_iter()
        .map(|row| (row.branch, row.ahead))
        .collect();
    let named = |branch: &str, ahead| (Some(branch.to_string()), Some(ahead));
    assert_eq!(branches, [named("main", 0), named("a", 1), named("b", 1)]);
}
