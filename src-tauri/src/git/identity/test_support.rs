//! A repository beside a home folder of its own, so that no test reads or writes the settings of the
//! person who runs it.

use std::cell::Cell;
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

use serde::Serialize;
use serde_json::{Value, json};

use super::settings::Surroundings;
use crate::test_folder::TestFolder;

/// 2026-12-20T09:00:00+09:00, when the first commit is made.
const START: usize = 1_797_724_800;

pub(in crate::git) struct Planted {
    pub(in crate::git) top: TestFolder,
    pub(in crate::git) work: PathBuf,
    /// Each run of Git a minute after the one before.
    minutes: Cell<usize>,
}

impl Planted {
    /// An empty repository, and a person without a name.
    pub(in crate::git) fn new(label: &str) -> Self {
        let top = TestFolder::plain(label);
        let work = top.join("work");
        fs::create_dir_all(top.join("home")).unwrap();
        let planted = Self {
            top,
            work,
            minutes: Cell::new(0),
        };
        planted.init("work");
        planted
    }

    pub(in crate::git) fn init(&self, name: &str) -> PathBuf {
        let folder = self.top.join(name);
        fs::create_dir_all(&folder).unwrap();
        self.git_in(
            &folder,
            &["init", "-q", "--object-format=sha1", "-b", "main"],
        );
        self.git_in(&folder, &["config", "core.abbrev", "7"]);
        self.git_in(&folder, &["config", "core.autocrlf", "false"]);
        folder
    }

    pub(super) fn persons_config(&self) -> PathBuf {
        self.top.join("home").join(".gitconfig")
    }

    pub(super) fn config(&self) -> PathBuf {
        self.work.join(".git").join("config")
    }

    fn variable(&self, name: &str) -> Option<OsString> {
        match name {
            "HOME" => Some(self.top.join("home").into()),
            "GIT_CONFIG_GLOBAL" => Some(self.persons_config().into()),
            "GIT_CONFIG_NOSYSTEM" => Some("1".into()),
            _ => None,
        }
    }

    pub(super) fn surroundings(&self) -> Surroundings {
        Surroundings::from(|name| self.variable(name))
    }

    /// `git` as another program of this person starts it.
    pub(in crate::git) fn command(&self, folder: &Path) -> Command {
        let date = format!("{} +0900", START + self.minutes.get() * 60);
        self.minutes.set(self.minutes.get() + 1);
        let mut command = Command::new("git");
        command.current_dir(folder);
        for name in ["NAME", "EMAIL", "DATE"] {
            command.env_remove(format!("GIT_AUTHOR_{name}"));
            command.env_remove(format!("GIT_COMMITTER_{name}"));
        }
        for name in ["HOME", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM"] {
            command.env(name, self.variable(name).unwrap());
        }
        command
            .env("GIT_CEILING_DIRECTORIES", self.top.as_os_str())
            .env("GIT_AUTHOR_DATE", &date)
            .env("GIT_COMMITTER_DATE", &date)
            // A submodule from a folder beside this one.
            .env("GIT_ALLOW_PROTOCOL", "file");
        command
    }

    pub(in crate::git) fn git_in(&self, folder: &Path, args: &[&str]) -> String {
        printed(args, &self.command(folder).args(args).output().unwrap())
    }

    pub(in crate::git) fn git(&self, args: &[&str]) -> String {
        self.git_in(&self.work, args)
    }

    /// `git` here with `stdin`.
    pub(in crate::git) fn feed(&self, args: &[&str], stdin: &str) -> String {
        use std::io::Write;
        let mut command = self.command(&self.work);
        command.args(args).stdin(Stdio::piped());
        let mut git = command
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let mut to_git = git.stdin.take().unwrap();
        to_git.write_all(stdin.as_bytes()).unwrap();
        drop(to_git);
        printed(args, &git.wait_with_output().unwrap())
    }

    /// Commits everything in `folder` and answers whom the commit is by.
    pub(super) fn committed_by(&self, folder: &Path) -> String {
        self.git_in(
            folder,
            &["commit", "-q", "--allow-empty", "-m", "by another program"],
        );
        self.git_in(folder, &["log", "-1", "--format=%an <%ae> %cn <%ce>"])
    }

    /// `answer` with this test's folder as `/planted`, whatever the machine.
    pub(in crate::git) fn steady(&self, answer: impl Serialize) -> Value {
        fn settle(value: &mut Value, top: &str) {
            match value {
                Value::Array(items) => items.iter_mut().for_each(|item| settle(item, top)),
                Value::Object(fields) => {
                    for (name, value) in fields {
                        if name == "undo" {
                            *value = json!(1);
                        }
                        settle(value, top);
                    }
                }
                Value::String(text) if text.contains(top) => {
                    *text = text.replace(top, "/planted").replace('\\', "/");
                }
                _ => {}
            }
        }
        let mut value = serde_json::to_value(answer).unwrap();
        settle(&mut value, &self.top.to_string_lossy());
        value
    }
}

fn printed(args: &[&str], output: &Output) -> String {
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

/// One call as the page makes it, `vaultPath` left out, with its answer.
pub(in crate::git) fn call(args: Value, answer: Value) -> Value {
    json!({ "args": args, "answer": answer })
}

/// Holds `tests/fixtures/git-screen/<command>.json`, which every browser stub serves, to `calls`.
/// `ATLAS_WRITE_GIT_SCREEN=1` rewrites it.
#[track_caller]
pub(in crate::git) fn assert_recorded(command: &str, calls: &[Value]) {
    let text = serde_json::to_string_pretty(calls).unwrap() + "\n";
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/git-screen");
    let file = folder.join(format!("{command}.json"));
    if std::env::var_os("ATLAS_WRITE_GIT_SCREEN").is_some() {
        fs::write(&file, &text).unwrap();
    }
    assert!(
        fs::read_to_string(&file).unwrap_or_default() == text,
        "{} is not what Rust answers: run this test with ATLAS_WRITE_GIT_SCREEN=1",
        file.display()
    );
}
