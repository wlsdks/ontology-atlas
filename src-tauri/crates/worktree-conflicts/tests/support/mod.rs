//! Throwaway repositories with worktrees, and one read of them.
#![allow(
    dead_code,
    reason = "each test file that shares this module uses a different part of it"
)]
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::panic,
    reason = "a fixture writes files and runs the plain git"
)]

use std::ffi::OsString;
use std::fmt::Display;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

use worktree_conflicts::{
    Agent, Base, ConflictPair, Conflicts, Kept, Limits, Outcome, Request, TextRead, read,
};

pub const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// When every fixture commit is made unless it says otherwise.
pub const COMMITTED_S: i64 = 1_790_000_000;

pub fn environment() -> Vec<(OsString, OsString)> {
    let nothing = if cfg!(windows) { "NUL" } else { "/dev/null" };
    let mut environment: Vec<(OsString, OsString)> = std::env::vars_os()
        .filter(|(name, _)| !name.to_string_lossy().starts_with("GIT_"))
        .collect();
    environment.push(("GIT_CONFIG_GLOBAL".into(), nothing.into()));
    environment.push(("GIT_CONFIG_NOSYSTEM".into(), "1".into()));
    environment
}

/// `path` as Git for Windows takes and prints one: no `\\?\` in front, and forward slashes.
pub fn as_git_prints(path: &Path) -> String {
    let text = path.to_str().expect("text path");
    if cfg!(windows) {
        let text = text.strip_prefix(r"\\?\").unwrap_or(text);
        text.replace('\\', "/")
    } else {
        text.to_string()
    }
}

/// The plain `git`, as the person or an agent runs it.
pub fn plain(folder: &Path, at_s: impl Display, args: &[&str], stdin: &[u8]) -> Output {
    let mut child = Command::new("git")
        .args(args)
        .current_dir(folder)
        .env_clear()
        .envs(environment())
        .env("GIT_COMMITTER_DATE", format!("@{at_s} +0000"))
        .env("GIT_AUTHOR_DATE", format!("@{at_s} +0000"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("git starts");
    child
        .stdin
        .take()
        .expect("stdin")
        .write_all(stdin)
        .expect("git reads");
    child.wait_with_output().expect("git ends")
}

pub fn git(folder: &Path, args: &[&str]) -> String {
    let output = plain(folder, COMMITTED_S, args, b"");
    assert!(
        output.status.success(),
        "git {args:?}: {}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

/// The names a fixture treats as secrets: the rule the app passes is the app's.
pub fn names_env(path: &str) -> bool {
    path.split('/')
        .any(|part| part == ".env" || part.starts_with(".env."))
}

/// A repository on `main`, its worktrees beside it.
pub struct Repository {
    pub kept: Kept,
    pub agents: Vec<Agent>,
    pub now_ms: i64,
    pub limits: Limits,
    pub environment: Vec<(OsString, OsString)>,
    folder: PathBuf,
    _removed_at_end: tempfile::TempDir,
}

impl Repository {
    pub fn new(files: &[(&str, &str)]) -> Self {
        let temporary = tempfile::tempdir().expect("temp folder");
        let folder = std::fs::canonicalize(temporary.path()).expect("real path");
        let folder = PathBuf::from(as_git_prints(&folder));
        std::fs::create_dir(folder.join("repo")).expect("repo");
        let repository = Self {
            kept: Kept::default(),
            agents: vec![],
            now_ms: (COMMITTED_S * 1000) + DAY_MS,
            limits: Limits::default(),
            environment: environment(),
            folder,
            _removed_at_end: temporary,
        };
        let root = repository.root();
        git(&root, &["init", "-q", "-b", "main"]);
        for (name, value) in [
            ("user.name", "Fixture"),
            ("user.email", "fixture@example.invalid"),
            ("commit.gpgsign", "false"),
            ("core.autocrlf", "false"),
            ("gc.auto", "0"),
            // The person's own ignore file answers without any config naming it.
            ("core.excludesFile", "ignores-nothing"),
        ] {
            git(&root, &["config", name, value]);
        }
        repository.commit("main", files, "base");
        repository
    }

    pub fn root(&self) -> PathBuf {
        self.folder.join("repo")
    }

    pub fn beside(&self, name: &str) -> PathBuf {
        self.folder.join(name)
    }

    /// The folder `branch` is checked out in.
    pub fn at(&self, branch: &str) -> PathBuf {
        if branch == "main" {
            self.root()
        } else {
            self.folder.join(branch.replace('/', "-"))
        }
    }

    /// That folder as Git lists it.
    pub fn listed(&self, branch: &str) -> String {
        as_git_prints(&self.at(branch))
    }

    /// A worktree on a new branch from `from`.
    pub fn open(&self, branch: &str, from: &str) {
        let folder = self.listed(branch);
        git(
            &self.root(),
            &["worktree", "add", "-q", "-b", branch, &folder, from],
        );
    }

    /// A worktree on a new branch from `main` with one commit of `files`.
    pub fn branch(&self, branch: &str, files: &[(&str, &str)]) {
        self.open(branch, "main");
        self.commit(branch, files, &format!("{branch} says why"));
    }

    pub fn write(&self, branch: &str, files: &[(&str, &str)]) {
        for (path, text) in files {
            let path = self.at(branch).join(path);
            std::fs::create_dir_all(path.parent().expect("parent")).expect("folder");
            std::fs::write(path, text).expect("file");
        }
    }

    pub fn commit(&self, branch: &str, files: &[(&str, &str)], subject: &str) {
        self.commit_at(branch, files, subject, COMMITTED_S);
    }

    pub fn commit_at(
        &self,
        branch: &str,
        files: &[(&str, &str)],
        subject: &str,
        at_s: impl Display,
    ) {
        self.write(branch, files);
        self.commit_all(branch, subject, at_s);
    }

    pub fn commit_all(&self, branch: &str, subject: &str, at_s: impl Display) {
        git(&self.at(branch), &["add", "--all"]);
        let made = plain(
            &self.at(branch),
            at_s,
            &["commit", "-q", "-m", subject],
            b"",
        );
        assert!(made.status.success(), "{made:?}");
    }

    pub fn merge(&self, into: &str, branch: &str) {
        git(
            &self.at(into),
            &["merge", "-q", "--no-ff", "-m", "joins", branch],
        );
    }

    pub fn read(&mut self) -> Outcome {
        self.read_with(&|run| {
            let reference = "refs/heads/main";
            run(&["rev-parse", "--verify", "--quiet", reference]).map(|_| Base {
                branch: "main".into(),
                reference: reference.into(),
            })
        })
    }

    pub fn read_with(&mut self, find_base: &dyn Fn(&TextRead<'_>) -> Option<Base>) -> Outcome {
        // The app hands over real paths, which Windows spells with `\\?\`.
        let trial = tempfile::tempdir().expect("trial folder");
        let trial_folder = std::fs::canonicalize(trial.path()).expect("real path");
        let root = std::fs::canonicalize(self.root()).expect("real path");
        read(
            &Request {
                root: &root,
                environment: self.environment.clone(),
                trial_folder: &trial_folder,
                find_base,
                agents: &self.agents,
                holds_secrets: &names_env,
                now_ms: self.now_ms,
                limits: self.limits,
            },
            &mut self.kept,
        )
    }

    /// The colliding pairs of one read.
    pub fn pairs(&mut self) -> Vec<ConflictPair> {
        match self.read().conflicts {
            Conflicts::Read { pairs, .. } => pairs,
            other => panic!("no read: {other:?}"),
        }
    }

    /// A `git` found before the person's own that runs `before` first, with `"$@"` still whole.
    /// macOS checks a new program before its first run, and on a busy machine that check alone
    /// outlasts the time a read gives one `git`, so the stand-in runs here once, its body skipped.
    #[cfg(unix)]
    pub fn stand_in_git(&mut self, before: &str) {
        use std::os::unix::fs::PermissionsExt;
        const FIRST_RUN: &str = "ATLAS_STAND_IN_FIRST_RUN";
        let real = Command::new("sh")
            .args(["-c", "command -v git"])
            .output()
            .expect("sh runs");
        let real = String::from_utf8_lossy(&real.stdout).trim().to_string();
        let bin = self.folder.join("bin");
        std::fs::create_dir_all(&bin).expect("bin");
        let program = bin.join("git");
        std::fs::write(
            &program,
            format!("#!/bin/sh\n[ -n \"${FIRST_RUN}\" ] && exit 0\n{before}\nexec {real} \"$@\"\n"),
        )
        .expect("stand-in");
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).expect("mode");
        let first_run = Command::new(&program)
            .env(FIRST_RUN, "1")
            .stdin(Stdio::null())
            .output()
            .expect("the stand-in runs");
        assert!(
            first_run.status.success(),
            "the stand-in's first run failed"
        );
        let path = std::env::var_os("PATH").unwrap_or_default();
        let folders = std::iter::once(bin).chain(std::env::split_paths(&path));
        let path = std::env::join_paths(folders).expect("PATH");
        self.environment.retain(|(name, _)| name != "PATH");
        self.environment.push(("PATH".into(), path));
    }
}

pub fn ids(pairs: &[ConflictPair]) -> Vec<&str> {
    pairs.iter().map(|pair| pair.id.as_str()).collect()
}

/// `count` numbered lines, with the ones in `changed` replaced.
pub fn numbered(count: usize, changed: &[(usize, &str)]) -> String {
    (1..=count)
        .map(|number| {
            let line = changed.iter().find(|(line, _)| *line == number);
            line.map_or_else(
                || format!("line {number}\n"),
                |(_, text)| format!("{text}\n"),
            )
        })
        .collect()
}
