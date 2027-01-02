//! The operation over real repositories, with the app's own rule of what is secret.

#![expect(
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant};

use agent_accounts::Accounts;
use atlas_contract::{Budget, Fetch, Fetches, Halt};
use serde_json::{Value, json};
use started_work::{BaseLine, OwnStatusLine, Settings, StartedWork};
use terminal_host::{SignIns, Terminals};

use super::{StartedWorkFile, StartedWorkFileInput};
use crate::compositions::work_changes::reads::Reads;
use crate::test_folder::TestFolder;

const SETTINGS: Settings = Settings {
    program: &agent_programs::ClaudeCode,
    others: &[&agent_programs::Codex],
    other_agents: &agent_programs::PLAIN_AGENTS,
    is_granted: |folder| !folder.ends_with("not-granted"),
    environment: crate::environment_before_hardening,
    base_line: |_| {
        Some(BaseLine {
            branch: "main".into(),
            reference: "refs/heads/main".into(),
        })
    },
    have_begun: |_, _| Vec::new(),
    holds_conversation: |_, _, _| false,
    own_status_line: |_, _| OwnStatusLine::None,
    denied_reads: |_, _| Ok(Vec::new()),
};
const TASK: &str = "00000000-0000-4000-8000-000000000001";
const PLANTED: &str = "hunter2";
const SECRET: &str = "TOKEN=hunter2\nPORT=1\nHOST=a\nUSER=b\n";

/// A repository whose `main` holds `files`, and one task started in it.
pub(in super::super) struct Desk {
    pub(in super::super) root: TestFolder,
    pub(in super::super) reads: Reads,
}

impl Desk {
    pub(in super::super) fn with(files: &[(&str, &str)]) -> Self {
        let root = TestFolder::canonical("work-file");
        let home = root.join("home");
        let kept = home.join("started-work");
        fs::create_dir_all(&kept).unwrap();
        let shop = root.join("shop");
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        write(&shop, "kept.ts", "kept\n");
        for (name, text) in files {
            write(&shop, name, text);
        }
        git(&shop, &["add", "-Af"]);
        git(&shop, &["commit", "-qm", "start"]);
        git(&shop, &["branch", "-qM", "main"]);
        let task = root.join("task");
        let place = task.to_str().unwrap();
        git(&shop, &["worktree", "add", "-q", "-b", "task", place]);
        let line = json!({
            "format": 1, "repository": shop, "worktree": task, "branch": "task",
            "work": "task", "tool": "claude", "conversations": [TASK], "startedAt": 1,
        });
        fs::write(kept.join(format!("{TASK}.json")), line.to_string()).unwrap();
        let host = Terminals::for_account("tester", &home, Path::new("/bin/sh"));
        let work = StartedWork::new(SETTINGS, host, Accounts::default(), SignIns::default());
        work.keep_in(&kept);
        let reads = Reads::of(
            work,
            Arc::new(|_, _| None),
            Arc::new(|_, _, _| None),
            crate::WHAT_IS_SECRET,
            crate::is_picture,
            crate::environment_before_hardening,
        );
        Self { root, reads }
    }

    pub(in super::super) fn task(&self) -> PathBuf {
        self.root.join("task")
    }

    fn asked(&self, folder: &str, task: &str, path: &str) -> Value {
        let folder = self.root.join(folder);
        let asked = json!({ "repositoryPath": folder, "task": task, "path": path });
        let input: StartedWorkFileInput = serde_json::from_value(asked).unwrap();
        let budget = Budget::of(StartedWorkFile::DEADLINE);
        let answer = Fetches::<StartedWorkFile>::fetch(&self.reads, input, &budget);
        serde_json::to_value(answer.unwrap_or_else(|_| panic!("it was late"))).unwrap()
    }

    fn read(&self, path: &str) -> Value {
        self.asked("shop", TASK, path)["answer"].take()
    }

    /// Why no text of `path` is shown. The whole answer holds nothing that was planted.
    fn why(&self, path: &str) -> String {
        let answer = self.read(path);
        assert!(!answer.to_string().contains(PLANTED), "{path}: {answer}");
        let why = answer["file"]["shows"]["why"].as_str();
        why.unwrap_or_else(|| panic!("{path}: {answer}"))
            .to_string()
    }

    fn shows(&self, path: &str) -> String {
        let answer = self.read(path);
        let kind = answer["file"]["shows"]["kind"].as_str();
        kind.unwrap_or_else(|| panic!("{path}: {answer}"))
            .to_string()
    }
}

pub(in super::super) fn write(folder: &Path, name: &str, text: &str) {
    let path = folder.join(name);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

pub(in super::super) fn git(folder: &Path, args: &[&str]) {
    let ended = Command::new("git").args(args).current_dir(folder).status();
    assert!(ended.unwrap().success(), "git {args:?}");
}

pub(in super::super) fn commit(folder: &Path, message: &str) {
    git(folder, &["add", "-Af"]);
    git(folder, &["commit", "-qm", message]);
}

#[test]
fn started_work_file_answers_the_rows_of_one_changed_file() {
    let desk = Desk::with(&[("src/a.ts", "one\ntwo\n")]);
    write(&desk.task(), "src/a.ts", "one\n2\n");
    let mut answer = desk.asked("shop", TASK, "src/a.ts");
    let file = &mut answer["answer"]["file"];
    assert!(file["changedAt"].take().is_string());
    assert!(file["since"].take().is_string());
    let line = |before: Value, after: Value, change: &str, text: &str| {
        json!({ "kind": "line", "line": {
            "before": before, "after": after, "change": change, "text": text, "cut": null, "end": "lf",
        } })
    };
    let rows = json!([
        line(json!(1), json!(1), "same", "one"),
        line(json!(2), json!(null), "removed", "two"),
        line(json!(null), json!(2), "added", "2"),
    ]);
    assert_eq!(
        answer,
        json!({ "kind": "asked", "answer": { "kind": "read", "file": {
            "since": null, "how": { "kind": "edited" }, "changedAt": null,
            "shows": {
                "kind": "rows", "rows": rows, "added": 1, "removed": 1, "encoding": "utf8",
            },
        } } })
    );
}

#[test]
fn started_work_file_says_why_it_read_nothing() {
    let desk = Desk::with(&[]);
    fs::create_dir(desk.root.join("not-granted")).unwrap();
    write(&desk.task(), "a.ts", "one\n");
    let unread = |why: &str| json!({ "kind": "unread", "why": why });
    let asked = |folder, task| desk.asked(folder, task, "a.ts");
    assert_eq!(asked("not-granted", TASK), unread("not-granted"));
    assert_eq!(asked("home", TASK), unread("no-repository"));
    let another = TASK.replace('1', "2");
    for task in [another.as_str(), "", "../task"] {
        assert_eq!(asked("shop", task), json!({ "kind": "no-such-task" }));
    }
    assert_eq!(desk.read("kept.ts"), json!({ "kind": "no-longer-changed" }));
    fs::remove_dir_all(desk.task()).unwrap();
    let gone = json!({ "kind": "not-read", "why": "gone" });
    assert_eq!(desk.read("a.ts"), gone);
}

#[test]
fn a_secret_name_and_a_login_file_are_named_alone() {
    let desk = Desk::with(&[("config/credentials.json", SECRET), (".mcp.json", SECRET)]);
    let task = desk.task();
    let changed = SECRET.replace("PORT=1", "PORT=2");
    let secret = [
        "config/credentials.json",
        ".env",
        "keys/server.pem",
        "tokens/a.txt",
    ];
    let logins = [".mcp.json", ".claude/settings.json", ".codex/config.toml"];
    for name in secret.iter().chain(&logins) {
        write(&task, name, &changed);
    }
    for name in secret {
        assert_eq!(desk.why(name), "secret-name", "{name}");
    }
    for name in logins {
        assert_eq!(desk.why(name), "login-file", "{name}");
    }
    fs::remove_file(task.join(".mcp.json")).unwrap();
    assert_eq!(desk.why(".mcp.json"), "login-file");
}

/// As the Git screen shows them.
#[test]
fn a_hidden_file_that_is_no_secret_shows_its_lines() {
    let names = [
        ".gitignore",
        ".github/workflows/ci.yml",
        ".claude/settings.local.json.example",
        ".claude/rules/git.md",
    ];
    let desk = Desk::with(&[(".gitignore", "one\n")]);
    for name in names {
        write(&desk.task(), name, "two\n");
    }
    for name in names {
        assert_eq!(desk.shows(name), "rows", "{name}");
    }
}

type Way<'a> = &'a dyn Fn(&Path);

/// What the text went through on its way from `.env` to `notes.ts`.
#[test]
fn a_text_that_came_from_a_secret_file_is_withheld() {
    let edited = SECRET.replace("HOST=a", "HOST=c");
    let moved = |task: &Path| fs::rename(task.join(".env"), task.join("notes.ts")).unwrap();
    let ways: [(&str, &str, Way<'_>); 11] = [
        ("staged move", "secret-name", &|task| {
            git(task, &["mv", ".env", "notes.ts"]);
        }),
        ("committed move and an edit", "secret-name", &|task| {
            git(task, &["mv", ".env", "notes.ts"]);
            commit(task, "moved");
            write(task, "notes.ts", &edited);
        }),
        ("a move nobody told Git of", "from-secret", &moved),
        (
            "two committed moves, rewritten since",
            "from-secret",
            &|task| {
                git(task, &["mv", ".env", "middle.ts"]);
                commit(task, "one");
                git(task, &["mv", "middle.ts", "notes.ts"]);
                commit(task, "two");
                write(task, "notes.ts", "PASS=hunter2\nall else is new\n");
                commit(task, "three");
            },
        ),
        ("by way of another file's name", "secret-name", &|task| {
            fs::rename(task.join(".env"), task.join("there.ts")).unwrap();
            commit(task, "over");
            git(task, &["mv", "there.ts", "notes.ts"]);
        }),
        (
            "a new secret file, committed and moved",
            "from-secret",
            &|task| {
                write(task, "new/.env", "KEY=hunter2\n");
                commit(task, "new secret");
                fs::rename(task.join("new/.env"), task.join("notes.ts")).unwrap();
            },
        ),
        (
            "a new secret file, gone in a commit",
            "from-secret",
            &|task| {
                write(task, "new/.env", "KEY=hunter2\n");
                commit(task, "new secret");
                fs::rename(task.join("new/.env"), task.join("notes.ts")).unwrap();
                git(task, &["commit", "-qam", "gone"]);
            },
        ),
        ("a new secret file, only staged", "from-secret", &|task| {
            write(task, "new/.env", "KEY=hunter2\n");
            git(task, &["add", "-f", "new/.env"]);
            fs::rename(task.join("new/.env"), task.join("notes.ts")).unwrap();
        }),
        ("with carriage returns", "from-secret", &|task| {
            fs::remove_file(task.join(".env")).unwrap();
            write(task, "notes.ts", &SECRET.replace('\n', "\r\n"));
        }),
        ("told to Git by its name alone", "secret-name", &|task| {
            moved(task);
            write(task, "notes.ts", &edited);
            git(task, &["add", "-N", "notes.ts"]);
        }),
        ("gone from the disk again", "from-secret", &|task| {
            write(task, "new/.env", "KEY=hunter2\nPORT=1\n");
            commit(task, "new secret");
            git(task, &["mv", "new/.env", "notes.ts"]);
            write(task, "notes.ts", "KEY=hunter2\nPORT=2\n");
        }),
    ];
    for (way, why, go) in ways {
        let desk = Desk::with(&[(".env", SECRET), ("there.ts", "there\n")]);
        go(&desk.task());
        assert_eq!(desk.why("notes.ts"), why, "{way}");
    }
}

/// Its name stays, so nothing looks moved.
#[test]
fn a_secret_file_written_over_an_ordinary_one_is_withheld() {
    let commits: [&dyn Fn(&Path); 2] = [&|_| {}, &|task| commit(task, "over")];
    for end in commits {
        let desk = Desk::with(&[(".env", SECRET), ("there.ts", "there\n")]);
        let task = desk.task();
        fs::rename(task.join(".env"), task.join("there.ts")).unwrap();
        end(&task);
        assert_eq!(desk.why("there.ts"), "from-secret");
    }
}

/// The likeness is to an ordinary file, though a secret one went in the same task.
#[test]
fn an_ordinary_file_beside_a_secret_one_shows_its_lines() {
    let desk = Desk::with(&[(".env", SECRET), ("a.ts", "one\n")]);
    let task = desk.task();
    fs::remove_file(task.join(".env")).unwrap();
    write(&task, "a.ts", "two\n");
    write(&task, "new.ts", "one\nand more\n");
    for name in ["a.ts", "new.ts"] {
        assert_eq!(desk.shows(name), "rows", "{name}");
    }
    commit(&task, "all");
    assert_eq!(desk.shows("a.ts"), "rows");
    assert_eq!(desk.why(".env"), "secret-name");
}

#[test]
fn a_link_is_never_followed_whatever_its_name() {
    let desk = Desk::with(&[("was.ts", "one\n")]);
    let task = desk.task();
    write(&desk.root, "outside/a.ts", SECRET);
    let outside = desk.root.join("outside");
    fs::remove_file(task.join("was.ts")).unwrap();
    std::os::unix::fs::symlink(outside.join("a.ts"), task.join("was.ts")).unwrap();
    std::os::unix::fs::symlink(&outside, task.join("folder")).unwrap();
    for name in ["was.ts", "folder"] {
        assert_eq!(desk.why(name), "link", "{name}");
    }
    assert_eq!(
        desk.read("folder/a.ts"),
        json!({ "kind": "no-longer-changed" })
    );
}

/// The rule asks Git too, and starts no filter for it, the person's own neither.
#[test]
fn a_filtered_file_is_named_alone_and_no_filter_starts() {
    let desk = Desk::with(&[
        (".gitattributes", "*.big filter=big\n"),
        ("old.big", "one\n"),
        (".env", SECRET),
        ("a.ts", "one\n"),
    ]);
    let task = desk.task();
    let (started, mine) = (desk.root.join("started"), desk.root.join("mine.gitconfig"));
    let clean = format!("echo started >> '{}'; cat", started.display());
    let filter = format!("[filter \"big\"]\n clean = \"{clean}\"\n");
    fs::write(&mine, filter).unwrap();
    write(&task, "old.big", "two\n");
    write(&task, "new.big", SECRET);
    write(&task, "a.ts", "two\n");
    fs::remove_file(task.join(".env")).unwrap();

    let folder = desk.root.join("stand-in-git");
    fs::create_dir(&folder).unwrap();
    let path = std::env::var("PATH").unwrap();
    let with_mine = format!(
        "GIT_CONFIG_GLOBAL='{}' PATH='{path}' exec git \"$@\"",
        mine.display()
    );
    crate::test_program::write_stand_in(&folder.join("git"), &with_mine);
    let guard = crate::test_git::stand_in::install(&folder, Duration::from_secs(60));
    assert_eq!(desk.why("new.big"), "filter");
    assert_eq!(desk.shows("a.ts"), "rows");
    drop(guard);
    assert!(!started.exists());

    let include = format!("include.path={}", mine.display());
    git(&task, &["-c", &include, "add", "-A"]);
    assert!(started.exists(), "what was planted works");
}

/// Every run waits as on a slow disk, or only those that look for where the text came from.
#[test]
fn a_slow_git_ends_with_its_question() {
    let desk = Desk::with(&[(".env", SECRET), ("a.ts", "one\n")]);
    write(&desk.task(), "a.ts", "two\n");
    fs::remove_file(desk.task().join(".env")).unwrap();
    let shop = desk.root.join("shop");
    let asked = json!({ "repositoryPath": shop, "task": TASK, "path": "a.ts" });
    let path = std::env::var("PATH").unwrap();
    for (runs, waits) in [("*", "0.3"), ("*--no-abbrev*", "2")] {
        let folder = desk.root.join(format!("git-{waits}"));
        fs::create_dir(&folder).unwrap();
        let slow =
            format!("case \"$*\" in {runs}) sleep {waits};; esac\nPATH='{path}' exec git \"$@\"");
        crate::test_program::write_stand_in(&folder.join("git"), &slow);
        let _guard = crate::test_git::stand_in::install(&folder, Duration::from_secs(60));
        let input: StartedWorkFileInput = serde_json::from_value(asked.clone()).unwrap();
        let limit = Duration::from_secs(3);
        let began = Instant::now();
        let answer = Fetches::<StartedWorkFile>::fetch(&desk.reads, input, &Budget::of(limit));
        let took = began.elapsed();
        assert!(matches!(answer, Err(Halt::Late)), "{runs}: {took:?}");
        assert!(took < limit + Duration::from_secs(1), "{runs}: {took:?}");
    }
}

#[test]
fn the_whole_question_writes_nothing() {
    let desk = Desk::with(&[(".env", SECRET), ("a.ts", "one\n"), ("touched.ts", "one\n")]);
    let task = desk.task();
    fs::remove_file(task.join(".env")).unwrap();
    write(&task, "a.ts", "two\n");
    let files = || {
        let mut found = Vec::new();
        let mut folders = vec![desk.root.join("shop"), task.clone()];
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(folder).unwrap() {
                let path = entry.unwrap().path();
                let facts = fs::symlink_metadata(&path).unwrap();
                if facts.is_dir() {
                    folders.push(path);
                } else {
                    let changed_at = facts.modified().unwrap();
                    found.push((path.clone(), changed_at, fs::read(path).unwrap()));
                }
            }
        }
        found.sort();
        found
    };
    std::thread::sleep(Duration::from_millis(1100));
    write(&task, "touched.ts", "one\n");
    let before = files();
    assert_eq!(desk.shows("a.ts"), "rows");
    assert!(files() == before, "a file was written");
}
