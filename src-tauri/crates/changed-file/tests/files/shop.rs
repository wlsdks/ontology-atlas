//! A throwaway repository with one task, changed by the plain `git`.
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use changed_file::{
    Change, FileRead, FileText, LinesBy, Request, Row, SecretRules, Shows, Withheld, read,
};
use serde_json::Value;
use task_changes::{Asked, Changes, Kept, Limits, Lines, Worktree};
use tempfile::TempDir;

pub const PLANTED: &str = "hunter2";

pub fn names_secret(path: &str) -> Option<Withheld> {
    path.split('/')
        .any(|part| part.starts_with(".env"))
        .then_some(Withheld::SecretName)
}

pub const RULES: SecretRules<'static> = SecretRules {
    of_the_list: &|path| names_secret(path).is_some(),
    of_name: &names_secret,
    of_origin: &|_| None,
};

pub struct Shop {
    _folder: TempDir,
    pub root: PathBuf,
    pub time: Duration,
    worktree: Worktree,
    environment: Vec<(OsString, OsString)>,
}

impl Shop {
    /// `main` holds `files`, and the task began there.
    pub fn with(files: &[(&str, &[u8])]) -> Self {
        let folder = tempfile::tempdir().expect("a folder");
        let root = confined_files::real_path(folder.path()).expect("its real path");
        let main = root.join("shop");
        test_git_settings::repository(&main, &test_git_settings::TESTER);
        git(&main, &["symbolic-ref", "HEAD", "refs/heads/main"]);
        write(&main, "kept.ts", b"kept\n");
        for (name, text) in files {
            write(&main, name, text);
        }
        commit(&main, "start");
        let task = root.join("task");
        let place = task.to_str().expect("text");
        git(&main, &["worktree", "add", "-q", "-b", "task", place]);
        Self {
            _folder: folder,
            time: Duration::from_secs(60),
            worktree: Worktree {
                began_at: Some(git(&main, &["rev-parse", "main"])),
                counted_from: None,
                folder: task,
            },
            environment: std::env::vars_os().collect(),
            root,
        }
    }

    pub fn main(&self) -> PathBuf {
        self.root.join("shop")
    }

    pub fn task(&self) -> &Path {
        &self.worktree.folder
    }

    #[cfg(unix)]
    pub fn with_variable(&mut self, name: &str, value: impl Into<OsString>) {
        self.environment.retain(|(known, _)| known != name);
        self.environment.push((name.into(), value.into()));
    }

    pub fn read(&self, path: &str) -> FileRead {
        self.read_by(path, RULES)
    }

    pub fn read_by(&self, path: &str, secret: SecretRules<'_>) -> FileRead {
        read(&Request {
            environment: &self.environment,
            shared: &self.main().join(".git"),
            main_line: &["refs/heads/main".to_string()],
            worktree: &self.worktree,
            path,
            secret,
            is_picture: &|name| name.ends_with(".png"),
            lines_by: LinesBy::Diff,
            time: self.time,
        })
    }

    /// Whether the newest commit has the file as it stands on the disk.
    pub fn is_committed(&self, path: &str) -> Option<bool> {
        let text = fs::read(self.task().join(path)).expect("it is there");
        let environment = self.environment.clone();
        changed_file::is_in_newest_commit(environment, self.task(), path, &text, self.time)
    }

    pub fn text(&self, path: &str) -> FileText {
        match self.read(path) {
            FileRead::Read { file } => file,
            other => panic!("{path}: {other:?}"),
        }
    }

    /// As the list of changed files counts them.
    pub fn listed(&self) -> Changes {
        let asked = [Asked {
            task: "task".into(),
            worktree: Ok(self.worktree.clone()),
        }];
        let request = task_changes::Request {
            environment: self.environment.clone(),
            shared: &self.main().join(".git"),
            main_line: &["refs/heads/main".to_string()],
            tasks: &asked,
            holds_secret: RULES.of_the_list,
            limits: Limits::default(),
        };
        let mut outcome = task_changes::read(&request, &mut Kept::default());
        let (_, changes) = outcome.tasks.remove(0);
        Arc::unwrap_or_clone(changes.expect("the list is read"))
    }

    /// The rows of `path`, whose counts are the list's own.
    pub fn rows(&self, path: &str) -> Vec<String> {
        let file = self.text(path);
        let listed = self.listed();
        assert_eq!(file.since, listed.since, "{path}");
        let of_the_list = listed.files.iter().find(|file| file.path == path);
        let of_the_list = of_the_list.expect("it is listed");
        assert_eq!(file.how, of_the_list.how, "{path}");
        let Shows::Rows {
            rows,
            added,
            removed,
            ..
        } = &file.shows
        else {
            panic!("{path}: {:?}", file.shows);
        };
        let counted = Lines::Counted {
            added: *added,
            removed: *removed,
        };
        assert_eq!(of_the_list.lines, counted, "{path}");
        let of = |change| {
            let is_one = |row: &&Row| matches!(row, Row::Line { line } if line.change == change);
            rows.iter().filter(is_one).count() as u64
        };
        assert_eq!(of(Change::Added), added.get(), "{path}");
        assert_eq!(of(Change::Removed), removed.get(), "{path}");
        let told = rows.iter().map(|row| {
            let row = match row {
                Row::Line { line } => line,
                Row::Gap { rows } => return format!("{} left out", rows.get()),
            };
            let mark = match row.change {
                Change::Same => ' ',
                Change::Added => '+',
                Change::Removed => '-',
            };
            let number = |at: Option<u32>| at.map_or_else(|| "_".into(), |at| at.to_string());
            let (before, after) = (number(row.before), number(row.after));
            format!("{before} {after} {mark}{} {:?}", row.text.0, row.end)
        });
        told.collect()
    }
}

/// The whole answer as it is sent, which holds nothing of what was planted.
pub fn sent_without_secret(answer: &FileRead) -> Value {
    let sent = serde_json::to_value(answer).expect("it is sent");
    for text in [sent.to_string(), format!("{answer:?}")] {
        assert!(!text.contains(PLANTED), "{text}");
    }
    sent
}

pub fn why_withheld(answer: &FileRead) -> Value {
    let sent = sent_without_secret(answer);
    let shows = &sent["file"]["shows"];
    assert_eq!(shows["kind"], "withheld", "{sent}");
    shows["why"].clone()
}

pub fn commit(folder: &Path, message: &str) {
    git(folder, &["add", "-A"]);
    git(folder, &["commit", "-qm", message]);
}

pub fn git(folder: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .args(args)
        .current_dir(folder)
        .output()
        .expect("git starts");
    let said = String::from_utf8_lossy(&output.stderr);
    assert!(output.status.success(), "git {args:?}: {said}");
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

pub fn write(folder: &Path, name: &str, text: &[u8]) {
    let path = folder.join(name);
    fs::create_dir_all(path.parent().expect("a folder")).expect("folders");
    fs::write(path, text).expect("the file");
}

pub fn numbered(lines: std::ops::RangeInclusive<usize>) -> String {
    lines.map(|line| format!("line {line}\n")).collect()
}
