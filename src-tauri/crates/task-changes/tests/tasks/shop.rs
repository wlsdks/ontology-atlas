//! A throwaway repository with a worktree for each task, changed by the plain `git`.
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::Arc;

use task_changes::{
    Asked, Changes, FileChange, Kept, Limits, Lines, NotRead, Outcome, Request, Worktree, read,
};
use tempfile::TempDir;

pub struct Shop {
    _folder: TempDir,
    pub root: PathBuf,
    pub limits: Limits,
    tasks: Vec<Asked>,
    environment: Vec<(OsString, OsString)>,
}

impl Shop {
    /// `main` with `src/pay.ts`, `src/cart.ts` and `README.md`, ten lines each.
    pub fn new() -> Self {
        let folder = tempfile::tempdir().expect("a folder");
        let root = confined_files::real_path(folder.path()).expect("its real path");
        let shop = Self {
            _folder: folder,
            limits: Limits::default(),
            tasks: Vec::new(),
            environment: std::env::vars_os().collect(),
            root,
        };
        test_git_settings::repository(&shop.main(), &test_git_settings::TESTER);
        git(&shop.main(), &["symbolic-ref", "HEAD", "refs/heads/main"]);
        for name in ["src/pay.ts", "src/cart.ts", "README.md"] {
            write(&shop.main(), name, &ten_lines(name));
        }
        commit(&shop.main(), "start");
        shop
    }

    pub fn main(&self) -> PathBuf {
        self.root.join("shop")
    }

    /// A worktree on a branch of its own, made at the newest commit of `main`.
    pub fn start(&mut self, task: &str) -> PathBuf {
        self.start_on(task, "main")
    }

    pub fn start_on(&mut self, task: &str, branch: &str) -> PathBuf {
        let began_at = git(&self.main(), &["rev-parse", branch]);
        let folder = self.root.join(task);
        let place = folder.to_str().expect("text");
        git(
            &self.main(),
            &["worktree", "add", "-q", "-b", task, place, branch],
        );
        self.ask(
            task,
            Ok(Worktree {
                folder: folder.clone(),
                began_at: Some(began_at),
                counted_from: None,
            }),
        );
        folder
    }

    pub fn ask(&mut self, task: &str, worktree: Result<Worktree, NotRead>) {
        self.tasks.retain(|asked| asked.task != task);
        self.tasks.push(Asked {
            task: task.to_string(),
            worktree,
        });
    }

    #[cfg(unix)]
    pub fn with_variable(&mut self, name: &str, value: &Path) {
        self.environment.retain(|(known, _)| known != name);
        self.environment.push((name.into(), value.into()));
    }

    pub fn read(&self) -> Outcome {
        self.read_again(&mut Kept::default())
    }

    pub fn read_again(&self, kept: &mut Kept) -> Outcome {
        let request = Request {
            environment: self.environment.clone(),
            shared: &self.main().join(".git"),
            main_line: &["refs/heads/main".to_string()],
            tasks: &self.tasks,
            holds_secret: &|path| path.split('/').any(|part| part.starts_with(".env")),
            limits: self.limits,
        };
        read(&request, kept)
    }

    /// What the one task `task` changed.
    pub fn changes(&self, task: &str) -> Arc<Changes> {
        of(&self.read(), task).unwrap_or_else(|why| panic!("{task} was not read: {why:?}"))
    }
}

pub fn commit(folder: &Path, message: &str) {
    git(folder, &["add", "-A"]);
    git(folder, &["commit", "-qm", message]);
}

pub fn git(folder: &Path, args: &[&str]) -> String {
    let output = tries(folder, args);
    assert!(
        output.status.success(),
        "git {args:?}: {}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

pub fn tries(folder: &Path, args: &[&str]) -> Output {
    Command::new("git")
        .args(args)
        .current_dir(folder)
        .output()
        .expect("git starts")
}

pub fn of(outcome: &Outcome, task: &str) -> Result<Arc<Changes>, NotRead> {
    let mut tasks = outcome.tasks.iter();
    let (_, changes) = tasks.find(|(name, _)| name == task).expect("it was asked");
    changes.clone()
}

pub fn write(folder: &Path, name: &str, text: &str) {
    let path = folder.join(name);
    fs::create_dir_all(path.parent().expect("a folder")).expect("folders");
    fs::write(path, text).expect("the file");
}

pub fn ten_lines(of: &str) -> String {
    (1..=10).map(|line| format!("{of} {line}\n")).collect()
}

pub fn file<'c>(changes: &'c Changes, path: &str) -> &'c FileChange {
    let mut files = changes.files.iter();
    files
        .find(|file| file.path == path)
        .unwrap_or_else(|| panic!("{path} is not in {:?}", names(changes)))
}

pub fn names(changes: &Changes) -> Vec<&str> {
    let mut names: Vec<&str> = changes.files.iter().map(|file| &*file.path).collect();
    names.sort_unstable();
    names
}

/// `+added -removed`, or why there is none.
pub fn lines(changes: &Changes, path: &str) -> String {
    match file(changes, path).lines {
        Lines::Counted { added, removed } => format!("+{} -{}", added.get(), removed.get()),
        other => format!("{other:?}"),
    }
}

pub fn total(changes: &Changes) -> (u64, u64, u64) {
    let total = changes.total;
    (total.files.get(), total.added.get(), total.removed.get())
}
